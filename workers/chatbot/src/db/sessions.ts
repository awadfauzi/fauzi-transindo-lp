import type { ConsultationSummary } from "../conversation.ts";
import type { ChatTurn } from "../input.ts";

export const DEFAULT_RETENTION_DAYS = 90;
export const MAX_STORED_HISTORY_TURNS = 40;

function clipColumn(value: string | null, maxLen: number): string | null {
  if (!value) return null;
  return value.length > maxLen ? `${value.slice(0, maxLen - 3)}...` : value;
}

export type VisitSource = "landing_widget" | "chat_page" | "direct" | "unknown";
export type FleetCode =
  | "granmax_box"
  | "cde_engkel_box"
  | "cdd_dobel_box"
  | "cdd_dobel_bak";
export type FollowupStatus =
  | "new"
  | "needs_followup"
  | "contacted_whatsapp"
  | "quoted_manually"
  | "closed";

export type SessionMetadata = {
  visitSource?: VisitSource;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  landingPath?: string | null;
};

export type PublicSessionView = {
  id: string;
  referenceNumber: string;
  visitSource: VisitSource;
  consultationSummary: string | null;
  originCity: string | null;
  destinationCity: string | null;
  cargoSummary: string | null;
  recommendedFleet: FleetCode | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string | null;
  retainUntil: string;
};

export type CreatedSession = {
  id: string;
  referenceNumber: string;
  token: string;
  retainUntil: string;
};

type RawSessionRow = {
  id: string;
  reference_number: string;
  access_token_hash: string;
  visit_source: VisitSource;
  consultation_summary: string | null;
  origin_city: string | null;
  destination_city: string | null;
  cargo_summary: string | null;
  recommended_fleet: FleetCode | null;
  message_count: number;
  created_at: string;
  updated_at: string;
  last_message_at: string | null;
  retain_until: string;
};

type RawMessageRow = {
  id: string;
  seq: number;
  role: "user" | "assistant";
  content: string;
  created_at: string;
};

export type PublicMessageView = {
  id: string;
  seq: number;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function generateSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function hashSessionToken(token: string): Promise<string> {
  const encoded = new TextEncoder().encode(token);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoded));
  return toHex(digest);
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function generateReferenceNumber(now: Date = new Date()): string {
  const y = now.getUTCFullYear().toString();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let suffix = "";
  for (const byte of bytes) suffix += alphabet[byte % alphabet.length];
  return `FT-${y}${m}${d}-${suffix}`;
}

function addDaysIso(now: Date, days: number): string {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

function mapPublicSession(row: RawSessionRow): PublicSessionView {
  return {
    id: row.id,
    referenceNumber: row.reference_number,
    visitSource: row.visit_source,
    consultationSummary: row.consultation_summary,
    originCity: row.origin_city,
    destinationCity: row.destination_city,
    cargoSummary: row.cargo_summary,
    recommendedFleet: row.recommended_fleet,
    messageCount: row.message_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastMessageAt: row.last_message_at,
    retainUntil: row.retain_until,
  };
}

async function getAuthorizedSessionRow(
  db: D1Database,
  sessionId: string,
  sessionToken: string,
  nowIso: string = new Date().toISOString(),
): Promise<RawSessionRow | null> {
  if (!sessionId || !sessionToken) return null;

  const row = await db
    .prepare(
      `SELECT
        id,
        reference_number,
        access_token_hash,
        visit_source,
        consultation_summary,
        origin_city,
        destination_city,
        cargo_summary,
        recommended_fleet,
        message_count,
        created_at,
        updated_at,
        last_message_at,
        retain_until
      FROM chat_sessions
      WHERE id = ?1`,
    )
    .bind(sessionId)
    .first<RawSessionRow>();

  if (!row) return null;
  if (row.retain_until <= nowIso) return null;

  const providedHash = await hashSessionToken(sessionToken);
  if (!timingSafeEqualHex(providedHash, row.access_token_hash)) return null;

  return row;
}

export async function createSessionWithTurn(
  db: D1Database,
  params: {
    metadata?: SessionMetadata;
    chatMode: "mock" | "openai";
    userMessage: string;
    assistantReply: string;
    summary: ConsultationSummary;
    now?: Date;
    retentionDays?: number;
  },
): Promise<CreatedSession> {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const retainUntil = addDaysIso(now, params.retentionDays ?? DEFAULT_RETENTION_DAYS);
  const id = crypto.randomUUID();
  const referenceNumber = generateReferenceNumber(now);
  const token = generateSessionToken();
  const accessTokenHash = await hashSessionToken(token);
  const metadata = params.metadata ?? {};

  await db.batch([
    db
      .prepare(
        `INSERT INTO chat_sessions (
          id,
          reference_number,
          access_token_hash,
          visit_source,
          utm_source,
          utm_medium,
          utm_campaign,
          landing_path,
          followup_status,
          chat_mode,
          message_count,
          created_at,
          updated_at,
          last_message_at,
          retain_until,
          consultation_summary,
          origin_city,
          destination_city,
          cargo_summary,
          consultation_complete
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'new', ?9, 2, ?10, ?10, ?10, ?11,
                  ?12, ?13, ?14, ?15, ?16)`,
      )
      .bind(
        id,
        referenceNumber,
        accessTokenHash,
        metadata.visitSource ?? "unknown",
        metadata.utmSource ?? null,
        metadata.utmMedium ?? null,
        metadata.utmCampaign ?? null,
        metadata.landingPath ?? null,
        params.chatMode,
        nowIso,
        retainUntil,
        clipColumn(params.summary.text || null, 2000),
        clipColumn(params.summary.slots.origin, 120),
        clipColumn(params.summary.slots.destination, 120),
        clipColumn(params.summary.slots.cargo, 500),
        Number(params.summary.isComplete),
      ),
    db
      .prepare(
        `INSERT INTO chat_messages (id, session_id, seq, role, content, created_at)
         VALUES (?1, ?2, 1, 'user', ?3, ?4)`,
      )
      .bind(crypto.randomUUID(), id, params.userMessage, nowIso),
    db
      .prepare(
        `INSERT INTO chat_messages (id, session_id, seq, role, content, created_at)
         VALUES (?1, ?2, 2, 'assistant', ?3, ?4)`,
      )
      .bind(crypto.randomUUID(), id, params.assistantReply, nowIso),
  ]);

  return { id, referenceNumber, token, retainUntil };
}

export async function authorizeAndLoadHistory(
  db: D1Database,
  sessionId: string,
  sessionToken: string,
  now: Date = new Date(),
): Promise<{ session: PublicSessionView; history: ChatTurn[] } | null> {
  const row = await getAuthorizedSessionRow(db, sessionId, sessionToken, now.toISOString());
  if (!row) return null;

  const { results } = await db
    .prepare(
      `SELECT role, content
       FROM (
         SELECT seq, role, content
         FROM chat_messages
         WHERE session_id = ?1
         ORDER BY seq DESC
         LIMIT ?2
       )
       ORDER BY seq ASC`,
    )
    .bind(sessionId, MAX_STORED_HISTORY_TURNS)
    .all<ChatTurn>();

  // Pastikan history selalu berpasangan user -> assistant agar sesuai kontrak provider.
  const turns = results ?? [];
  const aligned: ChatTurn[] = [];
  for (const turn of turns) {
    const expectedRole = aligned.length % 2 === 0 ? "user" : "assistant";
    if (turn.role === expectedRole) aligned.push(turn);
  }
  if (aligned.length % 2 !== 0) aligned.pop();

  return { session: mapPublicSession(row), history: aligned };
}

export async function appendChatTurn(
  db: D1Database,
  params: {
    sessionId: string;
    sessionToken: string;
    userMessage: string;
    assistantReply: string;
    summary: ConsultationSummary;
    verifiedSession?: PublicSessionView;
    now?: Date;
  },
): Promise<PublicSessionView | null> {
  const nowIso = (params.now ?? new Date()).toISOString();
  const baseSession = params.verifiedSession
    ?? (await getAuthorizedSessionRow(db, params.sessionId, params.sessionToken, nowIso).then((r) => (r ? mapPublicSession(r) : null)));
  if (!baseSession) return null;

  const maxRow = await db
    .prepare(`SELECT COALESCE(MAX(seq), 0) AS max_seq FROM chat_messages WHERE session_id = ?1`)
    .bind(params.sessionId)
    .first<{ max_seq: number }>();

  const nextSeq = Number(maxRow?.max_seq ?? 0) + 1;
  const clippedSummary = clipColumn(params.summary.text || null, 2000);
  const clippedOrigin = clipColumn(params.summary.slots.origin, 120);
  const clippedDestination = clipColumn(params.summary.slots.destination, 120);
  const clippedCargo = clipColumn(params.summary.slots.cargo, 500);

  await db.batch([
    db
      .prepare(
        `INSERT INTO chat_messages (id, session_id, seq, role, content, created_at)
         VALUES (?1, ?2, ?3, 'user', ?4, ?5)`,
      )
      .bind(crypto.randomUUID(), params.sessionId, nextSeq, params.userMessage, nowIso),
    db
      .prepare(
        `INSERT INTO chat_messages (id, session_id, seq, role, content, created_at)
         VALUES (?1, ?2, ?3, 'assistant', ?4, ?5)`,
      )
      .bind(crypto.randomUUID(), params.sessionId, nextSeq + 1, params.assistantReply, nowIso),
    db
      .prepare(
        `UPDATE chat_sessions
         SET message_count = message_count + 2,
             updated_at = ?2,
             last_message_at = ?2,
             consultation_summary = COALESCE(?3, consultation_summary),
             origin_city = CASE WHEN ?3 IS NULL THEN origin_city ELSE ?4 END,
             destination_city = CASE WHEN ?3 IS NULL THEN destination_city ELSE ?5 END,
             cargo_summary = CASE WHEN ?3 IS NULL THEN cargo_summary ELSE ?6 END,
             consultation_complete = ?7
         WHERE id = ?1`,
      )
      .bind(
        params.sessionId,
        nowIso,
        clippedSummary,
        clippedOrigin,
        clippedDestination,
        clippedCargo,
        Number(params.summary.isComplete),
      ),
  ]);

  return {
    ...baseSession,
    messageCount: baseSession.messageCount + 2,
    updatedAt: nowIso,
    lastMessageAt: nowIso,
    consultationSummary: clippedSummary ?? baseSession.consultationSummary,
    originCity: clippedSummary === null ? baseSession.originCity : clippedOrigin,
    destinationCity: clippedSummary === null ? baseSession.destinationCity : clippedDestination,
    cargoSummary: clippedSummary === null ? baseSession.cargoSummary : clippedCargo,
  };
}

export async function recordAuthorizedWhatsAppClick(
  db: D1Database,
  sessionId: string,
  sessionToken: string,
  eventId: string,
): Promise<boolean> {
  const now = new Date().toISOString();
  const session = await getAuthorizedSessionRow(db, sessionId, sessionToken, now);
  if (!session) return false;

  await db.prepare(
    `INSERT INTO chat_whatsapp_clicks (id, session_id, clicked_at)
     SELECT ?1, id, ?3 FROM chat_sessions WHERE id = ?2 AND retain_until > ?3
     ON CONFLICT(id) DO NOTHING`,
  ).bind(eventId, sessionId, now).run();
  return true;
}

export async function getAuthorizedSessionWithMessages(
  db: D1Database,
  sessionId: string,
  sessionToken: string,
  now: Date = new Date(),
): Promise<{ session: PublicSessionView; messages: PublicMessageView[] } | null> {
  const row = await getAuthorizedSessionRow(db, sessionId, sessionToken, now.toISOString());
  if (!row) return null;

  return { session: mapPublicSession(row), messages: await listSessionMessages(db, sessionId) };
}

export async function listSessionMessages(db: D1Database, sessionId: string): Promise<PublicMessageView[]> {
  const { results } = await db
    .prepare(
      `SELECT id, seq, role, content, created_at
       FROM chat_messages
       WHERE session_id = ?1
       ORDER BY seq ASC`,
    )
    .bind(sessionId)
    .all<RawMessageRow>();

  return (results ?? []).map((msg) => ({
    id: msg.id,
    seq: msg.seq,
    role: msg.role,
    content: msg.content,
    createdAt: msg.created_at,
  }));
}

export async function deleteAuthorizedSession(
  db: D1Database,
  sessionId: string,
  sessionToken: string,
  now: Date = new Date(),
): Promise<boolean> {
  const row = await getAuthorizedSessionRow(db, sessionId, sessionToken, now.toISOString());
  if (!row) return false;

  const result = await db
    .prepare(`DELETE FROM chat_sessions WHERE id = ?1 AND access_token_hash = ?2`)
    .bind(row.id, row.access_token_hash)
    .run();

  return Number(result.meta?.changes ?? 0) > 0;
}

export async function purgeExpiredSessions(
  db: D1Database,
  nowIso: string = new Date().toISOString(),
): Promise<number> {
  const result = await db
    .prepare(`DELETE FROM chat_sessions WHERE retain_until <= ?1`)
    .bind(nowIso)
    .run();

  return Number(result.meta?.changes ?? 0);
}
