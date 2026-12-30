-- Master Armada: validasi bergantung pada tipe ruang muat yang dipilih admin.
-- Wrangler menjalankan file migrasi dalam satu transaksi. FK tetap diaktifkan.
PRAGMA defer_foreign_keys = ON;

DROP VIEW public_active_selling_prices;
DROP VIEW public_approved_knowledge_base;
DROP TRIGGER selling_price_guard_update;

CREATE TABLE fleet_types_new (
  code TEXT PRIMARY KEY CHECK (length(code) BETWEEN 1 AND 64),
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(trim(name)) BETWEEN 1 AND 100),
  cargo_body TEXT NOT NULL DEFAULT 'box' CHECK (cargo_body IN ('box', 'open_bed')),
  length_cm INTEGER CHECK (length_cm BETWEEN 1 AND 5000),
  width_cm INTEGER CHECK (width_cm BETWEEN 1 AND 5000),
  height_cm INTEGER CHECK (height_cm BETWEEN 1 AND 5000),
  capacity_kg INTEGER CHECK (capacity_kg BETWEEN 1 AND 1000000),
  spec_status TEXT NOT NULL DEFAULT 'unverified' CHECK (spec_status IN ('unverified', 'verified')),
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  cost_source TEXT GENERATED ALWAYS AS (
    CASE WHEN code = 'granmax_box' THEN 'internal_granmax' ELSE 'partner' END
  ) VIRTUAL,
  updated_at TEXT NOT NULL,
  CHECK (spec_status = 'unverified' OR (
    length_cm IS NOT NULL AND width_cm IS NOT NULL AND capacity_kg IS NOT NULL
    AND (cargo_body = 'open_bed' OR height_cm IS NOT NULL)
  ))
);

INSERT INTO fleet_types_new (
  code, name, cargo_body, length_cm, width_cm, height_cm, capacity_kg, spec_status, is_active, updated_at
)
SELECT code, name, CASE WHEN code IN ('cdd_dobel_bak', 'fuso_bak') THEN 'open_bed' ELSE 'box' END,
  length_cm, width_cm, height_cm, capacity_kg, spec_status, is_active, updated_at
FROM fleet_types;

DROP TABLE fleet_types;
ALTER TABLE fleet_types_new RENAME TO fleet_types;

CREATE TRIGGER selling_price_guard_update
BEFORE UPDATE ON selling_prices
WHEN NEW.is_active = 1
BEGIN
  SELECT RAISE(ABORT, 'selling_price_invalid_terms') WHERE
    COALESCE(length(trim(NEW.terms_included)), 0) < 5
    OR COALESCE(length(trim(NEW.terms_excluded)), 0) < 5
    OR COALESCE(length(trim(NEW.terms_conditions)), 0) < 5
    OR NEW.price_idr <= 0
    OR COALESCE(date(NEW.effective_from, '+0 days'), '') <> NEW.effective_from
    OR (NEW.effective_to IS NOT NULL AND COALESCE(date(NEW.effective_to, '+0 days'), '') <> NEW.effective_to)
    OR NOT EXISTS (SELECT 1 FROM fleet_types WHERE code = NEW.fleet_code AND is_active = 1);

  SELECT RAISE(ABORT, 'selling_price_overlap') WHERE EXISTS (
    SELECT 1 FROM selling_prices AS old
    WHERE old.id <> NEW.id AND old.is_active = 1
      AND lower(trim(old.origin_region)) = lower(trim(NEW.origin_region))
      AND lower(trim(old.destination_region)) = lower(trim(NEW.destination_region))
      AND old.fleet_code = NEW.fleet_code AND old.service_category = NEW.service_category
      AND old.billing_mode = NEW.billing_mode
      AND (old.effective_to IS NULL OR old.effective_to >= NEW.effective_from)
      AND (NEW.effective_to IS NULL OR NEW.effective_to >= old.effective_from)
  );
END;

CREATE VIEW public_active_selling_prices AS
SELECT price.price_code, price.service_category, price.fleet_code, fleet.name AS fleet_name,
       price.origin_region, price.destination_region, price.billing_mode, price.coverage_area,
       price.price_idr, price.terms_and_conditions, price.effective_from, price.effective_to
FROM selling_prices AS price JOIN fleet_types AS fleet ON fleet.code = price.fleet_code
WHERE price.is_active = 1 AND price.approved_by IS NOT NULL AND price.approved_at IS NOT NULL
  AND fleet.is_active = 1
  AND COALESCE(length(trim(price.terms_included)), 0) >= 5
  AND COALESCE(length(trim(price.terms_excluded)), 0) >= 5
  AND COALESCE(length(trim(price.terms_conditions)), 0) >= 5;

CREATE VIEW public_approved_knowledge_base AS
SELECT entry.slug, revision.category,
  CASE WHEN revision.category = 'armada' THEN fleet.name ELSE revision.title END AS title,
  CASE
    WHEN revision.category = 'armada' AND fleet.cargo_body = 'open_bed' THEN
      printf('Dimensi lantai: %d × %d cm (P × L). Kapasitas acuan: %d kg. Konfirmasi batas tinggi dan kelayakan muatan dengan admin.',
        fleet.length_cm, fleet.width_cm, fleet.capacity_kg)
    WHEN revision.category = 'armada' THEN
    printf('Dimensi: %d × %d × %d cm (P × L × T). Kapasitas: %d kg.',
      fleet.length_cm, fleet.width_cm, fleet.height_cm, fleet.capacity_kg)
    ELSE revision.content END AS content,
  revision.sort_order
FROM knowledge_base_entries AS entry
JOIN knowledge_base_revisions AS revision ON revision.sequence = (
  SELECT sequence FROM knowledge_base_revisions
  WHERE entry_id = entry.id AND status IN ('approved', 'archived')
  ORDER BY sequence DESC LIMIT 1
)
LEFT JOIN fleet_types AS fleet ON fleet.code = revision.fleet_code
WHERE revision.status = 'approved' AND revision.visibility = 'public'
  AND revision.category IN ('layanan', 'area_layanan', 'faq', 'sop_publik', 'syarat_ketentuan', 'armada')
  AND (revision.category != 'armada' OR (fleet.is_active = 1 AND fleet.spec_status = 'verified'));

-- SQLite masih mencatat pelanggaran sementara dari DROP TABLE.
-- Periksa semua FK sesudah tabel pengganti tersedia sebelum menghapus catatan sementara.
CREATE TABLE fleet_migration_fk_guard (violation_count INTEGER CHECK (violation_count = 0));
INSERT INTO fleet_migration_fk_guard SELECT count(*) FROM pragma_foreign_key_check;
DROP TABLE fleet_migration_fk_guard;
PRAGMA defer_foreign_keys = OFF;
