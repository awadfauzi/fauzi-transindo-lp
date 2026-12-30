-- Tahap 5: Skema awal Cloudflare D1 untuk Fauzi Transindo
-- Tidak ada data sintetis/harga di dalam file migrasi.
-- Harga jual ditetapkan manual dan default nonaktif (is_active = 0).
-- Tidak ada modul analisis margin maupun modul order.

PRAGMA foreign_keys = ON;

-- =========================================================
-- 1. RIWAYAT SESI & PESAN CHATBOT
-- =========================================================

CREATE TABLE chat_sessions (
  id TEXT PRIMARY KEY,
  reference_number TEXT NOT NULL UNIQUE,
  access_token_hash TEXT NOT NULL UNIQUE,
  visit_source TEXT NOT NULL DEFAULT 'unknown'
    CHECK (visit_source IN ('landing_widget', 'chat_page', 'direct', 'unknown')),
  utm_source TEXT CHECK (utm_source IS NULL OR length(utm_source) <= 100),
  utm_medium TEXT CHECK (utm_medium IS NULL OR length(utm_medium) <= 100),
  utm_campaign TEXT CHECK (utm_campaign IS NULL OR length(utm_campaign) <= 100),
  landing_path TEXT CHECK (landing_path IS NULL OR length(landing_path) <= 200),
  consultation_summary TEXT CHECK (consultation_summary IS NULL OR length(consultation_summary) <= 2000),
  origin_city TEXT CHECK (origin_city IS NULL OR length(origin_city) <= 120),
  destination_city TEXT CHECK (destination_city IS NULL OR length(destination_city) <= 120),
  cargo_summary TEXT CHECK (cargo_summary IS NULL OR length(cargo_summary) <= 500),
  recommended_fleet TEXT
    CHECK (recommended_fleet IS NULL OR recommended_fleet IN (
      'granmax_box',
      'cde_engkel_box',
      'cdd_dobel_box',
      'cdd_dobel_bak'
    )),
  followup_status TEXT NOT NULL DEFAULT 'new'
    CHECK (followup_status IN (
      'new',
      'needs_followup',
      'contacted_whatsapp',
      'quoted_manually',
      'closed'
    )),
  chat_mode TEXT NOT NULL DEFAULT 'mock'
    CHECK (chat_mode IN ('mock', 'openai')),
  message_count INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_message_at TEXT,
  retain_until TEXT NOT NULL
);

CREATE INDEX idx_chat_sessions_created_at ON chat_sessions (created_at DESC);
CREATE INDEX idx_chat_sessions_followup_status ON chat_sessions (followup_status, updated_at DESC);
CREATE INDEX idx_chat_sessions_retain_until ON chat_sessions (retain_until);

CREATE TABLE chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  seq INTEGER NOT NULL CHECK (seq >= 1),
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL CHECK (length(trim(content)) > 0 AND length(content) <= 4000),
  created_at TEXT NOT NULL,
  UNIQUE (session_id, seq),
  FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
);

CREATE INDEX idx_chat_messages_session_seq ON chat_messages (session_id, seq);
CREATE INDEX idx_chat_messages_created_at ON chat_messages (created_at DESC);

-- Catatan tindak lanjut internal admin (terpisah agar tidak pernah terbaca pada query publik)
CREATE TABLE chat_session_admin_notes (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  note TEXT NOT NULL CHECK (length(trim(note)) > 0 AND length(note) <= 2000),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
);

CREATE INDEX idx_chat_admin_notes_session ON chat_session_admin_notes (session_id, created_at DESC);

-- =========================================================
-- 2. DATABASE COST GRANMAX (PRIVAT / ADMIN SAJA)
-- =========================================================

CREATE TABLE granmax_cost_entries (
  id TEXT PRIMARY KEY,
  fleet_code TEXT NOT NULL DEFAULT 'granmax_box'
    CHECK (fleet_code = 'granmax_box'),
  cost_category TEXT NOT NULL
    CHECK (cost_category IN (
      'bbm',
      'tol',
      'parkir_penyeberangan',
      'uang_jalan_driver',
      'perawatan',
      'pajak_kir',
      'asuransi',
      'tenaga_bongkar',
      'lainnya'
    )),
  item_name TEXT NOT NULL CHECK (length(trim(item_name)) > 0),
  origin_region TEXT,
  destination_region TEXT,
  amount_idr INTEGER NOT NULL CHECK (amount_idr >= 0),
  cost_unit TEXT NOT NULL
    CHECK (cost_unit IN (
      'per_trip',
      'per_km',
      'per_liter',
      'per_day',
      'per_month',
      'per_year',
      'fixed'
    )),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  notes TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE INDEX idx_granmax_cost_category_date
  ON granmax_cost_entries (cost_category, effective_from DESC);
CREATE INDEX idx_granmax_cost_active
  ON granmax_cost_entries (is_active, effective_from DESC);

-- =========================================================
-- 3. DATABASE MITRA & RIWAYAT HARGA BELI VENDOR (PRIVAT / ADMIN SAJA)
-- =========================================================

CREATE TABLE partners (
  id TEXT PRIMARY KEY,
  partner_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  partner_type TEXT NOT NULL
    CHECK (partner_type IN (
      'vendor_armada',
      'driver_mitra',
      'agen_penyeberangan',
      'tenaga_bongkar',
      'lainnya'
    )),
  contact_name TEXT,
  phone_number TEXT,
  city TEXT,
  coverage_areas TEXT,
  available_fleets TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'blacklisted')),
  internal_notes TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_partners_status_type ON partners (status, partner_type);

-- Tidak ada trigger maupun relasi ke selling_prices: perubahan harga vendor tidak mengubah harga jual.
CREATE TABLE vendor_buy_prices (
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
  fleet_code TEXT NOT NULL
    CHECK (fleet_code IN (
      'granmax_box',
      'cde_engkel_box',
      'cdd_dobel_box',
      'cdd_dobel_bak'
    )),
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

CREATE INDEX idx_vendor_buy_prices_partner
  ON vendor_buy_prices (partner_id, recorded_at DESC);
CREATE INDEX idx_vendor_buy_prices_route_fleet
  ON vendor_buy_prices (origin_area, destination_area, fleet_code, effective_from DESC);

-- =========================================================
-- 4. DATABASE HARGA JUAL MANUAL, S&K, & RIWAYAT PERUBAHAN
-- =========================================================

-- Semua tarif awal nonaktif (is_active = 0) dan hanya dapat diaktifkan manual oleh admin.
CREATE TABLE selling_prices (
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
  fleet_code TEXT NOT NULL
    CHECK (fleet_code IN (
      'granmax_box',
      'cde_engkel_box',
      'cdd_dobel_box',
      'cdd_dobel_bak'
    )),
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

CREATE INDEX idx_selling_prices_lookup
  ON selling_prices (is_active, service_category, fleet_code, origin_region, destination_region);
CREATE INDEX idx_selling_prices_validity
  ON selling_prices (effective_from, effective_to);

CREATE TABLE selling_price_history (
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
  FOREIGN KEY (selling_price_id) REFERENCES selling_prices(id) ON DELETE CASCADE
);

CREATE INDEX idx_selling_price_history_price
  ON selling_price_history (selling_price_id, version DESC);

-- =========================================================
-- 5. KNOWLEDGE BASE (DIPISAHKAN PUBLIK DISETUJUI VS INTERNAL)
-- =========================================================

CREATE TABLE knowledge_base_entries (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL
    CHECK (category IN (
      'layanan',
      'armada',
      'area_layanan',
      'faq',
      'sop_publik',
      'syarat_ketentuan',
      'catatan_internal'
    )),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  content TEXT NOT NULL CHECK (length(trim(content)) > 0),
  visibility TEXT NOT NULL DEFAULT 'internal'
    CHECK (visibility IN ('public', 'internal')),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'archived')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    visibility != 'public'
    OR status != 'approved'
    OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)
  )
);

CREATE INDEX idx_kb_visibility_status
  ON knowledge_base_entries (visibility, status, sort_order, slug);

-- Proyeksi publik eksplisit: hanya materi publik yang sudah disetujui tanpa metadata admin.
CREATE VIEW public_approved_knowledge_base AS
SELECT
  slug,
  category,
  title,
  content,
  sort_order
FROM knowledge_base_entries
WHERE visibility = 'public'
  AND status = 'approved'
  AND category != 'catatan_internal'
ORDER BY sort_order ASC, slug ASC;
