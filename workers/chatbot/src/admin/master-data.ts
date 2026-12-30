import { createPartner, insertPartnerFleets, type PartnerStatus } from "../db/admin-store.ts";

export const PARTNER_STATUS_LABELS: Record<PartnerStatus, string> = {
  active: "Aktif",
  inactive: "Nonaktif",
  blacklisted: "Diblokir",
};

export const CARGO_BODY_LABELS = { box: "Box", open_bed: "Bak terbuka" } as const;

export type Fleet = {
  code: string;
  name: string;
  cargo_body: keyof typeof CARGO_BODY_LABELS;
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  capacity_kg: number | null;
  spec_status: "unverified" | "verified";
  is_active: 0 | 1;
  cost_source: "internal_granmax" | "partner";
};

export type Partner = {
  id: string;
  name: string;
  phone_number: string | null;
  coverage_areas: string | null;
  status: PartnerStatus;
  internal_notes: string | null;
  fleetCodes: string[];
};

export type SaveResult = { ok: true } | { ok: false; message: string };

export async function listFleets(db: D1Database): Promise<Fleet[]> {
  const { results } = await db.prepare(
    `SELECT code, name, cargo_body, length_cm, width_cm, height_cm, capacity_kg, spec_status, is_active, cost_source
     FROM fleet_types ORDER BY is_active DESC, name COLLATE NOCASE`,
  ).all<Fleet>();
  return results;
}

export async function listPartners(db: D1Database): Promise<Partner[]> {
  const { results } = await db.prepare(
    `SELECT partner.id, partner.name, partner.phone_number, partner.coverage_areas,
       partner.status, partner.internal_notes,
       (SELECT json_group_array(fleet_code) FROM partner_fleets WHERE partner_id = partner.id) AS fleet_codes
     FROM partners AS partner ORDER BY partner.status <> 'active', partner.name COLLATE NOCASE`,
  ).all<Omit<Partner, "fleetCodes"> & { fleet_codes: string }>();
  return results.map(({ fleet_codes, ...partner }) => ({
    ...partner,
    fleetCodes: JSON.parse(fleet_codes) as string[],
  }));
}

export function readCoverage(value: string | null): string {
  if (!value) return "";
  try {
    const areas: unknown = JSON.parse(value);
    if (Array.isArray(areas)) return areas.filter((item) => typeof item === "string").join(", ");
  } catch {
    // Older rows may store coverage as plain text.
  }
  return value;
}

export function normalizeWhatsApp(value: string): string | null {
  if (!/^\+?[\d ().-]+$/.test(value) || value.length > 40) return null;
  const digits = value.replace(/\D/g, "");
  const normalized = !value.startsWith("+") && digits.startsWith("0") ? "62" + digits.slice(1) : digits;
  return /^[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}

const fleetCodePattern = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;

function fleetCodeFromName(name: string): string {
  return name.normalize("NFKD").replace(/\p{Mark}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").slice(0, 64).replace(/^_+|_+$/g, "");
}

function optionalInteger(form: URLSearchParams, field: string, maximum: number): number | null | undefined {
  const value = form.get(field)?.trim();
  if (!value) return null;
  const number = Number(value);
  return /^\d+$/.test(value) && number >= 1 && number <= maximum ? number : undefined;
}

export async function saveFleet(db: D1Database, form: URLSearchParams): Promise<SaveResult> {
  const name = form.get("name")?.trim() ?? "";
  const existingCode = form.get("code") || null;
  const code = existingCode ?? fleetCodeFromName(name);
  const length = optionalInteger(form, "length", 5000);
  const width = optionalInteger(form, "width", 5000);
  const height = optionalInteger(form, "height", 5000);
  const capacity = optionalInteger(form, "capacity", 1000000);
  const body = form.get("cargoBody") ?? "";
  const validation = form.get("validation");
  const active = form.get("active");

  if (!name || name.length > 100 || code.length > 64 || !fleetCodePattern.test(code) ||
      !Object.hasOwn(CARGO_BODY_LABELS, body) || !["keep", "verified", "unverified"].includes(validation ?? "") || !["0", "1"].includes(active ?? "")) {
    return { ok: false, message: "Periksa nama, kode, tipe ruang muat, dan status armada." };
  }
  if ([length, width, height, capacity].includes(undefined)) {
    return { ok: false, message: "Dimensi dan kapasitas harus berupa bilangan bulat positif dalam batas formulir." };
  }
  if (validation === "verified" && [length, width, capacity].includes(null)) {
    return { ok: false, message: "Isi panjang, lebar, dan kapasitas sebelum memvalidasi spesifikasi." };
  }
  if (validation === "verified" && body === "box" && height === null) {
    return { ok: false, message: "Tinggi ruang muat wajib untuk memvalidasi armada box." };
  }

  const now = new Date().toISOString();
  const result = existingCode
    ? await db.prepare(
      `UPDATE fleet_types SET name = ?2, cargo_body = ?10,
        spec_status = CASE
          WHEN ?7 = 'verified' THEN 'verified'
          WHEN ?7 = 'unverified' OR cargo_body IS NOT ?10 OR length_cm IS NOT ?3 OR width_cm IS NOT ?4
            OR height_cm IS NOT ?5 OR capacity_kg IS NOT ?6 THEN 'unverified'
          ELSE spec_status END,
        length_cm = ?3, width_cm = ?4, height_cm = ?5, capacity_kg = ?6, is_active = ?8, updated_at = ?9
       WHERE code = ?1 AND NOT EXISTS (SELECT 1 FROM fleet_types WHERE name = ?2 AND code <> ?1)`,
    ).bind(code, name, length ?? null, width ?? null, height ?? null, capacity ?? null, validation, Number(active), now, body).run()
    : await db.prepare(
      `INSERT INTO fleet_types (code, name, length_cm, width_cm, height_cm, capacity_kg, spec_status, is_active, updated_at, cargo_body)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10) ON CONFLICT DO NOTHING`,
    ).bind(code, name, length ?? null, width ?? null, height ?? null, capacity ?? null,
      validation === "verified" ? "verified" : "unverified", Number(active), now, body).run();
  return result.meta.changes === 1
    ? { ok: true }
    : { ok: false, message: "Nama atau kode armada sudah dipakai, atau armada tidak ditemukan." };
}

export async function savePartner(db: D1Database, form: URLSearchParams, owner: string): Promise<SaveResult> {
  const id = form.get("id") || null;
  const name = form.get("name")?.trim() ?? "";
  const phoneInput = form.get("phone")?.trim() ?? "";
  const phone = phoneInput ? normalizeWhatsApp(phoneInput) : null;
  const status = form.get("status") ?? "";
  const coverageInput = form.get("coverage")?.trim() ?? "";
  const areas = [...new Set(coverageInput.split(/[,\n]/).map((area) => area.trim()).filter(Boolean))];
  const note = form.get("note")?.trim() || null;
  const fleets = [...new Set(form.getAll("fleet"))];

  if (phoneInput && !phone) return { ok: false, message: "Nomor WhatsApp tidak valid. Kosongkan jika belum tersedia." };
  if (!name || name.length > 120 || !Object.hasOwn(PARTNER_STATUS_LABELS, status) ||
      coverageInput.length > 400 || (note?.length ?? 0) > 2000 ||
      (id && !/^[a-zA-Z0-9_-]{1,80}$/.test(id))) {
    return { ok: false, message: "Periksa nama, wilayah, catatan, dan status mitra." };
  }
  const matching = await db.prepare(
    "SELECT COUNT(*) AS total FROM fleet_types WHERE code IN (SELECT value FROM json_each(?1))",
  ).bind(JSON.stringify(fleets)).first<{ total: number }>();
  if (matching?.total !== fleets.length) return { ok: false, message: "Salah satu armada tidak ditemukan." };

  if (!id) {
    await createPartner(db, {
      partnerCode: "MTR-" + crypto.randomUUID(),
      name,
      partnerType: "vendor_armada",
      phoneNumber: phone,
      status: status as PartnerStatus,
      coverageAreas: areas,
      availableFleets: fleets,
      internalNotes: note,
      createdBy: owner,
    });
    return { ok: true };
  }

  const existing = await db.prepare("SELECT id FROM partners WHERE id = ?1").bind(id).first();
  if (!existing) return { ok: false, message: "Mitra tidak ditemukan." };

  await db.batch([
    db.prepare(
      `UPDATE partners SET name = ?2, phone_number = ?3, coverage_areas = ?4, status = ?5,
       internal_notes = ?6, available_fleets = ?7, updated_at = ?8 WHERE id = ?1`,
    ).bind(id, name, phone, JSON.stringify(areas), status, note, JSON.stringify(fleets), new Date().toISOString()),
    db.prepare("DELETE FROM partner_fleets WHERE partner_id = ?1").bind(id),
    insertPartnerFleets(db, id, fleets),
  ]);
  return { ok: true };
}
