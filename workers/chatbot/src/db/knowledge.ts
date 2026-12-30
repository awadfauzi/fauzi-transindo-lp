import { FLOW_SLUG } from "./chat-settings.ts";

export type PublicKnowledgeItem = {
  slug: string;
  category: string;
  title: string;
  content: string;
};

// Nominal dikelola oleh modul Harga Jual yang memiliki persetujuan dan masa berlaku sendiri.
export function containsTariffAmount(value: string): boolean {
  return /\b(?:rp\.?|idr)\s*\d|\b\d+(?:[.,]\d+)?\s*(?:rupiah|ribu|juta|miliar)\b/i.test(value);
}

const MAX_PUBLIC_KNOWLEDGE_ITEMS = 12;

// Membaca hanya view public_approved_knowledge_base dengan kolom eksplisit.
// Materi draft, archived, catatan_internal, dan metadata admin tidak pernah dibaca di jalur publik/OpenAI.
export async function getApprovedPublicKnowledgeBase(
  db: D1Database,
  limit: number = MAX_PUBLIC_KNOWLEDGE_ITEMS,
  message = "",
): Promise<PublicKnowledgeItem[]> {
  const safeLimit = Math.max(1, Math.min(MAX_PUBLIC_KNOWLEDGE_ITEMS, Math.trunc(limit)));
  const { results } = await db
    .prepare(
      `SELECT slug, category, title, content
       FROM public_approved_knowledge_base
       WHERE slug != ?2
       ORDER BY (length(title) >= 4 AND instr(lower(?3), lower(title)) > 0) DESC, sort_order ASC, slug ASC
       LIMIT ?1`,
    )
    .bind(safeLimit, FLOW_SLUG, message)
    .all<PublicKnowledgeItem>();

  return (results ?? []).filter((entry) => !containsTariffAmount(entry.title + " " + entry.content));
}
