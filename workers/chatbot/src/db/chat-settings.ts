import { SITE } from "../../../../src/lib/site.ts";

export const DEFAULT_ASSISTANT = "Konsultasi Fauzi Transindo";
export const DEFAULT_GREETING =
  "Halo, Kak! Saya asisten konsultasi Fauzi Transindo. Untuk menyiapkan kebutuhan armada Anda, berikut 7 informasi yang akan kita bahas bertahap:\n1. Jenis barang\n2. Ukuran atau volume\n3. Berat\n4. Jumlah\n5. Rencana pengiriman\n6. Alamat muat (alamat tertulis / tautan Google Maps)\n7. Alamat tujuan (alamat tertulis / tautan Google Maps)\n\nSilakan mulai dari jenis barangnya, atau kirim beberapa info sekaligus.";
export const FIELD_LABELS = {
  origin: "wilayah asal",
  destination: "wilayah tujuan",
  cargo: "jenis atau tipe barang",
  specs: "ukuran, jumlah, atau estimasi tonase muatan",
  schedule: "jadwal pengiriman",
  loadingLabor: "ketersediaan tenaga muat dan bongkar dari pihak pengirim serta penerima",
} as const;

export type QuestionField = keyof typeof FIELD_LABELS;
export const QUESTION_FIELDS = Object.keys(FIELD_LABELS) as QuestionField[];
export type ChatFlow = { greeting: string; fields: QuestionField[] };

export const DEFAULT_FLOW: ChatFlow = { greeting: DEFAULT_GREETING, fields: QUESTION_FIELDS };
export const FLOW_SLUG = "alur-konsultasi";
export const POLICY_SLUG = "price-policy";

export type ChatSettings = {
  enabled: number;
  assistant_name: string;
  whatsapp_number: string;
  api_daily_limit: number | null;
  proposed_retention_days: number | null;
  version: number;
};

export const DEFAULT_SETTINGS: ChatSettings = {
  enabled: 1,
  assistant_name: DEFAULT_ASSISTANT,
  whatsapp_number: SITE.waNumber,
  api_daily_limit: null,
  proposed_retention_days: null,
  version: 0,
};

export async function getChatSettings(db: D1Database): Promise<ChatSettings> {
  const settings = await db.prepare(
    `SELECT enabled, assistant_name, whatsapp_number, api_daily_limit, proposed_retention_days, version
     FROM chatbot_settings WHERE id = 1`,
  ).first<ChatSettings>();
  if (!settings) throw new Error("Pengaturan chatbot tidak tersedia.");
  return settings;
}

export function parseChatFlow(content: string): ChatFlow | null {
  try {
    const flow = JSON.parse(content) as Partial<ChatFlow> | null;
    if (!flow || typeof flow.greeting !== "string" || !flow.greeting.trim() || flow.greeting.length > 600 ||
        !Array.isArray(flow.fields) || !flow.fields.length ||
        flow.fields.length !== new Set(flow.fields).size ||
        !flow.fields.every((field) => QUESTION_FIELDS.includes(field))) return null;
    return { greeting: flow.greeting, fields: flow.fields };
  } catch {
    return null;
  }
}

export async function getPublishedChatFlow(db: D1Database): Promise<ChatFlow | null> {
  const row = await db.prepare(
    "SELECT content FROM public_approved_knowledge_base WHERE slug = ? AND category = 'sop_publik'",
  ).bind(FLOW_SLUG).first<{ content: string }>();
  return row ? parseChatFlow(row.content) : null;
}

export function apiUsageDay(): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// Satu UPSERT atomik lintas instance. Kuota mengecek nilai terbaru sebelum reservasi.
export async function reserveApiRequest(db: D1Database): Promise<boolean> {
  const result = await db.prepare(
    `INSERT INTO chatbot_api_usage (day, request_count)
     SELECT ?1, 1 FROM chatbot_settings WHERE id = 1 AND enabled = 1 AND api_daily_limit BETWEEN 1 AND 100000
     ON CONFLICT(day) DO UPDATE SET request_count = request_count + 1
     WHERE request_count < (SELECT api_daily_limit FROM chatbot_settings WHERE id = 1)`,
  ).bind(apiUsageDay()).run();
  return Number(result.meta.changes) === 1;
}

export function chatWhatsAppUrl(number: string, text: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
