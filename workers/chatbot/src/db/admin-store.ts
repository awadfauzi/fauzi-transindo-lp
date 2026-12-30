// Repository INTERNAL khusus dashboard admin (Tahap 7) dan pengujian Tahap 5.
// DILARANG mengimpor file ini dari endpoint publik (src/index.ts) atau adaptor OpenAI (src/replies.ts).
// Tidak ada modul analisis margin maupun modul order.

import type { FleetCode, FollowupStatus } from "./sessions.ts";

export type ServiceCategory =
  | "antar_kota"
  | "antar_pulau"
  | "pindahan_rumah"
  | "pindahan_kantor"
  | "distribusi"
  | "proyek";

export type GranmaxCostCategory =
  | "bbm"
  | "tol"
  | "parkir_penyeberangan"
  | "uang_jalan_driver"
  | "perawatan"
  | "pajak_kir"
  | "asuransi"
  | "tenaga_bongkar"
  | "lainnya";

export type CostUnit =
  | "per_trip"
  | "per_km"
  | "per_liter"
  | "per_day"
  | "per_month"
  | "per_year"
  | "fixed";

export type PartnerType =
  | "vendor_armada"
  | "driver_mitra"
  | "agen_penyeberangan"
  | "tenaga_bongkar"
  | "lainnya";

export type KnowledgeCategory =
  | "layanan"
  | "armada"
  | "area_layanan"
  | "faq"
  | "sop_publik"
  | "syarat_ketentuan"
  | "catatan_internal";

export class PricingRevisionConflict extends Error {}
export class KnowledgeRevisionConflict extends Error {}

export async function createGranmaxCostEntry(
  db: D1Database,
  input: {
    costCategory: GranmaxCostCategory;
    itemName: string;
    originRegion?: string | null;
    destinationRegion?: string | null;
    amountIdr: number;
    costUnit: CostUnit;
    effectiveFrom: string;
    effectiveTo?: string | null;
    notes?: string | null;
    serviceCategory?: ServiceCategory | null;
    terms?: string | null;
    previousCostId?: string | null;
    createdBy: string;
    nowIso?: string;
  },
): Promise<{ id: string }> {
  const id = crypto.randomUUID();
  const nowIso = input.nowIso ?? new Date().toISOString();
  const result = await db
    .prepare(
      `INSERT INTO granmax_cost_entries (
        id, fleet_code, cost_category, item_name, origin_region, destination_region,
        amount_idr, cost_unit, effective_from, effective_to, is_active, notes,
        created_by, created_at, updated_at, service_category, terms_and_conditions, previous_cost_id
      ) VALUES (?1, 'granmax_box', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10, ?11, ?12, ?12, ?13, ?14, ?15)
      ON CONFLICT(previous_cost_id) DO NOTHING`,
    )
    .bind(
      id,
      input.costCategory,
      input.itemName,
      input.originRegion ?? null,
      input.destinationRegion ?? null,
      input.amountIdr,
      input.costUnit,
      input.effectiveFrom,
      input.effectiveTo ?? null,
      input.notes ?? null,
      input.createdBy,
      nowIso,
      input.serviceCategory ?? null,
      input.terms ?? null,
      input.previousCostId ?? null,
    )
    .run();

  if (result.meta.changes !== 1) throw new PricingRevisionConflict();
  return { id };
}

export async function listGranmaxCostEntries(db: D1Database): Promise<Record<string, unknown>[]> {
  const { results } = await db
    .prepare(
      `SELECT
        id, fleet_code, cost_category, item_name, origin_region, destination_region,
        amount_idr, cost_unit, effective_from, effective_to, is_active, notes,
        created_by, created_at, updated_at
       FROM granmax_cost_entries
       ORDER BY effective_from DESC, created_at DESC`,
    )
    .all<Record<string, unknown>>();
  return results ?? [];
}

export type PartnerStatus = "active" | "inactive" | "blacklisted";

export function insertPartnerFleets(db: D1Database, partnerId: string, fleets: string[]): D1PreparedStatement {
  return db.prepare(
    "INSERT INTO partner_fleets (partner_id, fleet_code) SELECT ?1, value FROM json_each(?2)",
  ).bind(partnerId, JSON.stringify([...new Set(fleets)]));
}

export async function createPartner(
  db: D1Database,
  input: {
    partnerCode: string;
    name: string;
    partnerType: PartnerType;
    contactName?: string | null;
    phoneNumber?: string | null;
    city?: string | null;
    coverageAreas?: string[];
    availableFleets?: string[];
    status?: PartnerStatus;
    internalNotes?: string | null;
    createdBy: string;
    nowIso?: string;
  },
): Promise<{ id: string }> {
  const id = crypto.randomUUID();
  const nowIso = input.nowIso ?? new Date().toISOString();
  const partner = db.prepare(
      `INSERT INTO partners (
        id, partner_code, name, partner_type, contact_name, phone_number, city,
        coverage_areas, available_fleets, status, internal_notes,
        created_by, created_at, updated_at
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13)`,
    )
    .bind(
      id,
      input.partnerCode,
      input.name,
      input.partnerType,
      input.contactName ?? null,
      input.phoneNumber ?? null,
      input.city ?? null,
      input.coverageAreas ? JSON.stringify(input.coverageAreas) : null,
      input.availableFleets ? JSON.stringify(input.availableFleets) : null,
      input.status ?? "active",
      input.internalNotes ?? null,
      input.createdBy,
      nowIso,
    );

  await db.batch([partner, insertPartnerFleets(db, id, input.availableFleets ?? [])]);

  return { id };
}

// Mencatat riwayat harga beli vendor tanpa menyentuh tabel selling_prices.
export async function recordVendorBuyPrice(
  db: D1Database,
  input: {
    partnerId: string;
    serviceCategory: ServiceCategory;
    fleetCode: string;
    originArea: string;
    destinationArea: string;
    buyPriceIdr: number;
    priceIncludes?: string | null;
    effectiveFrom: string;
    effectiveTo?: string | null;
    sourceNote?: string | null;
    quotedOn?: string | null;
    terms?: string | null;
    previousPriceId?: string | null;
    recordedBy: string;
    nowIso?: string;
  },
): Promise<{ id: string }> {
  const id = crypto.randomUUID();
  const nowIso = input.nowIso ?? new Date().toISOString();
  const result = await db
    .prepare(
      `INSERT INTO vendor_buy_prices (
        id, partner_id, service_category, fleet_code, origin_area, destination_area,
        buy_price_idr, price_includes, effective_from, effective_to, is_active,
        source_note, recorded_by, recorded_at, quoted_on, terms_and_conditions, previous_price_id
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, ?11, ?12, ?13, ?14, ?15, ?16)
      ON CONFLICT(previous_price_id) DO NOTHING`,
    )
    .bind(
      id,
      input.partnerId,
      input.serviceCategory,
      input.fleetCode,
      input.originArea,
      input.destinationArea,
      input.buyPriceIdr,
      input.priceIncludes ?? null,
      input.effectiveFrom,
      input.effectiveTo ?? null,
      input.sourceNote ?? null,
      input.recordedBy,
      nowIso,
      input.quotedOn ?? null,
      input.terms ?? null,
      input.previousPriceId ?? null,
    )
    .run();

  if (result.meta.changes !== 1) throw new PricingRevisionConflict();
  return { id };
}

export type SellingTerms = { included: string; excluded: string; conditions: string };
export type BillingMode = "drop" | "harian";

export function formatSellingTerms(terms: SellingTerms): string {
  return `Termasuk: ${terms.included}\nTidak termasuk: ${terms.excluded}\nKetentuan: ${terms.conditions}`;
}

// Membuat tarif harga jual manual baru. Status awal SELALU nonaktif (is_active = 0).
export async function createSellingPrice(
  db: D1Database,
  input: {
    priceCode: string;
    serviceCategory: ServiceCategory;
    fleetCode: string;
    originRegion: string;
    destinationRegion: string;
    priceIdr: number;
    termsAndConditions: string;
    terms?: SellingTerms;
    billingMode?: BillingMode;
    coverageArea?: string | null;
    effectiveFrom: string;
    effectiveTo?: string | null;
    changeReason: string;
    createdBy: string;
    nowIso?: string;
  },
): Promise<{ id: string; version: number; isActive: 0 }> {
  const id = crypto.randomUUID();
  const nowIso = input.nowIso ?? new Date().toISOString();

  const termsText = input.terms ? formatSellingTerms(input.terms) : input.termsAndConditions;

  await db.batch([
    db
      .prepare(
        `INSERT INTO selling_prices (
          id, price_code, service_category, fleet_code, origin_region, destination_region,
          price_idr, terms_and_conditions, effective_from, effective_to,
          is_active, version, created_by, updated_by, approved_by, approved_at,
          created_at, updated_at, billing_mode, coverage_area, terms_included, terms_excluded, terms_conditions
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, 1, ?11, ?11, NULL, NULL, ?12, ?12, ?13, ?14, ?15, ?16, ?17)`,
      )
      .bind(
        id,
        input.priceCode,
        input.serviceCategory,
        input.fleetCode,
        input.originRegion,
        input.destinationRegion,
        input.priceIdr,
        termsText,
        input.effectiveFrom,
        input.effectiveTo ?? null,
        input.createdBy,
        nowIso,
        input.billingMode ?? "drop",
        input.coverageArea ?? null,
        input.terms?.included ?? null,
        input.terms?.excluded ?? null,
        input.terms?.conditions ?? null,
      ),
    db
      .prepare(
        `INSERT INTO selling_price_history (
          id, selling_price_id, version, action,
          previous_price_idr, new_price_idr,
          previous_terms, new_terms,
          previous_is_active, new_is_active,
          previous_effective_from, new_effective_from,
          previous_effective_to, new_effective_to,
          change_reason, changed_by, changed_at
        ) VALUES (?1, ?2, 1, 'created', NULL, ?3, NULL, ?4, NULL, 0, NULL, ?5, NULL, ?6, ?7, ?8, ?9)`,
      )
      .bind(
        crypto.randomUUID(),
        id,
        input.priceIdr,
        termsText,
        input.effectiveFrom,
        input.effectiveTo ?? null,
        input.changeReason,
        input.createdBy,
        nowIso,
      ),
  ]);

  return { id, version: 1, isActive: 0 };
}

type RawSellingPriceRow = {
  id: string;
  price_idr: number;
  terms_and_conditions: string;
  effective_from: string;
  effective_to: string | null;
  is_active: 0 | 1;
  version: number;
};

export async function updateSellingPrice(
  db: D1Database,
  input: {
    sellingPriceId: string;
    priceIdr: number;
    termsAndConditions: string;
    terms?: SellingTerms;
    effectiveFrom: string;
    effectiveTo?: string | null;
    changeReason: string;
    expectedVersion?: number;
    updatedBy: string;
    nowIso?: string;
  },
): Promise<{ version: number } | null> {
  const current = await db
    .prepare(
      `SELECT id, price_idr, terms_and_conditions, effective_from, effective_to, is_active, version
       FROM selling_prices
       WHERE id = ?1`,
    )
    .bind(input.sellingPriceId)
    .first<RawSellingPriceRow>();

  if (!current || (input.expectedVersion !== undefined && input.expectedVersion !== current.version)) return null;

  const nextVersion = current.version + 1;
  const nowIso = input.nowIso ?? new Date().toISOString();
  const nextEffectiveTo = input.effectiveTo ?? null;
  const termsText = input.terms ? formatSellingTerms(input.terms) : input.termsAndConditions;

  await db.batch([
    db
      .prepare(
        `UPDATE selling_prices
         SET price_idr = ?2,
             terms_and_conditions = ?3,
             terms_included = ?9, terms_excluded = ?10, terms_conditions = ?11,
             is_active = 0, approved_by = NULL, approved_at = NULL,
             effective_from = ?4,
             effective_to = ?5,
             version = ?6,
             updated_by = ?7,
             updated_at = ?8
         WHERE id = ?1`,
      )
      .bind(
        input.sellingPriceId,
        input.priceIdr,
        termsText,
        input.effectiveFrom,
        nextEffectiveTo,
        nextVersion,
        input.updatedBy,
        nowIso,
        input.terms?.included ?? null,
        input.terms?.excluded ?? null,
        input.terms?.conditions ?? null,
      ),
    db
      .prepare(
        `INSERT INTO selling_price_history (
          id, selling_price_id, version, action,
          previous_price_idr, new_price_idr,
          previous_terms, new_terms,
          previous_is_active, new_is_active,
          previous_effective_from, new_effective_from,
          previous_effective_to, new_effective_to,
          change_reason, changed_by, changed_at
        ) VALUES (?1, ?2, ?3, 'updated', ?4, ?5, ?6, ?7, ?8, 0, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
      )
      .bind(
        crypto.randomUUID(),
        input.sellingPriceId,
        nextVersion,
        current.price_idr,
        input.priceIdr,
        current.terms_and_conditions,
        termsText,
        current.is_active,
        current.effective_from,
        input.effectiveFrom,
        current.effective_to,
        nextEffectiveTo,
        input.changeReason,
        input.updatedBy,
        nowIso,
      ),
  ]);

  return { version: nextVersion };
}

export async function setSellingPriceActiveStatus(
  db: D1Database,
  input: {
    sellingPriceId: string;
    isActive: boolean;
    actor: string;
    changeReason: string;
    expectedVersion?: number;
    nowIso?: string;
  },
): Promise<{ version: number; isActive: 0 | 1 } | null> {
  const current = await db
    .prepare(
      `SELECT id, price_idr, terms_and_conditions, effective_from, effective_to, is_active, version
       FROM selling_prices
       WHERE id = ?1`,
    )
    .bind(input.sellingPriceId)
    .first<RawSellingPriceRow>();

  if (!current || (input.expectedVersion !== undefined && input.expectedVersion !== current.version)) return null;

  const nextActive: 0 | 1 = input.isActive ? 1 : 0;
  const nextVersion = current.version + 1;
  const nowIso = input.nowIso ?? new Date().toISOString();
  const action = input.isActive ? "activated" : "deactivated";

  await db.batch([
    db
      .prepare(
        `UPDATE selling_prices
         SET is_active = ?2,
             version = ?3,
             updated_by = ?4,
             approved_by = CASE WHEN ?2 = 1 THEN ?4 ELSE approved_by END,
             approved_at = CASE WHEN ?2 = 1 THEN ?5 ELSE approved_at END,
             updated_at = ?5
         WHERE id = ?1`,
      )
      .bind(input.sellingPriceId, nextActive, nextVersion, input.actor, nowIso),
    db
      .prepare(
        `INSERT INTO selling_price_history (
          id, selling_price_id, version, action,
          previous_price_idr, new_price_idr,
          previous_terms, new_terms,
          previous_is_active, new_is_active,
          previous_effective_from, new_effective_from,
          previous_effective_to, new_effective_to,
          change_reason, changed_by, changed_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6, ?6, ?7, ?8, ?9, ?9, ?10, ?10, ?11, ?12, ?13)`,
      )
      .bind(
        crypto.randomUUID(),
        input.sellingPriceId,
        nextVersion,
        action,
        current.price_idr,
        current.terms_and_conditions,
        current.is_active,
        nextActive,
        current.effective_from,
        current.effective_to,
        input.changeReason,
        input.actor,
        nowIso,
      ),
  ]);

  return { version: nextVersion, isActive: nextActive };
}

export async function getSellingPriceHistory(
  db: D1Database,
  sellingPriceId: string,
): Promise<Record<string, unknown>[]> {
  const { results } = await db
    .prepare(
      `SELECT
        version, action, previous_price_idr, new_price_idr,
        previous_terms, new_terms, previous_is_active, new_is_active,
        previous_effective_from, new_effective_from,
        previous_effective_to, new_effective_to,
        change_reason, changed_by, changed_at
       FROM selling_price_history
       WHERE selling_price_id = ?1
       ORDER BY version ASC`,
    )
    .bind(sellingPriceId)
    .all<Record<string, unknown>>();

  return results ?? [];
}

export async function upsertKnowledgeBaseEntry(
  db: D1Database,
  input: {
    slug: string;
    category: KnowledgeCategory;
    title: string;
    content: string;
    visibility?: "public" | "internal";
    sortOrder?: number;
    fleetCode?: string | null;
    expectedVersion?: number;
    updatedBy: string;
    nowIso?: string;
  },
): Promise<{ id: string }> {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const visibility = input.visibility ?? "internal";
  const sortOrder = input.sortOrder;

  const existing = await db
    .prepare(`SELECT id, version FROM knowledge_base_entries WHERE slug = ?1`)
    .bind(input.slug)
    .first<{ id: string; version: number }>();

  if (existing) {
    const updated = await db
      .prepare(
        `UPDATE knowledge_base_entries
         SET category = ?2,
             title = ?3,
             content = ?4,
             visibility = ?5,
             status = 'draft',
             sort_order = coalesce(?6, sort_order),
             version = ?7,
             updated_by = ?8,
             approved_by = NULL,
             approved_at = NULL,
             updated_at = ?9,
             fleet_code = ?10
         WHERE id = ?1 AND version = ?11`,
      )
      .bind(
        existing.id,
        input.category,
        input.title,
        input.content,
        visibility,
        sortOrder ?? null,
        existing.version + 1,
        input.updatedBy,
        nowIso,
        input.fleetCode ?? null,
        input.expectedVersion ?? existing.version,
      )
      .run();
    if (!updated.meta.changes) throw new KnowledgeRevisionConflict();
    return { id: existing.id };
  }

  if (input.expectedVersion) throw new KnowledgeRevisionConflict();
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO knowledge_base_entries (
        id, slug, category, title, content, visibility, status, sort_order, version,
        updated_by, approved_by, approved_at, created_at, updated_at, fleet_code
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'draft', ?7, 1, ?8, NULL, NULL, ?9, ?9, ?10)`,
    )
    .bind(
      id,
      input.slug,
      input.category,
      input.title,
      input.content,
      visibility,
      sortOrder ?? 0,
      input.updatedBy,
      nowIso,
      input.fleetCode ?? null,
    )
    .run();

  return { id };
}

export async function approveKnowledgeBaseEntry(
  db: D1Database,
  input: {
    slug: string;
    approvedBy: string;
    expectedVersion?: number;
    nowIso?: string;
  },
): Promise<boolean> {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const result = await db
    .prepare(
      `UPDATE knowledge_base_entries
       SET status = 'approved',
           approved_by = ?2,
           approved_at = ?3,
           updated_by = ?2,
           updated_at = ?3
       WHERE slug = ?1 AND status = 'draft' AND visibility = 'public'
         AND category != 'catatan_internal' AND (?4 IS NULL OR version = ?4)
         AND (category != 'armada' OR EXISTS (
           SELECT 1 FROM fleet_types WHERE code = fleet_code AND is_active = 1 AND spec_status = 'verified'
         ))`,
    )
    .bind(input.slug, input.approvedBy, nowIso, input.expectedVersion ?? null)
    .run();

  return Number(result.meta?.changes ?? 0) > 0;
}

export async function updateSessionFollowupSummary(
  db: D1Database,
  input: {
    sessionId: string;
    followupStatus: FollowupStatus;
    consultationSummary?: string | null;
    originCity?: string | null;
    destinationCity?: string | null;
    cargoSummary?: string | null;
    recommendedFleet?: FleetCode | null;
    nowIso?: string;
  },
): Promise<boolean> {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const result = await db
    .prepare(
      `UPDATE chat_sessions
       SET followup_status = ?2,
           consultation_summary = ?3,
           origin_city = ?4,
           destination_city = ?5,
           cargo_summary = ?6,
           recommended_fleet = ?7,
           updated_at = ?8
       WHERE id = ?1`,
    )
    .bind(
      input.sessionId,
      input.followupStatus,
      input.consultationSummary ?? null,
      input.originCity ?? null,
      input.destinationCity ?? null,
      input.cargoSummary ?? null,
      input.recommendedFleet ?? null,
      nowIso,
    )
    .run();

  return Number(result.meta?.changes ?? 0) > 0;
}

export async function addSessionAdminNote(
  db: D1Database,
  input: {
    sessionId: string;
    note: string;
    createdBy: string;
    nowIso?: string;
  },
): Promise<{ id: string }> {
  const id = crypto.randomUUID();
  const nowIso = input.nowIso ?? new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO chat_session_admin_notes (id, session_id, note, created_by, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5)`,
    )
    .bind(id, input.sessionId, input.note, input.createdBy, nowIso)
    .run();
  return { id };
}
