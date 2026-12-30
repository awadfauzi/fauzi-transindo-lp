import {
  createGranmaxCostEntry,
  PricingRevisionConflict,
  recordVendorBuyPrice,
  type CostUnit,
  type GranmaxCostCategory,
  type ServiceCategory,
} from "../db/admin-store.ts";
import { normalizeWhatsApp, type SaveResult } from "./master-data.ts";

export const SERVICES: Record<ServiceCategory, string> = {
  antar_kota: "Antar kota",
  antar_pulau: "Antar pulau",
  pindahan_rumah: "Pindahan rumah",
  pindahan_kantor: "Pindahan kantor",
  distribusi: "Distribusi",
  proyek: "Proyek",
};

export const COST_CATEGORIES: Record<GranmaxCostCategory, string> = {
  bbm: "BBM", tol: "Tol", parkir_penyeberangan: "Parkir / penyeberangan",
  uang_jalan_driver: "Uang jalan sopir", perawatan: "Perawatan", pajak_kir: "Pajak / KIR",
  asuransi: "Asuransi", tenaga_bongkar: "Tenaga bongkar", lainnya: "Lainnya",
};

export const COST_UNITS: Record<CostUnit, string> = {
  per_trip: "Per perjalanan", per_km: "Per kilometer", per_liter: "Per liter",
  per_day: "Per hari", per_month: "Per bulan", per_year: "Per tahun", fixed: "Tetap",
};

function formatIdrDots(value: number): string {
  const rounded = Math.round(value);
  if (!Number.isFinite(rounded)) return "0";
  const sign = rounded < 0 ? "-" : "";
  return `${sign}${String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

export const rupiah = {
  format(value: number): string {
    return `Rp\u00a0${formatIdrDots(value)}`;
  },
};

export type VendorPrice = {
  id: string; partner_id: string; partner_name: string; fleet_code: string; fleet_name: string;
  service_category: ServiceCategory; origin_area: string; destination_area: string; buy_price_idr: number;
  quoted_on: string; effective_from: string; effective_to: string | null; price_includes: string | null;
  terms_and_conditions: string | null; source_note: string | null; recorded_at: string;
  previous_price_id: string | null; has_revision: number;
};

export type GranmaxCost = {
  id: string; service_category: ServiceCategory | null; cost_category: GranmaxCostCategory;
  item_name: string; origin_region: string | null; destination_region: string | null; amount_idr: number;
  cost_unit: CostUnit; effective_from: string; effective_to: string | null; terms_and_conditions: string | null;
  notes: string | null; created_at: string; previous_cost_id: string | null; has_revision: number;
};

const PAGE_SIZE = 18;
const QUOTE_DATE = "COALESCE(price.quoted_on, price.effective_from)";
const VENDOR_SOURCE = `FROM vendor_buy_prices AS price JOIN partners AS partner ON partner.id = price.partner_id
   JOIN fleet_types AS fleet ON fleet.code = price.fleet_code`;
const VENDOR_FIELDS = `price.id, price.partner_id, partner.name AS partner_name, price.fleet_code, fleet.name AS fleet_name,
   price.service_category, price.origin_area, price.destination_area, price.buy_price_idr,
   ${QUOTE_DATE} AS quoted_on, price.effective_from, price.effective_to, price.price_includes,
   price.terms_and_conditions, price.source_note, price.recorded_at, price.previous_price_id,
   EXISTS (SELECT 1 FROM vendor_buy_prices AS revision WHERE revision.previous_price_id = price.id) AS has_revision`;
const COST_FIELDS = `price.id, price.service_category, price.cost_category, price.item_name,
   price.origin_region, price.destination_region, price.amount_idr, price.cost_unit, price.effective_from,
   price.effective_to, price.terms_and_conditions, price.notes, price.created_at, price.previous_cost_id,
   EXISTS (SELECT 1 FROM granmax_cost_entries AS revision WHERE revision.previous_cost_id = price.id) AS has_revision`;

function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function jakartaToday(): string {
  return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
}

export function readPricingFilters(params: URLSearchParams) {
  const field = (key: string) => (params.get(key) ?? "").trim().slice(0, 120);
  const date = (key: string) => isDate(field(key)) ? field(key) : "";
  const page = Number(params.get("page"));
  return {
    partner: field("partner"),
    fleet: field("fleet"),
    service: Object.hasOwn(SERVICES, field("service")) ? field("service") : "",
    origin: field("origin"),
    destination: field("destination"),
    from: date("from"),
    to: date("to"),
    asof: date("asof") || jakartaToday(),
    page: Number.isInteger(page) && page > 0 ? Math.min(page, 10000) : 1,
  };
}

export type PricingFilters = ReturnType<typeof readPricingFilters>;

function pricingConditions(filters: PricingFilters, vendor: boolean) {
  const conditions: string[] = [];
  const values: string[] = [];
  const date = vendor ? QUOTE_DATE : "price.effective_from";
  const append = (condition: string, value: string) => {
    if (value) {
      conditions.push(condition);
      values.push(value);
    }
  };
  if (vendor) {
    append("price.partner_id = ?", filters.partner);
    append("price.fleet_code = ?", filters.fleet);
  }
  append("price.service_category = ?", filters.service);
  append(`instr(lower(price.${vendor ? "origin_area" : "origin_region"}), lower(?)) > 0`, filters.origin);
  append(`instr(lower(price.${vendor ? "destination_area" : "destination_region"}), lower(?)) > 0`, filters.destination);
  append(`${date} >= ?`, filters.from);
  append(`${date} <= ?`, filters.to);
  return { conditions, values };
}

export async function listVendorPrices(db: D1Database, filters: PricingFilters) {
  const { conditions, values } = pricingConditions(filters, true);
  const { results } = await db.prepare(
    `SELECT ${VENDOR_FIELDS} ${VENDOR_SOURCE}
     ${conditions.length ? "WHERE " + conditions.join(" AND ") : ""}
     ORDER BY quoted_on DESC, price.recorded_at DESC, price.id DESC LIMIT ? OFFSET ?`,
  ).bind(...values, PAGE_SIZE + 1, (filters.page - 1) * PAGE_SIZE).all<VendorPrice>();
  return { rows: results.slice(0, PAGE_SIZE), hasNext: results.length > PAGE_SIZE && filters.page < 10000 };
}

export async function listGranmaxHistory(db: D1Database, filters: PricingFilters) {
  const { conditions, values } = pricingConditions(filters, false);
  const { results } = await db.prepare(
    `SELECT ${COST_FIELDS} FROM granmax_cost_entries AS price
     ${conditions.length ? "WHERE " + conditions.join(" AND ") : ""}
     ORDER BY price.effective_from DESC, price.created_at DESC, price.id DESC LIMIT ? OFFSET ?`,
  ).bind(...values, PAGE_SIZE + 1, (filters.page - 1) * PAGE_SIZE).all<GranmaxCost>();
  return { rows: results.slice(0, PAGE_SIZE), hasNext: results.length > PAGE_SIZE && filters.page < 10000 };
}

export function getVendorPrice(db: D1Database, id: string) {
  return db.prepare(`SELECT ${VENDOR_FIELDS} ${VENDOR_SOURCE} WHERE price.id = ?`).bind(id).first<VendorPrice>();
}

export function getGranmaxCost(db: D1Database, id: string) {
  return db.prepare(`SELECT ${COST_FIELDS} FROM granmax_cost_entries AS price WHERE price.id = ?`)
    .bind(id).first<GranmaxCost>();
}

export async function compareVendorPrices(db: D1Database, filters: PricingFilters) {
  const { conditions, values } = pricingConditions({ ...filters, partner: "" }, true);
  // A comparison group uses the exact same operator-supplied inclusions and terms (case and edge spaces ignored).
  const groupKey = `json_array(lower(trim(price.origin_area)), lower(trim(price.destination_area)),
    price.fleet_code, price.service_category, lower(trim(price.price_includes)), lower(trim(price.terms_and_conditions)))`;
  const { results } = await db.prepare(
    `WITH candidates AS (
      SELECT ${VENDOR_FIELDS}, ${groupKey} AS comparison_key,
        ROW_NUMBER() OVER (PARTITION BY price.partner_id, ${groupKey}
          ORDER BY ${QUOTE_DATE} DESC, price.recorded_at DESC, price.id DESC) AS occurrence
      ${VENDOR_SOURCE}
      WHERE ${[...conditions,
        `${QUOTE_DATE} <= ?`, "price.effective_from <= ?", "(price.effective_to IS NULL OR price.effective_to >= ?)",
        "length(trim(price.price_includes)) > 0", "length(trim(price.terms_and_conditions)) > 0",
        `NOT EXISTS (SELECT 1 FROM vendor_buy_prices AS revision WHERE revision.previous_price_id = price.id
          AND COALESCE(revision.quoted_on, revision.effective_from) <= ? AND revision.effective_from <= ?)`,
      ].join(" AND ")}
    ), comparable AS (
      SELECT comparison_key FROM candidates WHERE occurrence = 1
      GROUP BY comparison_key HAVING COUNT(*) > 1 ORDER BY comparison_key LIMIT 13
    )
    SELECT candidate.* FROM candidates AS candidate JOIN comparable USING (comparison_key)
    WHERE occurrence = 1 ORDER BY comparison_key, buy_price_idr, partner_name COLLATE NOCASE`,
  ).bind(...values, filters.asof, filters.asof, filters.asof, filters.asof, filters.asof)
    .all<VendorPrice & { comparison_key: string }>();

  const groups = new Map<string, VendorPrice[]>();
  for (const row of results) {
    const group = groups.get(row.comparison_key) ?? [];
    group.push(row);
    groups.set(row.comparison_key, group);
  }
  return { groups: [...groups.values()].slice(0, 12), truncated: groups.size > 12 };
}

const formValue = (form: URLSearchParams, name: string) => (form.get(name) ?? "").trim();
const normalizedRoute = (text: string) => text.replace(/\s+/g, " ");

function positiveMoney(value: string): number | null {
  const amount = Number(value);
  return /^\d{1,12}$/.test(value) && amount > 0 ? amount : null;
}

const staleRevision: SaveResult = { ok: false, message: "Entri ini sudah direvisi. Pilih versi terbaru dari riwayat." };

export async function saveVendorPrice(db: D1Database, form: URLSearchParams, owner: string): Promise<SaveResult> {
  const previousId = formValue(form, "previous");
  const previous = previousId ? await getVendorPrice(db, previousId) : null;
  if (previousId && (!previous || previous.has_revision)) return staleRevision;
  const partnerId = previous?.partner_id ?? formValue(form, "partner");
  const fleetCode = previous?.fleet_code ?? formValue(form, "fleet");
  const service = previous?.service_category ?? formValue(form, "service");
  const origin = previous?.origin_area ?? normalizedRoute(formValue(form, "origin"));
  const destination = previous?.destination_area ?? normalizedRoute(formValue(form, "destination"));
  const quotedOn = formValue(form, "quoted");
  const effectiveFrom = formValue(form, "effective_from") || quotedOn;
  const effectiveTo = formValue(form, "effective_to");
  const amount = positiveMoney(formValue(form, "amount"));
  const includes = formValue(form, "includes");
  const terms = formValue(form, "terms");
  const note = formValue(form, "note");

  if (!partnerId || !fleetCode || !Object.hasOwn(SERVICES, service) || !origin || !destination ||
      origin.length > 120 || destination.length > 120 || amount === null ||
      includes.length > 400 || terms.length > 1000 || note.length > 1500) {
    return { ok: false, message: "Periksa mitra, armada, rute, kategori, dan nominal harga." };
  }
  if (!isDate(quotedOn) || !isDate(effectiveFrom) || (effectiveTo && (!isDate(effectiveTo) || effectiveTo < effectiveFrom)) ||
      (previous && quotedOn < previous.quoted_on)) {
    return { ok: false, message: "Periksa tanggal penawaran dan masa berlaku. Tanggal revisi tidak boleh mendahului penawaran sebelumnya." };
  }
  if (!previous) {
    const assigned = await db.prepare(
      `SELECT 1 FROM partner_fleets AS link JOIN fleet_types AS fleet ON fleet.code = link.fleet_code
       WHERE link.partner_id = ? AND link.fleet_code = ? AND fleet.cost_source = 'partner'`,
    ).bind(partnerId, fleetCode).first();
    if (!assigned) return { ok: false, message: "Tautkan armada berbasis harga mitra ke penyedia di Master Mitra." };
  }

  try {
    await recordVendorBuyPrice(db, {
      partnerId, fleetCode, serviceCategory: service as ServiceCategory, originArea: origin, destinationArea: destination,
      buyPriceIdr: amount, quotedOn, effectiveFrom, effectiveTo: effectiveTo || null, priceIncludes: includes || null,
      terms: terms || null, sourceNote: note || null, previousPriceId: previous?.id, recordedBy: owner,
    });
  } catch (error) {
    if (error instanceof PricingRevisionConflict) return staleRevision;
    throw error;
  }
  return { ok: true };
}

export async function saveGranmaxCost(db: D1Database, form: URLSearchParams, owner: string): Promise<SaveResult> {
  const previousId = formValue(form, "previous");
  const previous = previousId ? await getGranmaxCost(db, previousId) : null;
  if (previousId && (!previous || previous.has_revision)) return staleRevision;
  const service = previous?.service_category ?? formValue(form, "service");
  const category = previous?.cost_category ?? formValue(form, "category");
  const unit = previous?.cost_unit ?? formValue(form, "unit");
  const item = previous?.item_name ?? formValue(form, "item");
  const origin = previous?.origin_region ?? normalizedRoute(formValue(form, "origin"));
  const destination = previous?.destination_region ?? normalizedRoute(formValue(form, "destination"));
  const date = formValue(form, "date");
  const amount = positiveMoney(formValue(form, "amount"));
  const terms = formValue(form, "terms");
  const note = formValue(form, "note");
  if (!Object.hasOwn(SERVICES, service) || !Object.hasOwn(COST_CATEGORIES, category) || !Object.hasOwn(COST_UNITS, unit) ||
      !item || !origin || !destination || origin.length > 120 || destination.length > 120 || item.length > 120 ||
      amount === null || terms.length > 1000 || note.length > 1500) {
    return { ok: false, message: "Periksa kategori layanan, komponen, satuan, rute, dan nominal cost Granmax." };
  }
  if (!isDate(date) || (previous && date < previous.effective_from)) {
    return { ok: false, message: "Tanggal cost harus valid dan tidak boleh mendahului catatan sebelumnya." };
  }

  try {
    await createGranmaxCostEntry(db, {
      serviceCategory: service as ServiceCategory, costCategory: category as GranmaxCostCategory, itemName: item,
      costUnit: unit as CostUnit, originRegion: origin, destinationRegion: destination, amountIdr: amount,
      effectiveFrom: date, terms: terms || null, notes: note || null, previousCostId: previous?.id, createdBy: owner,
    });
  } catch (error) {
    if (error instanceof PricingRevisionConflict) return staleRevision;
    throw error;
  }
  return { ok: true };
}

export async function partnerWhatsAppDraft(db: D1Database, id: string) {
  const partner = await db.prepare("SELECT name, phone_number FROM partners WHERE id = ?")
    .bind(id).first<{ name: string; phone_number: string | null }>();
  if (!partner) return null;
  const phone = normalizeWhatsApp(partner.phone_number ?? "");
  if (!phone) return { name: partner.name, phone: null, message: "" };

  const { results } = await db.prepare(
    `WITH ranked AS (
      SELECT ${VENDOR_FIELDS},
        ROW_NUMBER() OVER (PARTITION BY lower(trim(price.origin_area)), lower(trim(price.destination_area)),
          price.fleet_code, price.service_category ORDER BY ${QUOTE_DATE} DESC, price.recorded_at DESC, price.id DESC) AS occurrence
      ${VENDOR_SOURCE} WHERE price.partner_id = ?
        AND NOT EXISTS (SELECT 1 FROM vendor_buy_prices AS revision WHERE revision.previous_price_id = price.id)
    )
    SELECT * FROM ranked WHERE occurrence = 1 ORDER BY origin_area, destination_area, fleet_name, service_category`,
  ).bind(id).all<VendorPrice>();
  const lines = results.map((row) => {
    const details = [
      `• ${row.origin_area} → ${row.destination_area} | ${row.fleet_name} | ${SERVICES[row.service_category]}`,
      `  ${rupiah.format(row.buy_price_idr)} (penawaran ${row.quoted_on})`,
      `  Berlaku mulai ${row.effective_from}${row.effective_to ? " s.d. " + row.effective_to : ""}`,
    ];
    if (row.price_includes) details.push("  Termasuk: " + row.price_includes);
    if (row.terms_and_conditions) details.push("  S&K: " + row.terms_and_conditions);
    return details.join("\n");
  });

  const greeting = `Halo ${partner.name}, kami dari Fauzi Transindo.`;
  const message = lines.length
    ? [greeting, "Berikut harga terakhir yang kami catat:", lines.join("\n\n"),
      "Apakah harga dan ketentuan tersebut masih berlaku? Mohon informasikan jika ada perubahan. Terima kasih."].join("\n\n")
    : greeting + " Boleh minta daftar harga dan ketentuan layanan yang berlaku saat ini? Terima kasih.";
  return { name: partner.name, phone, message };
}
