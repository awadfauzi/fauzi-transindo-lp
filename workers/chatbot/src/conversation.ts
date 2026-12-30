import type { ChatTurn } from "./input.ts";

export const UNCONFIRMED_LABEL = "Belum Dikonfirmasi";

export type ConsultationFieldKey =
  | "cargo"
  | "dimensions"
  | "weight"
  | "quantity"
  | "schedule"
  | "origin"
  | "destination"
  | "loadingLabor";

export const CONSULTATION_FIELD_ORDER: ConsultationFieldKey[] = [
  "cargo",
  "dimensions",
  "weight",
  "quantity",
  "schedule",
  "origin",
  "destination",
  "loadingLabor",
];

export type ConsultationSlots = {
  cargo: string | null;
  dimensions: string | null;
  weight: string | null;
  quantity: string | null;
  specs: string | null;
  origin: string | null;
  destination: string | null;
  schedule: string | null;
  loadingLabor: string | null;
};

export type ConsultationStage = "collecting" | "awaiting_confirmation" | "confirmed";

export type ConsultationAnalysis = {
  slots: ConsultationSlots;
  skippedFields: ConsultationFieldKey[];
  stage: ConsultationStage;
  isConfirmed: boolean;
  lastCorrectedFields: ConsultationFieldKey[];
  lastSkippedField: ConsultationFieldKey | null;
  lastAskedField: ConsultationFieldKey | null;
};

export type ConsultationSummary = {
  text: string;
  isComplete: boolean;
  isConfirmed: boolean;
  stage: ConsultationStage;
  missingFields: string[];
  skippedFields: ConsultationFieldKey[];
  slots: ConsultationSlots;
};

const KNOWN_CITIES = [
  "Bandung",
  "Jakarta",
  "Bogor",
  "Depok",
  "Tangerang",
  "Bekasi",
  "Cimahi",
  "Cirebon",
  "Karawang",
  "Garut",
  "Tasikmalaya",
  "Sukabumi",
  "Semarang",
  "Solo",
  "Yogyakarta",
  "Jogja",
  "Surabaya",
  "Malang",
  "Serang",
  "Cilegon",
  "Lampung",
  "Palembang",
  "Medan",
  "Pekanbaru",
  "Denpasar",
  "Bali",
  "Lombok",
  "Mataram",
  "Sumedang",
  "Subang",
  "Purwakarta",
  "Majalengka",
  "Indramayu",
  "Kuningan",
  "Tegal",
  "Pekalongan",
  "Purwokerto",
  "Magelang",
  "Kudus",
  "Kediri",
  "Sidoarjo",
  "Gresik",
];

const SKIP_RE =
  /^(?:maaf\s+)?(?:belum\s+(?:tahu|tau|ada|pasti|fix|jelas|diukur|ditimbang|dihitung|tentu|siap|ditentukan)|tidak\s+tahu|nggak\s+tahu|gak\s+tahu|ga\s+tahu|kurang\s+tahu|kurang\s+tau|belom\s+(?:tahu|tau|ada)|nanti\s+(?:dulu|saja|aja|menyusul)|menyusul|lewati(?:\s+dulu)?|skip(?:\s+dulu)?|kosong(?:kan)?\s*dulu|belum\s+bisa\s+pastikan|-)\.?$/i;

const SKIP_INLINE_RE =
  /\b(?:belum\s+(?:tahu|tau|ada|pasti|fix|diukur|ditimbang|dihitung|tentu)|tidak\s+tahu|nggak\s+tahu|gak\s+tahu|kurang\s+tahu|nanti\s+dulu|menyusul|lewati|skip)\b/i;

const CORRECTION_RE =
  /\b(?:ralat|koreksi|ubah|ganti|revisi|maksud(?:nya| saya)|salah(?:\s+ketik|\s+tulis)?|ternyata|bukan\s+.+?\s+(?:tapi|melainkan))\b/i;

const CONFIRM_EXPLICIT_RE =
  /\b(?:sudah\s+selesai|konsultasi\s+selesai|selesai\s*(?:saja|aja|ya|kak|dok)?|sudah\s+cukup|cukup\s*(?:itu|segitu|saja|aja|ya|kak)?|siapkan\s+ringkasan|buat(?:kan)?\s+ringkasan|tampilkan\s+ringkasan|konfirmasi\s+selesai|lanjut(?:kan)?\s*(?:ke\s*)?(?:wa|whatsapp))\b/i;

const CONFIRM_SHORT_RE =
  /^(?:ya|iya|yup|oke|ok|okey|siap|sudah|betul|benar|sesuai|deal|fix|pas|lanjut|selesai|cukup)(?:[\s,!.]+(?:kak|min|admin|ya|sudah|sesuai|benar|selesai|cukup|lanjut|boleh|silakan))*[.!?]*$/i;

function cleanSnippet(value: string, maxLength = 120): string {
  const collapsed = value.replace(/\s+/g, " ").trim().replace(/^[:;\-,\s]+|[,;\s]+$/g, "");
  return collapsed.length > maxLength ? `${collapsed.slice(0, maxLength - 3)}...` : collapsed;
}

function isGoogleMapsUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    if (host === "maps.app.goo.gl") return url;
    if (host === "goo.gl" && url.pathname.startsWith("/maps")) return url;
    if (host === "maps.google.com" || host === "maps.google.co.id") return url;
    if (
      (host === "www.google.com" ||
        host === "google.com" ||
        host === "www.google.co.id" ||
        host === "google.co.id") &&
      url.pathname.startsWith("/maps")
    ) {
      return url;
    }
    return null;
  } catch {
    return null;
  }
}

export function extractGoogleMapsLinks(text: string): Array<{ raw: string; formatted: string; index: number }> {
  const found: Array<{ raw: string; formatted: string; index: number }> = [];
  const urlRe = /https:\/\/[^\s<>"')]+/gi;
  let match: RegExpExecArray | null;
  while ((match = urlRe.exec(text)) !== null) {
    const cleaned = match[0].replace(/[.,;!?]+$/g, "");
    const parsed = isGoogleMapsUrl(cleaned);
    if (!parsed) continue;

    let label = "";
    const placeMatch = /\/maps\/place\/([^/@?]+)/i.exec(parsed.pathname);
    if (placeMatch) {
      try {
        label = decodeURIComponent(placeMatch[1].replaceAll("+", " ")).trim();
      } catch {
        label = placeMatch[1].replaceAll("+", " ").trim();
      }
    }
    if (!label) {
      const q = parsed.searchParams.get("q") || parsed.searchParams.get("query");
      if (q) label = q.trim();
    }
    if (!label) {
      const coordMatch = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(parsed.pathname);
      if (coordMatch) label = `Koordinat ${coordMatch[1]}, ${coordMatch[2]}`;
    }

    const safeUrl = cleaned.length > 90 ? `${parsed.origin}${parsed.pathname.slice(0, 55)}` : cleaned;
    const formatted = label
      ? cleanSnippet(`${label} (${safeUrl})`, 115)
      : cleanSnippet(`Google Maps: ${safeUrl}`, 115);

    found.push({ raw: cleaned, formatted, index: match.index });
  }
  return found;
}

function stripUrls(text: string): string {
  return text.replace(/https?:\/\/\S+/gi, " ").replace(/\s+/g, " ").trim();
}

const STOP_BOUNDARY =
  "(?=[;\\n!?]|\\s+(?:alamat\\s+(?:tujuan|muat|bongkar)|tujuan\\b|tanggal\\b|tgl\\b|besok\\b|lusa\\b|hari\\s+ini\\b|minggu\\b|senin\\b|selasa\\b|rabu\\b|kamis\\b|jumat\\b|sabtu\\b|jadwal\\b|rencana\\b|muatan\\b|barang\\b|jenis\\b|berat\\b|ukuran\\b|volume\\b|jumlah\\b|ton\\b|kg\\b|dus\\b|koli\\b|tenaga\\b|kuli\\b|bantu\\b|untuk\\b|$))";

const DARI_KE_RE = new RegExp(
  `\\bdari\\s+([a-zA-Z0-9\\s.,/-]{2,65}?)\\s+(?:ke|menuju|tujuan)\\s+([a-zA-Z0-9\\s.,/-]{2,65}?)${STOP_BOUNDARY}`,
  "i",
);

const ORIGIN_MATCH_RE = new RegExp(
  `\\b(?:alamat\\s*(?:muat|jemput|asal)|lokasi\\s*(?:muat|jemput|asal)|asal|muat\\s+(?:di|dari)|jemput(?:\\s+di|\\s+dari)?|pickup(?:\\s+di|\\s+dari)?)\\b(?:\\s*[:=-]\\s*|\\s+)([a-zA-Z0-9\\s.,/-]{2,90}?)${STOP_BOUNDARY}`,
  "i",
);

const DEST_MATCH_RE = new RegExp(
  `\\b(?:alamat\\s*(?:tujuan|bongkar|kirim)|lokasi\\s*(?:tujuan|bongkar)|tujuan(?:\\s+ke|\\s+di)?|kirim\\s+ke|antar\\s+ke|bongkar\\s+di|(?:ubah|ganti|ralat|koreksi)[^.,;\\n]{0,25}?tujuan[^.,;\\n]{0,15}?(?:ke|jadi)|ke)\\b(?:\\s*[:=-]\\s*|\\s+)([a-zA-Z0-9\\s.,/-]{2,90}?)${STOP_BOUNDARY}`,
  "i",
);

const BUKAN_TAPI_DEST_RE =
  /\b(?:tujuan|bongkar)\b[^.\n]{0,30}?\bbukan\b[^.\n]{1,35}?\b(?:tapi|melainkan|jadi)\s+([a-zA-Z0-9\s.,/-]{2,70}?)(?=[.;\n!?]|$)/i;

const BUKAN_TAPI_ORIGIN_RE =
  /\b(?:muat|asal|jemput)\b[^.\n]{0,30}?\bbukan\b[^.\n]{1,35}?\b(?:tapi|melainkan|jadi)\s+([a-zA-Z0-9\s.,/-]{2,70}?)(?=[.;\n!?]|$)/i;

const CITY_CANONICAL = new Map(KNOWN_CITIES.map((city) => [city.toLowerCase(), city]));
const KNOWN_CITIES_RE = new RegExp(`\\b(?:${KNOWN_CITIES.map((c) => c.toLowerCase()).join("|")})\\b`, "gi");

function findRoute(
  text: string,
  askedField: ConsultationFieldKey | null,
  currentSlots: ConsultationSlots,
): { origin: string | null; destination: string | null } {
  let origin: string | null = null;
  let destination: string | null = null;

  const mapsLinks = extractGoogleMapsLinks(text);
  const textWithoutUrls = stripUrls(text);

  // 1. Tangani tautan Google Maps (tanpa API berbayar)
  if (mapsLinks.length >= 2) {
    origin = mapsLinks[0].formatted;
    destination = mapsLinks[1].formatted;
  } else if (mapsLinks.length === 1) {
    const link = mapsLinks[0];
    const before = text.slice(0, link.index).toLowerCase();
    const after = text.slice(link.index + link.raw.length).toLowerCase();
    const context = `${before} ${after}`;
    const note = textWithoutUrls
      .replace(
        /\b(?:alamat\s*(?:muat|jemput|asal|tujuan|bongkar|kirim)|tautan|link|google\s*maps|gmaps|maps|lokasi\s*(?:muat|asal|tujuan|bongkar)|ralat|koreksi|ubah|ganti|ke|dari|untuk|di|ini)\b[:\s-]*/gi,
        "",
      )
      .trim();
    const combined = note.length >= 3 && note.length <= 60 && !link.formatted.toLowerCase().includes(note.toLowerCase())
      ? cleanSnippet(`${note} (${link.raw})`, 115)
      : link.formatted;

    const hintsDest = /\b(?:tujuan|bongkar|antar|drop|kirim\s+ke|menuju|ke)\b/.test(before.slice(-40));
    const hintsOrigin = /\b(?:muat|asal|jemput|pickup|pick\s*up|dari)\b/.test(before.slice(-40));

    if (hintsDest && !hintsOrigin) {
      destination = combined;
    } else if (hintsOrigin && !hintsDest) {
      origin = combined;
    } else if (askedField === "destination") {
      destination = combined;
    } else if (askedField === "origin") {
      origin = combined;
    } else if (/\b(?:tujuan|bongkar)\b/.test(context)) {
      destination = combined;
    } else if (/\b(?:muat|asal|jemput)\b/.test(context)) {
      origin = combined;
    } else if (!currentSlots.origin) {
      origin = combined;
    } else {
      destination = combined;
    }
  }

  // 2. Pola alamat tertulis eksplisit (regex terkompilasi di level modul)
  if (!origin && !destination) {
    const dariKe = DARI_KE_RE.exec(textWithoutUrls);
    if (dariKe) {
      origin = cleanSnippet(dariKe[1], 110);
      destination = cleanSnippet(dariKe[2], 110);
      return { origin, destination };
    }
  }

  if (!origin) {
    const originMatch = ORIGIN_MATCH_RE.exec(textWithoutUrls);
    if (originMatch && !SKIP_INLINE_RE.test(originMatch[1])) {
      origin = cleanSnippet(originMatch[1], 110);
    }
  }

  if (!destination) {
    const destMatch = DEST_MATCH_RE.exec(textWithoutUrls);
    if (destMatch && !SKIP_INLINE_RE.test(destMatch[1]) && !/^(?:wa|whatsapp|admin|tim|sini|depan)$/i.test(destMatch[1].trim())) {
      destination = cleanSnippet(destMatch[1], 110);
    }
  }

  const bukanTapiDest = BUKAN_TAPI_DEST_RE.exec(textWithoutUrls);
  if (bukanTapiDest) {
    destination = cleanSnippet(bukanTapiDest[1], 110);
  }
  const bukanTapiOrigin = BUKAN_TAPI_ORIGIN_RE.exec(textWithoutUrls);
  if (bukanTapiOrigin) {
    origin = cleanSnippet(bukanTapiOrigin[1], 110);
  }

  // Fallback kota dikenal (satu pemindaian regex tunggal)
  if (!origin || !destination) {
    KNOWN_CITIES_RE.lastIndex = 0;
    const mentioned: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = KNOWN_CITIES_RE.exec(textWithoutUrls)) !== null) {
      const canonical = CITY_CANONICAL.get(m[0].toLowerCase());
      if (canonical && !mentioned.includes(canonical)) {
        mentioned.push(canonical);
        if (mentioned.length === 2) break;
      }
    }

    if (mentioned.length >= 2 && !origin && !destination) {
      origin = mentioned[0];
      destination = mentioned[1];
    } else if (mentioned.length === 1) {
      if (askedField === "destination" && !destination) {
        destination = cleanSnippet(textWithoutUrls, 110);
      } else if (askedField === "origin" && !origin) {
        origin = cleanSnippet(textWithoutUrls, 110);
      } else if (!origin && !currentSlots.origin && !/\b(?:tujuan|ke)\b/i.test(textWithoutUrls)) {
        origin = mentioned[0];
      }
    }
  }

  return { origin, destination };
}

function detectCargo(text: string): string | null {
  const clean = stripUrls(text);
  const explicit = /\b(?:jenis\s+barang|barang(?:nya)?|muatan(?:nya)?)\s*[:=-]\s*([^,.;\n]{2,80})/i.exec(clean);
  if (explicit && !SKIP_INLINE_RE.test(explicit[1])) {
    return cleanSnippet(explicit[1], 100);
  }
  const correction = /\b(?:ralat|koreksi|ubah|ganti)\s+(?:jenis\s+)?barang(?:nya)?\s+(?:jadi|ke)\s+([^,.;\n]{2,80})/i.exec(clean);
  if (correction) return cleanSnippet(correction[1], 100);

  if (
    /\b(pindahan\s+(?:rumah|kos|kantor|apartemen)|furnitur|furniture|sofa|kasur|lemari|kulkas|meja|kursi|dus|kardus|karton|palet|pallet|mesin|material|besi|semen|kayu|keramik|tekstil|kain|pakaian|garment|elektronik|sparepart|bahan\s+baku|produk|makanan|minuman|logistik|proyek|barang\s+dagangan|stok|peralatan|alat|buku|sepeda|motor|etalase|ac|tv|komputer|dokumen|arsip|baju|sepatu|kosmetik|obat|sembako|beras|buah|sayur|kaca|pipa|kabel|panel|genset|kompresor)\b/i.test(
      clean,
    )
  ) {
    return cleanSnippet(clean, 100);
  }
  return null;
}

function detectDimensions(text: string): string | null {
  const clean = stripUrls(text);
  const explicit = /\b(?:ukuran|volume|dimensi)\s*(?:barang|muatan|paket|dus)?\s*[:=-]\s*([^,;\n]{2,80})/i.exec(clean);
  if (explicit && !SKIP_INLINE_RE.test(explicit[1])) {
    return cleanSnippet(explicit[1], 90);
  }
  const dimPattern =
    /\b\d+(?:[.,]\d+)?\s*(?:cm|mm|m|meter)?\s*[x×]\s*\d+(?:[.,]\d+)?(?:\s*(?:cm|mm|m|meter)?\s*[x×]\s*\d+(?:[.,]\d+)?)?\s*(?:cm|mm|meter|m\b)?/gi;
  const volPattern = /\b\d+(?:[.,]\d+)?\s*(?:m3|m³|kubik|cbm|liter|l\b|cm|meter|m\b)/gi;
  const dims = clean.match(dimPattern) ?? [];
  const vols = clean.match(volPattern) ?? [];
  const combined = [...new Set([...dims, ...vols].map((v) => v.trim()))];
  if (combined.length) {
    return cleanSnippet(combined.join(", "), 90);
  }
  return null;
}

function detectWeight(text: string): string | null {
  const clean = stripUrls(text);
  const explicit = /\b(?:berat|tonase|bobot)\s*(?:total|barang|muatan)?\s*[:=-]\s*([^,;\n]{2,60})/i.exec(clean);
  if (explicit && !SKIP_INLINE_RE.test(explicit[1])) {
    return cleanSnippet(explicit[1], 80);
  }
  const matches = clean.match(/\b\d+(?:[.,]\d+)?\s*(?:kg|kilogram|ton|kw|kuintal|gram|gr)\b/gi);
  if (matches?.length) {
    return cleanSnippet([...new Set(matches.map((m) => m.trim()))].join(", "), 80);
  }
  return null;
}

function detectQuantity(text: string): string | null {
  const clean = stripUrls(text);
  const explicit = /\b(?:jumlah|qty|kuantitas|banyaknya)\s*(?:barang|muatan)?\s*[:=-]\s*([^,;\n]{1,60})/i.exec(clean);
  if (explicit && !SKIP_INLINE_RE.test(explicit[1])) {
    return cleanSnippet(explicit[1], 80);
  }
  const matches = clean.match(
    /\b\d+(?:[.,]\d+)?\s*(?:dus|kardus|karton|koli|box|boks|palet|pallet|unit|buah|pcs|karung|sak|ikat|roll|drum|paket|set|peti|kontainer|batang|lembar|bungkus|botol|galon|tabung)\b/gi,
  );
  if (matches?.length) {
    return cleanSnippet([...new Set(matches.map((m) => m.trim()))].join(", "), 80);
  }
  return null;
}

function detectSchedule(text: string): string | null {
  const clean = stripUrls(text);
  const explicit = /\b(?:rencana\s+pengiriman|jadwal(?:\s+pengiriman)?|tanggal(?:\s+kirim)?|tgl(?:\s+kirim)?)\s*[:=-]\s*([^,;\n]{2,60})/i.exec(clean);
  if (explicit && !SKIP_INLINE_RE.test(explicit[1])) {
    return cleanSnippet(explicit[1], 60);
  }
  const scheduleMatch =
    /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d{1,2}\s+(?:januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|jan|feb|mar|apr|jun|jul|agu|agt|sep|okt|nov|des)(?:\s+\d{4})?|hari\s+ini|besok|lusa|minggu\s+depan|pekan\s+depan|bulan\s+depan|akhir\s+minggu|akhir\s+bulan|secepatnya|fleksibel|(?:hari\s+)?(?:senin|selasa|rabu|kamis|jumat|sabtu|minggu)(?:\s+(?:depan|pagi|siang|sore|malam))?)\b/i.exec(
      clean,
    );
  return scheduleMatch ? cleanSnippet(scheduleMatch[0], 60) : null;
}

function detectLoadingLabor(text: string): string | null {
  const clean = stripUrls(text);
  if (
    /\b(tenaga\s*(?:muat|bongkar|bantu)|kuli|porter|helper|loading|unloading|bongkar\s*muat|muat\s*bongkar|muat\s*sendiri|bongkar\s*sendiri|ada\s*orang|tidak\s*perlu\s*tenaga|gak\s*perlu\s*tenaga|nggak\s*perlu\s*tenaga|tanpa\s*tenaga|butuh\s*(?:bantuan\s*)?(?:muat|bongkar|tenaga)|perlu\s*(?:bantuan\s*)?(?:muat|bongkar|tenaga)|sendiri\s*di\s*(?:asal|tujuan|kedua)|kedua\s*pihak)\b/i.test(
      clean,
    )
  ) {
    return cleanSnippet(clean, 100);
  }
  return null;
}

export function detectAskedField(assistantMessage: string | undefined): ConsultationFieldKey | null {
  if (!assistantMessage) return null;
  const lower = assistantMessage.toLowerCase();
  if (/konsultasinya\s+sudah\s+selesai|apakah\s+ada\s+data\s+yang\s+ingin|konfirmasi\s+selesai/.test(lower)) {
    return null;
  }
  if (/tenaga\s+(?:muat|bongkar)|bongkar\s+muat/.test(lower)) return "loadingLabor";
  if (/alamat\s+tujuan|lokasi\s+tujuan|dikirim\s+ke\s+mana|wilayah\s+tujuan/.test(lower)) return "destination";
  if (/alamat\s+muat|lokasi\s+muat|penjemputan|dijemput\s+dari|wilayah\s+asal/.test(lower)) return "origin";
  if (/rencana\s+(?:jadwal\s+)?pengiriman|jadwal\s+pengiriman|kapan\s+rencana/.test(lower)) return "schedule";
  if (/jumlah\s+(?:barang|muatan|koli|dus)|berapa\s+banyak|berapa\s+jumlah/.test(lower)) return "quantity";
  if (/berat\s+(?:total|barang|muatan)|estimasi\s+berat|berapa\s+berat|tonase/.test(lower)) return "weight";
  if (/ukuran\s+atau\s+volume|dimensi\s+atau\s+volume|ukuran\s+barang/.test(lower)) return "dimensions";
  if (/jenis\s+(?:atau\s+tipe\s+)?barang|barang\s+apa\s+yang/.test(lower)) return "cargo";
  return null;
}

function isConfirmationPrompt(assistantMessage: string | undefined): boolean {
  if (!assistantMessage) return false;
  return /konsultasinya\s+sudah\s+selesai|siapkan\s+ringkasan|apakah\s+ada\s+data\s+yang\s+ingin\s+ditambahkan/i.test(
    assistantMessage,
  );
}

function buildCombinedSpecs(slots: Pick<ConsultationSlots, "dimensions" | "weight" | "quantity">): string | null {
  const parts: string[] = [];
  if (slots.quantity) parts.push(slots.quantity);
  if (slots.dimensions) parts.push(slots.dimensions);
  if (slots.weight) parts.push(slots.weight);
  return parts.length ? cleanSnippet(parts.join(", "), 120) : null;
}

function looksLikeQuestion(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed.endsWith("?") &&
    /\b(?:berapa|apakah|bisa|bagaimana|gimana|ada|tarif|harga|biaya|ongkir|armada|spesifikasi|kapasitas|dimensi)\b/i.test(
      trimmed,
    )
  );
}

function isDirectSkip(text: string): boolean {
  const cleaned = text.trim();
  return SKIP_RE.test(cleaned);
}

function isConfirmationMessage(text: string, afterConfirmationPrompt: boolean): boolean {
  const trimmed = text.trim();
  if (CONFIRM_EXPLICIT_RE.test(trimmed)) return true;
  if (afterConfirmationPrompt && CONFIRM_SHORT_RE.test(trimmed)) return true;
  return false;
}

export function analyzeConsultation(
  history: ChatTurn[],
  latestMessage?: string,
): ConsultationAnalysis {
  const pairs: Array<{ assistant?: string; user: string }> = [];
  let lastAssistant: string | undefined;
  for (const turn of history) {
    if (turn.role === "assistant") {
      lastAssistant = turn.content;
    } else {
      pairs.push({ assistant: lastAssistant, user: turn.content });
    }
  }
  if (latestMessage !== undefined) {
    pairs.push({ assistant: lastAssistant, user: latestMessage });
  }

  const slots: ConsultationSlots = {
    cargo: null,
    dimensions: null,
    weight: null,
    quantity: null,
    specs: null,
    origin: null,
    destination: null,
    schedule: null,
    loadingLabor: null,
  };
  const skipped = new Set<ConsultationFieldKey>();
  let isConfirmed = false;
  let lastCorrectedFields: ConsultationFieldKey[] = [];
  let lastSkippedField: ConsultationFieldKey | null = null;
  let lastAskedField: ConsultationFieldKey | null = null;

  for (let i = 0; i < pairs.length; i += 1) {
    const { assistant, user } = pairs[i];
    const isLastTurn = i === pairs.length - 1;
    const askedField = detectAskedField(assistant);
    const afterConfirmPrompt = isConfirmationPrompt(assistant);
    if (isLastTurn) {
      lastAskedField = askedField;
      lastCorrectedFields = [];
      lastSkippedField = null;
    }

    const trimmed = user.trim();
    const isCorrection = CORRECTION_RE.test(trimmed);
    const confirmsNow = isConfirmationMessage(trimmed, afterConfirmPrompt);

    const setSlot = (field: ConsultationFieldKey, value: string | null) => {
      if (!value) return;
      const hadPrev = slots[field] !== null && slots[field] !== value;
      slots[field] = value;
      skipped.delete(field);
      if (isLastTurn && hadPrev) {
        lastCorrectedFields.push(field);
      }
    };

    const route = findRoute(trimmed, askedField, slots);
    const cargo = detectCargo(trimmed);
    const dimensions = detectDimensions(trimmed);
    const weight = detectWeight(trimmed);
    const quantity = detectQuantity(trimmed);
    const schedule = detectSchedule(trimmed);
    const loadingLabor = detectLoadingLabor(trimmed);

    const hasAnyExplicit = Boolean(
      route.origin || route.destination || cargo || dimensions || weight || quantity || schedule || loadingLabor,
    );

    if (route.origin) setSlot("origin", route.origin);
    if (route.destination) setSlot("destination", route.destination);
    if (cargo) setSlot("cargo", cargo);
    if (dimensions) setSlot("dimensions", dimensions);
    if (weight) setSlot("weight", weight);
    if (quantity) setSlot("quantity", quantity);
    if (schedule) setSlot("schedule", schedule);
    if (loadingLabor) setSlot("loadingLabor", loadingLabor);

    // Cek lewati sementara (skip) untuk bidang yang sedang ditanyakan
    if (askedField && (isDirectSkip(trimmed) || (!hasAnyExplicit && SKIP_INLINE_RE.test(trimmed)))) {
      if (!slots[askedField]) {
        skipped.add(askedField);
        if (isLastTurn) lastSkippedField = askedField;
      }
    } else if (askedField && !hasAnyExplicit && !confirmsNow && !looksLikeQuestion(trimmed) && !isCorrection) {
      // Jawaban kontekstual natural langsung untuk pertanyaan asisten sebelumnya
      const contextual = cleanSnippet(trimmed, askedField === "origin" || askedField === "destination" ? 110 : 90);
      if (contextual.length >= 1) {
        if (askedField === "loadingLabor") {
          if (/^(?:ya|iya|butuh|perlu|pakai|mohon)/i.test(contextual)) {
            setSlot("loadingLabor", cleanSnippet(`Perlu bantuan tenaga muat/bongkar (${contextual})`, 100));
          } else if (/^(?:tidak|enggak|nggak|gak|ga|tanpa|sendiri|sudah ada)/i.test(contextual)) {
            setSlot("loadingLabor", cleanSnippet(`Tidak perlu tenaga tambahan (${contextual})`, 100));
          } else {
            setSlot("loadingLabor", contextual);
          }
        } else if (askedField === "quantity") {
          if (/^\d+(?:[.,]\d+)?$/.test(contextual)) {
            setSlot("quantity", `${contextual} unit/koli`);
          } else {
            setSlot("quantity", contextual);
          }
        } else {
          setSlot(askedField, contextual);
        }
      }
    }

    if (confirmsNow && !isCorrection) {
      isConfirmed = true;
    }

    slots.specs = buildCombinedSpecs(slots);
  }

  const skippedFields = CONSULTATION_FIELD_ORDER.filter((field) => skipped.has(field) && !slots[field]);
  const allAddressed = CONSULTATION_FIELD_ORDER.every(
    (field) => Boolean(slots[field]) || skipped.has(field),
  );
  const stage: ConsultationStage = isConfirmed
    ? "confirmed"
    : allAddressed
      ? "awaiting_confirmation"
      : "collecting";

  return {
    slots,
    skippedFields,
    stage,
    isConfirmed,
    lastCorrectedFields,
    lastSkippedField,
    lastAskedField,
  };
}

export function extractConsultationSlots(
  history: ChatTurn[],
  latestMessage?: string,
): ConsultationSlots {
  return analyzeConsultation(history, latestMessage).slots;
}

export function buildConsultationSummary(
  input: ConsultationSlots | ConsultationAnalysis,
): ConsultationSummary {
  const analysis: ConsultationAnalysis =
    "slots" in input
      ? input
      : {
          slots: { ...input, specs: input.specs ?? buildCombinedSpecs(input) },
          skippedFields: [],
          stage: "collecting",
          isConfirmed: false,
          lastCorrectedFields: [],
          lastSkippedField: null,
          lastAskedField: null,
        };
  const { slots, skippedFields, stage, isConfirmed } = analysis;

  const missingFields: string[] = [];
  if (!slots.cargo) missingFields.push("jenis barang");
  if (!slots.dimensions) missingFields.push("ukuran atau volume");
  if (!slots.weight) missingFields.push("berat");
  if (!slots.quantity) missingFields.push("jumlah");
  if (!slots.schedule) missingFields.push("rencana pengiriman");
  if (!slots.origin) missingFields.push("alamat muat");
  if (!slots.destination) missingFields.push("alamat tujuan");
  if (!slots.loadingLabor) missingFields.push("tenaga bongkar muat");

  // Kelengkapan operasional kompatibel dengan dashboard admin (asal, tujuan, barang, spesifikasi, jadwal, tenaga).
  const isComplete = Boolean(
    slots.origin &&
      slots.destination &&
      slots.cargo &&
      (slots.specs || slots.dimensions || slots.weight || slots.quantity) &&
      slots.schedule &&
      slots.loadingLabor,
  );

  let text = "";
  if (isConfirmed) {
    const val = (v: string | null) => v ?? UNCONFIRMED_LABEL;
    text = [
      `Jenis barang: ${val(slots.cargo)}`,
      `Ukuran/Volume: ${val(slots.dimensions)}`,
      `Berat: ${val(slots.weight)}`,
      `Jumlah: ${val(slots.quantity)}`,
      `Rencana pengiriman: ${val(slots.schedule)}`,
      `Alamat muat: ${val(slots.origin)}`,
      `Alamat tujuan: ${val(slots.destination)}`,
      `Tenaga muat/bongkar: ${val(slots.loadingLabor)}`,
    ].join("\n");
  } else {
    // Ringkasan internal untuk penyimpanan D1 & dashboard admin (tidak ditampilkan sebagai ringkasan sementara di chat UI).
    const lines: string[] = [];
    if (slots.origin || slots.destination) {
      lines.push(`Rute: ${slots.origin ?? UNCONFIRMED_LABEL} → ${slots.destination ?? UNCONFIRMED_LABEL}`);
    }
    if (slots.cargo) lines.push(`Barang: ${slots.cargo}`);
    if (slots.dimensions) lines.push(`Ukuran/Volume: ${slots.dimensions}`);
    if (slots.weight) lines.push(`Berat: ${slots.weight}`);
    if (slots.quantity) lines.push(`Jumlah: ${slots.quantity}`);
    if (slots.specs) lines.push(`Ukuran/Jumlah/Tonase: ${slots.specs}`);
    if (slots.schedule) lines.push(`Jadwal: ${slots.schedule}`);
    if (slots.loadingLabor) lines.push(`Tenaga muat/bongkar: ${slots.loadingLabor}`);
    text = lines.join("\n");
  }

  return {
    text,
    isComplete,
    isConfirmed,
    stage,
    missingFields,
    skippedFields,
    slots,
  };
}
