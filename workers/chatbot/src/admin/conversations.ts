import { extractConsultationSlots } from "../conversation.ts";
import { addSessionAdminNote } from "../db/admin-store.ts";
import { listSessionMessages, type FollowupStatus } from "../db/sessions.ts";

export const FOLLOWUP_LABELS: Record<FollowupStatus, string> = {
  new: "Baru",
  needs_followup: "Perlu tindak lanjut",
  contacted_whatsapp: "Dihubungi via WhatsApp",
  quoted_manually: "Penawaran diberikan",
  closed: "Selesai",
};

const PAGE_SIZE = 15;
const DAY_MS = 86400000;
const JAKARTA_OFFSET_MS = 7 * 3600000;

export type DashboardCounts = {
  new_today: number;
  complete_today: number;
  pending: number;
  clicks_today: number;
};

type ConversationRow = {
  id: string;
  reference_number: string;
  created_at: string;
  origin_city: string | null;
  destination_city: string | null;
  cargo_summary: string | null;
  consultation_complete: 0 | 1;
  followup_status: FollowupStatus;
  whatsapp_clicks: number;
};

type DetailRow = ConversationRow & {
  recommended_fleet: string | null;
  last_whatsapp_click: string | null;
};

type AdminNote = {
  id: string;
  note: string;
  created_by: string;
  created_at: string;
  updated_at: string | null;
  updated_by: string | null;
};

const sessionColumns = `session.id, session.reference_number, session.created_at,
  session.origin_city, session.destination_city, session.cargo_summary,
  session.consultation_complete, session.followup_status,
  (SELECT COUNT(*) FROM chat_whatsapp_clicks WHERE session_id = session.id) AS whatsapp_clicks`;

function dayBounds(date: string): [string, string] | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const midnight = new Date(date + "T00:00:00.000Z");
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date) return null;
  const start = midnight.getTime() - JAKARTA_OFFSET_MS;
  return [new Date(start).toISOString(), new Date(start + DAY_MS).toISOString()];
}

export async function getDashboardCounts(db: D1Database, now = new Date()): Promise<DashboardCounts> {
  const today = new Date(now.getTime() + JAKARTA_OFFSET_MS).toISOString().slice(0, 10);
  const bounds = dayBounds(today);
  if (!bounds) throw new Error("Tanggal dashboard tidak valid");
  const [start, end] = bounds;
  const counts = await db.prepare(
    `SELECT
      (SELECT COUNT(*) FROM chat_sessions WHERE retain_until > ?1
        AND created_at >= ?2 AND created_at < ?3) AS new_today,
      (SELECT COUNT(*) FROM chat_sessions WHERE retain_until > ?1 AND consultation_complete = 1
        AND created_at >= ?2 AND created_at < ?3) AS complete_today,
      (SELECT COUNT(*) FROM chat_sessions WHERE retain_until > ?1
        AND followup_status IN ('new', 'needs_followup')) AS pending,
      (SELECT COUNT(*) FROM chat_whatsapp_clicks AS click
        JOIN chat_sessions AS session ON session.id = click.session_id
        WHERE session.retain_until > ?1 AND click.clicked_at >= ?2 AND click.clicked_at < ?3) AS clicks_today`,
  ).bind(now.toISOString(), start, end).first<DashboardCounts>();
  if (!counts) throw new Error("Ringkasan dashboard tidak tersedia");
  return counts;
}

export async function listConversations(db: D1Database, params: URLSearchParams) {
  const query = (params.get("q") ?? "").trim().slice(0, 100);
  const requestedDate = params.get("date") ?? "";
  const bounds = dayBounds(requestedDate);
  const page = Number(params.get("page"));
  const pageNumber = Number.isInteger(page) && page >= 1 ? Math.min(page, 10000) : 1;
  const values: (string | number)[] = [new Date().toISOString()];
  const conditions = ["session.retain_until > ?"];
  if (bounds) {
    conditions.push("session.created_at >= ? AND session.created_at < ?");
    values.push(...bounds);
  }

  const words = query.toLowerCase().split(/\s*(?:→|->)\s*|\s+/).filter(Boolean).slice(0, 8);
  for (const word of words) {
    conditions.push(`(instr(lower(session.reference_number || ' ' ||
      COALESCE(session.origin_city, '') || ' ' || COALESCE(session.destination_city, '') ||
      ' ' || COALESCE(session.cargo_summary, '')), ?) > 0 OR EXISTS (
      SELECT 1 FROM chat_messages AS message WHERE message.session_id = session.id
        AND message.role = 'user' AND instr(lower(message.content), ?) > 0))`);
    values.push(word, word);
  }

  const { results } = await db.prepare(
    `SELECT ${sessionColumns} FROM chat_sessions AS session WHERE ${conditions.join(" AND ")}
     ORDER BY session.created_at DESC, session.id DESC LIMIT ? OFFSET ?`,
  ).bind(...values, PAGE_SIZE + 1, (pageNumber - 1) * PAGE_SIZE).all<ConversationRow>();
  return {
    rows: results.slice(0, PAGE_SIZE),
    hasNext: results.length > PAGE_SIZE && pageNumber < 10000,
    page: pageNumber,
    query,
    date: bounds ? requestedDate : "",
  };
}

export async function getConversation(db: D1Database, id: string) {
  const session = await db.prepare(
    `SELECT ${sessionColumns}, session.recommended_fleet,
      (SELECT MAX(clicked_at) FROM chat_whatsapp_clicks WHERE session_id = session.id) AS last_whatsapp_click
     FROM chat_sessions AS session WHERE session.id = ? AND session.retain_until > ?`,
  ).bind(id, new Date().toISOString()).first<DetailRow>();
  if (!session) return null;

  const [messages, { results: notes }] = await Promise.all([
    listSessionMessages(db, id),
    db.prepare(
      `SELECT id, note, created_by, created_at, updated_at, updated_by
       FROM chat_session_admin_notes WHERE session_id = ? ORDER BY created_at DESC, id DESC`,
    ).bind(id).all<AdminNote>(),
  ]);
  const slots = extractConsultationSlots(messages);
  const userMessages = messages.filter((message) => message.role === "user").map(({ content }) => content);
  const tonnage = userMessages.flatMap((message) => message.match(/\b\d+(?:[.,]\d+)?\s*(?:kg|kilogram|ton|kuintal)\b/gi) ?? []);
  const mentionedFleet = userMessages.map((message) => message.match(
    /\b(?:gran\s?max(?:\s+box)?|cdd(?:\s+(?:dobel\s+)?(?:bak|box))?|cde(?:\s+engkel)?(?:\s+box)?|engkel(?:\s+box)?|fuso(?:\s+(?:bak|box))?|wing\s?box|tronton|trailer)\b/i,
  )?.[0]).find(Boolean);
  return { session, messages, notes, slots, tonnage: [...new Set(tonnage)].join(", "), mentionedFleet };
}

export async function saveConversationFollowup(db: D1Database, id: string, status: string): Promise<boolean> {
  if (!Object.hasOwn(FOLLOWUP_LABELS, status)) return false;
  const { meta } = await db.prepare(
    "UPDATE chat_sessions SET followup_status = ?1, updated_at = ?2 WHERE id = ?3 AND retain_until > ?2",
  ).bind(status, new Date().toISOString(), id).run();
  return meta.changes === 1;
}

export async function saveConversationNote(
  db: D1Database,
  sessionId: string,
  author: string,
  note: string,
  noteId: string | null,
): Promise<boolean> {
  const now = new Date().toISOString();
  if (!note || note.length > 2000) return false;
  if (noteId === null) {
    const session = await db.prepare("SELECT id FROM chat_sessions WHERE id = ? AND retain_until > ?")
      .bind(sessionId, now).first();
    if (!session) return false;
    await addSessionAdminNote(db, { sessionId, note, createdBy: author, nowIso: now });
    return true;
  }

  const { meta } = await db.prepare(
    `UPDATE chat_session_admin_notes SET note = ?1, updated_at = ?2, updated_by = ?3
     WHERE id = ?4 AND session_id = ?5
       AND EXISTS (SELECT 1 FROM chat_sessions WHERE id = ?5 AND retain_until > ?2)`,
  ).bind(note, now, author, noteId, sessionId).run();
  return meta.changes === 1;
}
