-- Tahap 7.4A: master privat. Kode armada stabil untuk referensi tarif.
CREATE TABLE fleet_types (
  code TEXT PRIMARY KEY CHECK (length(code) BETWEEN 1 AND 64),
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(trim(name)) BETWEEN 1 AND 100),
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
    length_cm IS NOT NULL AND width_cm IS NOT NULL AND height_cm IS NOT NULL AND capacity_kg IS NOT NULL
  ))
);

-- Kode lama tetap sama. Spesifikasi belum diisi dengan nilai perkiraan.
INSERT INTO fleet_types (code, name, is_active, updated_at) VALUES
  ('granmax_box', 'Granmax Box', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('cde_engkel_box', 'CDE Engkel Box', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('cdd_dobel_box', 'CDD Dobel Box', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('cdd_dobel_bak', 'CDD Dobel Bak', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

CREATE TABLE partner_fleets (
  partner_id TEXT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  fleet_code TEXT NOT NULL REFERENCES fleet_types(code) ON DELETE RESTRICT,
  PRIMARY KEY (partner_id, fleet_code)
);

CREATE INDEX idx_partner_fleets_fleet ON partner_fleets (fleet_code);

INSERT OR IGNORE INTO partner_fleets (partner_id, fleet_code)
SELECT partner.id, fleet.code
FROM partners AS partner
JOIN json_each(CASE WHEN json_valid(partner.available_fleets) THEN
  CASE WHEN json_type(partner.available_fleets) = 'array' THEN partner.available_fleets ELSE '[]' END
  ELSE '[]' END) AS legacy
JOIN fleet_types AS fleet ON fleet.code = legacy.value
WHERE legacy.type = 'text';

-- Salin tabel tarif dan riwayat sebelum mengganti tabel lama, dengan urutan FK yang aman.
DROP VIEW public_active_selling_prices;

CREATE TABLE vendor_buy_prices_new (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  service_category TEXT NOT NULL
    CHECK (service_category IN (
      'antar_kota',
      'antar_pulau',
      'pindahan_rumah',
      'pindahan_kantor',
      'distribusi',
      'proyek'
    )),
  fleet_code TEXT NOT NULL REFERENCES fleet_types(code) ON DELETE RESTRICT,
  origin_area TEXT NOT NULL CHECK (length(trim(origin_area)) > 0),
  destination_area TEXT NOT NULL CHECK (length(trim(destination_area)) > 0),
  buy_price_idr INTEGER NOT NULL CHECK (buy_price_idr >= 0),
  price_includes TEXT,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  source_note TEXT,
  recorded_by TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  FOREIGN KEY (partner_id) REFERENCES partners(id) ON DELETE RESTRICT
);

CREATE TABLE selling_prices_new (
  id TEXT PRIMARY KEY,
  price_code TEXT NOT NULL UNIQUE,
  service_category TEXT NOT NULL
    CHECK (service_category IN (
      'antar_kota',
      'antar_pulau',
      'pindahan_rumah',
      'pindahan_kantor',
      'distribusi',
      'proyek'
    )),
  fleet_code TEXT NOT NULL REFERENCES fleet_types(code) ON DELETE RESTRICT,
  origin_region TEXT NOT NULL CHECK (length(trim(origin_region)) > 0),
  destination_region TEXT NOT NULL CHECK (length(trim(destination_region)) > 0),
  price_idr INTEGER NOT NULL CHECK (price_idr >= 0),
  terms_and_conditions TEXT NOT NULL CHECK (length(trim(terms_and_conditions)) > 0),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CHECK (is_active = 0 OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);

CREATE TABLE selling_price_history_new (
  id TEXT PRIMARY KEY,
  selling_price_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  action TEXT NOT NULL
    CHECK (action IN ('created', 'updated', 'activated', 'deactivated', 'expired')),
  previous_price_idr INTEGER,
  new_price_idr INTEGER NOT NULL CHECK (new_price_idr >= 0),
  previous_terms TEXT,
  new_terms TEXT NOT NULL,
  previous_is_active INTEGER CHECK (previous_is_active IS NULL OR previous_is_active IN (0, 1)),
  new_is_active INTEGER NOT NULL CHECK (new_is_active IN (0, 1)),
  previous_effective_from TEXT,
  new_effective_from TEXT NOT NULL,
  previous_effective_to TEXT,
  new_effective_to TEXT,
  change_reason TEXT NOT NULL CHECK (length(trim(change_reason)) > 0),
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  UNIQUE (selling_price_id, version),
  FOREIGN KEY (selling_price_id) REFERENCES selling_prices_new(id) ON DELETE CASCADE
);

INSERT INTO vendor_buy_prices_new SELECT * FROM vendor_buy_prices;
INSERT INTO selling_prices_new SELECT * FROM selling_prices;
INSERT INTO selling_price_history_new SELECT * FROM selling_price_history;

DROP TABLE selling_price_history;
DROP TABLE selling_prices;
DROP TABLE vendor_buy_prices;
ALTER TABLE vendor_buy_prices_new RENAME TO vendor_buy_prices;
ALTER TABLE selling_prices_new RENAME TO selling_prices;
ALTER TABLE selling_price_history_new RENAME TO selling_price_history;

CREATE INDEX idx_vendor_buy_prices_partner
  ON vendor_buy_prices (partner_id, recorded_at DESC);
CREATE INDEX idx_vendor_buy_prices_route_fleet
  ON vendor_buy_prices (origin_area, destination_area, fleet_code, effective_from DESC);
CREATE INDEX idx_selling_prices_lookup
  ON selling_prices (is_active, service_category, fleet_code, origin_region, destination_region);
CREATE INDEX idx_selling_prices_validity
  ON selling_prices (effective_from, effective_to);
CREATE INDEX idx_selling_price_history_price
  ON selling_price_history (selling_price_id, version DESC);

-- Tahap 6: View publik eksplisit untuk tarif jual yang sudah diaktifkan manual oleh admin.
-- Hanya menampilkan kolom aman untuk pelanggan; tanpa metadata admin, cost, mitra, atau harga beli vendor.

CREATE VIEW IF NOT EXISTS public_active_selling_prices AS
SELECT
  price_code,
  service_category,
  fleet_code,
  origin_region,
  destination_region,
  price_idr,
  terms_and_conditions,
  effective_from,
  effective_to
FROM selling_prices
WHERE is_active = 1
  AND approved_by IS NOT NULL
  AND approved_at IS NOT NULL
ORDER BY service_category ASC, fleet_code ASC, origin_region ASC, destination_region ASC;
