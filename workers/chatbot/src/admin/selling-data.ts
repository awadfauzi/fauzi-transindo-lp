import {
  createSellingPrice, getSellingPriceHistory, setSellingPriceActiveStatus, updateSellingPrice,
  type BillingMode, type SellingTerms, type ServiceCategory,
} from "../db/admin-store.ts";
import { validRateDate } from "../db/public-prices.ts";
import type { SaveResult } from "./master-data.ts";
import { jakartaToday, SERVICES } from "./pricing-data.ts";

export const SELLING_PATH = "/admin/harga-jual";
export const BILLING_LABELS: Record<BillingMode, string> = { drop: "Drop", harian: "Harian" };

export type SellingPrice = {
  id: string; price_code: string; service_category: ServiceCategory; fleet_code: string; fleet_name: string;
  origin_region: string; destination_region: string; billing_mode: BillingMode; coverage_area: string | null;
  price_idr: number; effective_from: string; effective_to: string | null; version: number; is_active: 0 | 1;
  approved_at: string | null; approved_by: string | null; terms_and_conditions: string;
  terms_included: string | null; terms_excluded: string | null; terms_conditions: string | null;
};

const SOURCE = "FROM selling_prices AS price JOIN fleet_types AS fleet ON fleet.code = price.fleet_code";
const COLUMNS = `price.id, price.price_code, price.service_category, price.fleet_code, fleet.name AS fleet_name,
  price.origin_region, price.destination_region, price.billing_mode, price.coverage_area, price.price_idr,
  price.effective_from, price.effective_to, price.version, price.is_active, price.approved_at, price.approved_by,
  price.terms_and_conditions, price.terms_included, price.terms_excluded, price.terms_conditions`;

export function getSelling(db: D1Database, id: string) {
  return db.prepare(`SELECT ${COLUMNS} ${SOURCE} WHERE price.id = ?`).bind(id).first<SellingPrice>();
}

export function sellingStatus(price: SellingPrice, today = jakartaToday()): string {
  if (price.effective_to && price.effective_to < today) return "Kedaluwarsa";
  if (price.is_active) {
    if (!validSellingTerms({
      included: price.terms_included ?? "", excluded: price.terms_excluded ?? "", conditions: price.terms_conditions ?? "",
    })) return "Perlu validasi";
    return price.effective_from > today ? "Aktif · terjadwal" : "Aktif";
  }
  return price.approved_at ? "Nonaktif" : "Draft";
}

export async function listSelling(db: D1Database, page: number) {
  const { results } = await db.prepare(
    `SELECT ${COLUMNS} ${SOURCE} ORDER BY price.updated_at DESC, price.id DESC LIMIT 21 OFFSET ?`,
  ).bind((page - 1) * 20).all<SellingPrice>();
  return { rows: results.slice(0, 20), hasNext: results.length > 20 && page < 10000 };
}

export function readSellingScope(params: URLSearchParams) {
  const read = (name: string) => (params.get(name) ?? "").trim().replace(/\s+/g, " ");
  const service = read("service");
  return {
    origin: read("origin").slice(0, 120), destination: read("destination").slice(0, 120),
    service: Object.hasOwn(SERVICES, service) ? service : "", fleet: read("fleet").slice(0, 64),
  };
}

export type SellingScope = ReturnType<typeof readSellingScope>;

export async function getSellingReferences(db: D1Database, scope: SellingScope) {
  if (!scope.origin || !scope.destination || !scope.service || !scope.fleet) return null;
  if (scope.fleet === "granmax_box") {
    const { results } = await db.prepare(
      `SELECT item_name AS label, amount_idr AS amount, effective_from AS date, cost_unit AS unit,
        terms_and_conditions AS terms, NULL AS includes
       FROM granmax_cost_entries WHERE lower(trim(origin_region)) = lower(?1)
        AND lower(trim(destination_region)) = lower(?2) AND service_category = ?3
       ORDER BY effective_from DESC, created_at DESC, id DESC LIMIT 12`,
    ).bind(scope.origin, scope.destination, scope.service).all<ReferenceRow>();
    return { kind: "cost" as const, rows: results };
  }
  const { results } = await db.prepare(
    `SELECT partner.name AS label, price.buy_price_idr AS amount,
      COALESCE(price.quoted_on, price.effective_from) AS date, NULL AS unit,
      price.terms_and_conditions AS terms, price.price_includes AS includes
     FROM vendor_buy_prices AS price JOIN partners AS partner ON partner.id = price.partner_id
     WHERE lower(trim(price.origin_area)) = lower(?1) AND lower(trim(price.destination_area)) = lower(?2)
       AND price.service_category = ?3 AND price.fleet_code = ?4
     ORDER BY date DESC, price.recorded_at DESC, price.id DESC LIMIT 12`,
  ).bind(scope.origin, scope.destination, scope.service, scope.fleet).all<ReferenceRow>();
  return { kind: "vendor" as const, rows: results };
}

type ReferenceRow = {
  label: string; amount: number; date: string; unit: string | null; terms: string | null; includes: string | null;
};

export type SellingHistory = Awaited<ReturnType<typeof getSellingPriceHistory>>;

function validSellingTerms(terms: SellingTerms): boolean {
  return Object.values(terms).every((value) => {
    const text = value.trim().toLowerCase();
    return text.length >= 5 && text.length <= 800 && /\p{L}/u.test(text) &&
      !/^(?:draft|menyusul|belum (?:diisi|tersedia)|tbd|n\/a|s&k|syarat dan ketentuan)[.! ]*$/.test(text);
  });
}

const stale: SaveResult = { ok: false, message: "Versi tarif sudah berubah. Muat ulang sebelum mencoba lagi." };

export async function submitSelling(db: D1Database, form: URLSearchParams, actor: string): Promise<SaveResult & { id?: string }> {
  const field = (key: string) => (form.get(key) ?? "").trim();
  const action = field("action");
  const id = field("id");
  const price = id ? await getSelling(db, id) : null;
  const version = Number(field("version"));
  const reason = field("reason");

  if (id && (!price || !Number.isInteger(version) || version !== price.version)) return stale;
  if (!reason || reason.length > 400) return { ok: false, message: "Isi alasan perubahan hingga 400 karakter." };

  try {
    if (action === "approve" || action === "deactivate") {
      if (!price) return stale;
      const isActive = action === "approve";
      if (isActive === Boolean(price.is_active)) return stale;
      if (isActive && (field("confirm") !== "yes" || (price.effective_to && price.effective_to < jakartaToday()) ||
          !validSellingTerms({ included: price.terms_included ?? "", excluded: price.terms_excluded ?? "",
            conditions: price.terms_conditions ?? "" }))) {
        return { ok: false, message: "Isi S&K lengkap, pastikan periode belum berakhir, lalu centang persetujuan manual." };
      }
      const saved = await setSellingPriceActiveStatus(db, {
        sellingPriceId: price.id, expectedVersion: version, actor, changeReason: reason, isActive,
      });
      return saved ? { ok: true, id: price.id } : stale;
    }

    if (action !== "save") return { ok: false, message: "Aksi harga jual tidak valid." };
    const amount = field("amount");
    const from = field("from");
    const to = field("to");
    const terms = {
      included: field("included"), excluded: field("excluded"), conditions: field("conditions"),
    };
    if (!/^\d{1,12}$/.test(amount) || Number(amount) < 1 || !validRateDate(from) ||
        (to && (!validRateDate(to) || to < from)) || Object.values(terms).some((item) => item.length > 800)) {
      return { ok: false, message: "Periksa nominal, tanggal berlaku, dan panjang setiap bagian S&K." };
    }

    const details = {
      priceIdr: Number(amount), termsAndConditions: "", terms, effectiveFrom: from,
      effectiveTo: to || null, changeReason: reason,
    };
    if (price) {
      const result = await updateSellingPrice(db, {
        ...details, sellingPriceId: price.id, expectedVersion: version, updatedBy: actor,
      });
      return result ? { ok: true, id: price.id } : stale;
    }

    const origin = field("origin").replace(/\s+/g, " ");
    const destination = field("destination").replace(/\s+/g, " ");
    const scope = readSellingScope(form);
    const billing = field("billing");
    const coverage = field("coverage").replace(/\s+/g, " ");
    if (!origin || !destination || origin.length > 120 || destination.length > 120 || coverage.length > 120 ||
        !scope.service || !Object.hasOwn(BILLING_LABELS, billing) || scope.fleet !== field("fleet")) {
      return { ok: false, message: "Lengkapi rute, armada, kategori layanan, dan jenis tarif." };
    }
    const fleet = await db.prepare("SELECT 1 FROM fleet_types WHERE code = ? AND is_active = 1").bind(scope.fleet).first();
    if (!fleet) return { ok: false, message: "Pilih armada aktif dari Master Armada." };
    const created = await createSellingPrice(db, {
      ...details, priceCode: "HJ-" + crypto.randomUUID().toUpperCase(),
      serviceCategory: scope.service as ServiceCategory, fleetCode: scope.fleet, billingMode: billing as BillingMode,
      originRegion: origin, destinationRegion: destination, coverageArea: coverage || null, createdBy: actor,
    });
    return { ok: true, id: created.id };
  } catch (error) {
    if (error instanceof Error && error.message.includes("selling_scope_forbidden")) {
      return { ok: false, message: "Armada tidak memenuhi S&K layanan harian. Periksa wilayah dan kategori tarif." };
    }
    if (error instanceof Error && error.message.includes("selling_price_overlap")) {
      return { ok: false, message: "Periode bertumpang tindih dengan tarif aktif pada rute, armada, dan kategori yang sama." };
    }
    if (error instanceof Error && error.message.includes("selling_price_invalid_terms")) {
      return { ok: false, message: "Aktivasi ditolak. Periksa S&K, armada aktif, dan tanggal berlaku." };
    }
    if (error instanceof Error && error.message.includes("selling_price_history.selling_price_id")) return stale;
    throw error;
  }
}
