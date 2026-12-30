import type { ChatInput } from "../input.ts";

export type PublicActivePrice = {
  priceCode: string;
  serviceCategory: string;
  fleetCode: string;
  fleetName: string;
  billingMode: "drop" | "harian";
  coverageArea: string | null;
  originRegion: string;
  destinationRegion: string;
  priceIdr: number;
  termsAndConditions: string;
  effectiveFrom: string;
  effectiveTo: string | null;
};

type RawPrice = {
  price_code: string; service_category: string; fleet_code: string; fleet_name: string;
  billing_mode: "drop" | "harian"; coverage_area: string | null;
  origin_region: string; destination_region: string; price_idr: number;
  terms_and_conditions: string; effective_from: string; effective_to: string | null;
};

export function validRateDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function dayFrom(base: Date, shift = 0): string {
  return new Date(base.getTime() + (7 + 24 * shift) * 3600000).toISOString().slice(0, 10);
}

const routePattern = /\b(?:dari|asal\s*:)\s*([\p{L}\d -]{2,65}?)\s+(?:ke|menuju|tujuan\s*:)\s*([\p{L}\d -]{2,65}?)(?=$|[,.!?;\n]|\s+(?:hari ini|besok|lusa|tanggal|tgl|jadwal|pakai|menggunakan|armada|untuk|pindahan|antar kota|antar pulau|muatan|kirim|sewa|drop|harian|wilayah|cakupan|tenaga)\b)/giu;
const single = (items: string[]): string | null => {
  const unique = [...new Set(items)];
  return unique.length === 1 ? unique[0] : null;
};
const place = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
const fleetWords = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function extractQuoteScope(input: ChatInput, now: Date) {
  const userText = [...input.history.filter((turn) => turn.role === "user").map((turn) => turn.content), input.message].join("\n");
  if (/\b(?:bukan|ganti|berubah|atau|alternatif|belum pasti|tidak pakai|jangan pakai|kecuali)\b/i.test(userText)) return null;
  const routes = [...userText.matchAll(routePattern)];
  const origin = single(routes.map((route) => place(route[1])));
  const destination = single(routes.map((route) => place(route[2])));
  if (!origin || !destination) return null;

  const services = [
    [/\bantar[ -]?kota\b/i, "antar_kota"], [/\bantar[ -]?pulau\b/i, "antar_pulau"],
    [/\bpindahan rumah\b/i, "pindahan_rumah"], [/\bpindahan kantor\b/i, "pindahan_kantor"],
    [/\bdistribusi\b/i, "distribusi"], [/\bproyek\b/i, "proyek"],
  ] as const;
  const service = single(services.filter(([pattern]) => pattern.test(userText)).map(([, key]) => key));
  const billing = single([
    ...(/\b(?:drop|sekali jalan)\b/i.test(userText) ? ["drop"] : []),
    ...(/\b(?:harian|per hari)\b/i.test(userText) ? ["harian"] : []),
  ]);
  if (!service || !billing) return null;

  const explicitDates = [...userText.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map(([date]) => date);
  // Relative dates from saved turns have no stable reference day.
  const relativeDates = [...input.message.matchAll(/\b(hari ini|besok|lusa)\b/gi)].map(([word]) =>
    dayFrom(now, ["hari ini", "besok", "lusa"].indexOf(word.toLowerCase())));
  const day = single([...explicitDates, ...relativeDates]);
  if (!day || !validRateDate(day) || day < dayFrom(now)) return null;

  const coverages = [...userText.matchAll(/(?:^|[;,\n])\s*cakupan(?: wilayah)?\s*:\s*([^,;.!?\n]{1,120})/gi)]
    .map((match) => place(match[1]));
  const coverage = single(coverages);
  if (coverages.length && !coverage) return null;
  return { origin, destination, service, billing, day, coverage, fleetText: " " + fleetWords(userText) + " " };
}

// The view is the only pricing source reachable by consumer chat. Exact scopes and one match are required.
export async function getPublicActiveSellingPrices(db: D1Database, input: ChatInput, now = new Date()): Promise<PublicActivePrice[]> {
  const scope = extractQuoteScope(input, now);
  if (!scope) return [];

  const { results } = await db.prepare(
    `SELECT price_code, service_category, fleet_code, fleet_name, origin_region, destination_region,
      billing_mode, coverage_area, price_idr, terms_and_conditions, effective_from, effective_to
     FROM public_active_selling_prices
     WHERE lower(trim(origin_region)) = ?1 AND lower(trim(destination_region)) = ?2
       AND service_category = ?3 AND billing_mode = ?4
       AND (coverage_area IS NULL OR lower(trim(coverage_area)) = ?5)
       AND effective_from <= ?6 AND (effective_to IS NULL OR effective_to >= ?7)`,
  ).bind(scope.origin, scope.destination, scope.service, scope.billing, scope.coverage, dayFrom(now), scope.day).all<RawPrice>();
  const matches = results.filter((row) => {
    const names = [fleetWords(row.fleet_name), fleetWords(row.fleet_code)];
    return names.some((name) => name && scope.fleetText.includes(" " + name + " "));
  });
  if (matches.length !== 1) return [];
  const row = matches[0];
  return [{
    priceCode: row.price_code, serviceCategory: row.service_category, fleetCode: row.fleet_code, fleetName: row.fleet_name,
    billingMode: row.billing_mode, coverageArea: row.coverage_area, originRegion: row.origin_region,
    destinationRegion: row.destination_region, priceIdr: row.price_idr, termsAndConditions: row.terms_and_conditions,
    effectiveFrom: row.effective_from, effectiveTo: row.effective_to,
  }];
}
