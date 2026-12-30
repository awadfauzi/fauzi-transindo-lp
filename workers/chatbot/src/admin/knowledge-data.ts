import {
  approveKnowledgeBaseEntry,
  KnowledgeRevisionConflict,
  upsertKnowledgeBaseEntry,
  type KnowledgeCategory,
} from "../db/admin-store.ts";
import { containsTariffAmount } from "../db/knowledge.ts";
import {
  DEFAULT_SETTINGS, FLOW_SLUG, POLICY_SLUG, parseChatFlow,
} from "../db/chat-settings.ts";

export const KNOWLEDGE_PATH = "/admin/knowledge";
export const SETTINGS_PATH = "/admin/pengaturan";
export const POLICY_PATH = "/admin/price-policy";

export const CATEGORIES = {
  layanan: "Informasi layanan",
  area_layanan: "Wilayah pengiriman",
  faq: "FAQ",
  syarat_ketentuan: "Ketentuan umum pengiriman",
  armada: "Spesifikasi armada",
  sop_publik: "Panduan konsultasi",
  catatan_internal: "Internal",
} satisfies Record<KnowledgeCategory, string>;

export type KnowledgeEntry = {
  slug: string;
  category: KnowledgeCategory;
  title: string;
  content: string;
  visibility: "public" | "internal";
  status: "draft" | "approved" | "archived";
  fleet_code: string | null;
  version: number;
  published_version: number | null;
};

export type KnowledgeRevision = Pick<KnowledgeEntry, "category" | "title" | "content" | "status" | "version" | "fleet_code"> & {
  changed_by: string;
  changed_at: string;
};

const entryColumns = `entry.slug, entry.category, entry.title, entry.content, entry.visibility, entry.status,
  entry.fleet_code, entry.version, (SELECT version FROM knowledge_base_revisions
    WHERE entry_id = entry.id AND status = 'approved' AND visibility = 'public'
      AND sequence > coalesce((SELECT max(sequence) FROM knowledge_base_revisions
        WHERE entry_id = entry.id AND status = 'archived'), 0)
    ORDER BY sequence DESC LIMIT 1) AS published_version`;

export async function getKnowledgeEntry(db: D1Database, slug: string) {
  return db.prepare(
    `SELECT ${entryColumns} FROM knowledge_base_entries AS entry WHERE entry.slug = ?`,
  ).bind(slug).first<KnowledgeEntry>();
}

export async function listKnowledge(db: D1Database, page: number) {
  const { results } = await db.prepare(
    `SELECT ${entryColumns} FROM knowledge_base_entries AS entry
     WHERE entry.visibility = 'public' AND entry.slug NOT IN (?1, ?2)
     ORDER BY entry.updated_at DESC, entry.slug LIMIT 21 OFFSET ?3`,
  ).bind(FLOW_SLUG, POLICY_SLUG, (page - 1) * 20).all<KnowledgeEntry>();
  return results;
}

export async function listKnowledgeHistory(db: D1Database, slug: string, page: number) {
  const { results } = await db.prepare(
    `SELECT revision.category, revision.title, revision.content, revision.status, revision.version,
      revision.fleet_code, revision.changed_by, revision.changed_at
     FROM knowledge_base_revisions AS revision JOIN knowledge_base_entries AS entry ON entry.id = revision.entry_id
     WHERE entry.slug = ?1 ORDER BY revision.sequence DESC LIMIT 21 OFFSET ?2`,
  ).bind(slug, (page - 1) * 20).all<KnowledgeRevision>();
  return results;
}

function field(form: URLSearchParams, name: string) {
  return form.get(name)?.trim() ?? "";
}

export function isArticleSlug(slug: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length <= 80 &&
    slug !== FLOW_SLUG && slug !== POLICY_SLUG;
}

export async function submitKnowledge(db: D1Database, form: URLSearchParams, owner: string, path: string) {
  const action = field(form, "action");
  const isFlow = path === SETTINGS_PATH;
  const isPolicy = path === POLICY_PATH;
  const slug = isFlow ? FLOW_SLUG : isPolicy ? POLICY_SLUG : field(form, "slug").toLowerCase();
  const version = Number(field(form, "version"));
  const fail = (error: string) => ({ ok: false as const, error, slug });
  const saved = { ok: true as const, slug };
  const stale = "Versi sudah berubah. Muat ulang sebelum menyimpan atau menyetujui.";

  if ((!isFlow && !isPolicy && !isArticleSlug(slug)) || !Number.isSafeInteger(version) || version < 0) {
    return fail("ID artikel atau versi tidak valid.");
  }
  const existing = await getKnowledgeEntry(db, slug);
  if (!isPolicy && existing?.visibility === "internal") return fail("Entri internal tidak dapat diterbitkan.");
  if ((existing?.version ?? 0) !== version) return fail(stale);

  if (action === "publish" && !isPolicy) {
    if (field(form, "confirm") !== "yes") return fail("Centang konfirmasi sebelum menerbitkan.");
    if (isFlow && !parseChatFlow(existing?.content ?? "")) return fail("Alur konsultasi tidak valid.");
    if (existing && containsTariffAmount(existing.title + " " + existing.content)) {
      return fail("Nominal tarif hanya boleh dikelola di Harga Jual.");
    }
    return await approveKnowledgeBaseEntry(db, { slug, expectedVersion: version, approvedBy: owner })
      ? saved : fail("Draft tidak dapat diterbitkan. Untuk armada, validasi spesifikasi dan status aktif di Master Armada.");
  }
  if (action === "archive" && !isPolicy && existing?.published_version) {
    const result = await db.prepare(
      `UPDATE knowledge_base_entries SET status = 'archived', version = version + 1,
       updated_by = ?2, updated_at = ?3, approved_by = NULL, approved_at = NULL
       WHERE slug = ?1 AND version = ?4`,
    ).bind(slug, owner, new Date().toISOString(), version).run();
    return result.meta.changes ? saved : fail(stale);
  }
  if (action !== "save") return fail("Aksi tidak valid.");

  const rawCategory = field(form, "category");
  if (!isFlow && !isPolicy && (rawCategory === "catatan_internal" || !Object.hasOwn(CATEGORIES, rawCategory))) {
    return fail("Kategori artikel tidak valid.");
  }
  const category = isFlow ? "sop_publik" : isPolicy ? "catatan_internal" : rawCategory as KnowledgeCategory;
  const fleetCode = category === "armada" ? field(form, "fleetCode") : null;
  const fleet = fleetCode
    ? await db.prepare("SELECT code FROM fleet_types WHERE code = ?").bind(fleetCode).first()
    : null;
  if (category === "armada" && !fleet) return fail("Pilih armada dari Master Armada.");

  const title = isFlow ? "Alur konsultasi" : isPolicy ? "Price Policy" :
    category === "armada" ? "Spesifikasi armada" : field(form, "title");
  const content = isFlow
    ? JSON.stringify({ greeting: field(form, "greeting"), fields: form.getAll("fields") })
    : category === "armada" ? "Lihat spesifikasi di Master Armada." : field(form, "content");

  if (!title || title.length > 150 || !content || content.length > 2400 || (isFlow && !parseChatFlow(content))) {
    return fail("Isi judul dan materi yang valid. Untuk alur, isi sapaan dan pilih minimal satu informasi.");
  }
  if (!isPolicy && containsTariffAmount(title + " " + content)) {
    return fail("Nominal tarif hanya boleh dikelola di Harga Jual.");
  }
  const oldSlug = field(form, "originalSlug");
  if (!isFlow && !isPolicy && version > 0 && oldSlug !== slug) return fail("ID artikel yang sudah ada tidak dapat diubah.");
  const order = existing ? undefined : 0;
  try {
    await upsertKnowledgeBaseEntry(db, {
      slug, category, title, content, fleetCode, expectedVersion: version, sortOrder: order,
      visibility: isPolicy ? "internal" : "public", updatedBy: owner,
    });
    return saved;
  } catch (error) {
    if (error instanceof KnowledgeRevisionConflict || String(error).includes("UNIQUE constraint failed")) return fail(stale);
    throw error;
  }
}

export async function saveChatSettings(db: D1Database, form: URLSearchParams, owner: string): Promise<string | null> {
  const enabled = field(form, "enabled");
  const name = field(form, "assistantName");
  const phone = field(form, "whatsappNumber").replace(/[+ ()-]/g, "").replace(/^0/, "62");
  const quota = field(form, "apiDailyLimit");
  const retention = field(form, "retentionDays");
  if (!["0", "1"].includes(enabled) || !name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name) ||
      phone !== DEFAULT_SETTINGS.whatsapp_number ||
      (quota && (!/^\d{1,6}$/.test(quota) || Number(quota) > 100000)) ||
      (retention && (!/^\d{1,4}$/.test(retention) || Number(retention) < 1 || Number(retention) > 3650))) {
    return "Pengaturan tidak valid. Gunakan nomor WhatsApp resmi dan batas yang tertera.";
  }
  const result = await db.prepare(
    `UPDATE chatbot_settings SET enabled = ?1, assistant_name = ?2, whatsapp_number = ?3,
     api_daily_limit = ?4, proposed_retention_days = ?5, version = version + 1, updated_by = ?6,
     updated_at = ?7 WHERE id = 1 AND version = ?8`,
  ).bind(Number(enabled), name, phone, quota ? Number(quota) : null, retention ? Number(retention) : null,
    owner, new Date().toISOString(), field(form, "settingsVersion")).run();
  return result.meta.changes ? null : "Pengaturan sudah berubah. Muat ulang sebelum menyimpan.";
}
