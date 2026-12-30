-- DATA SINTETIS KHUSUS PENGUJIAN LOKAL — JANGAN JALANKAN DI PRODUKSI
-- Seluruh angka, kontak, dan tarif adalah data fiktif.
-- Semua tarif awal berstatus nonaktif (is_active = 0).

PRAGMA foreign_keys = ON;

-- 1. Contoh sesi chatbot sintetis (access_token_hash adalah SHA-256 dari string dummy non-rahasia)
INSERT OR IGNORE INTO chat_sessions (
  id,
  reference_number,
  access_token_hash,
  visit_source,
  utm_source,
  utm_medium,
  utm_campaign,
  landing_path,
  consultation_summary,
  origin_city,
  destination_city,
  cargo_summary,
  recommended_fleet,
  followup_status,
  chat_mode,
  message_count,
  created_at,
  updated_at,
  last_message_at,
  retain_until
) VALUES (
  '00000000-0000-4000-8000-000000000001',
  'FT-20261228-DEMO0001',
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  'chat_page',
  'sintetis',
  'pengujian',
  'tahap-5',
  '/chat',
  'Contoh konsultasi sintetis Bandung ke Jakarta.',
  'Bandung',
  'Jakarta',
  'Barang contoh (sintetis)',
  'granmax_box',
  'new',
  'mock',
  2,
  '2026-12-28T00:00:00.000Z',
  '2026-12-28T00:00:05.000Z',
  '2026-12-28T00:00:05.000Z',
  '2027-03-28T00:00:00.000Z'
);

INSERT OR IGNORE INTO chat_messages (id, session_id, seq, role, content, created_at)
VALUES
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001', 1, 'user', 'Contoh pesan sintetis: mau kirim barang dari Bandung ke Jakarta.', '2026-12-28T00:00:00.000Z'),
  ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000001', 2, 'assistant', 'Halo, Kak. Barang apa yang akan diangkut dan kira-kira seberapa besar muatannya?', '2026-12-28T00:00:05.000Z');

-- 2. Contoh cost Granmax sintetis (nonaktif)
INSERT OR IGNORE INTO granmax_cost_entries (
  id, fleet_code, cost_category, item_name, origin_region, destination_region,
  amount_idr, cost_unit, effective_from, effective_to, is_active, notes,
  created_by, created_at, updated_at
) VALUES
  ('cost-syn-001', 'granmax_box', 'bbm', '[SINTETIS] BBM Contoh', 'Bandung', 'Jakarta', 100000, 'per_trip', '2026-12-28', NULL, 0, 'Data sintetis untuk uji skema', 'seed-sintetis', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z'),
  ('cost-syn-002', 'granmax_box', 'tol', '[SINTETIS] Tol Contoh', 'Bandung', 'Jakarta', 50000, 'per_trip', '2026-12-28', NULL, 0, 'Data sintetis untuk uji skema', 'seed-sintetis', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z');

-- 3. Contoh mitra & harga beli vendor sintetis (nonaktif)
INSERT OR IGNORE INTO partners (
  id, partner_code, name, partner_type, contact_name, phone_number, city,
  coverage_areas, available_fleets, status, internal_notes,
  created_by, created_at, updated_at
) VALUES
  ('partner-syn-001', 'MTR-SYN-001', '[SINTETIS] Vendor Contoh Bandung', 'vendor_armada', 'Kontak Sintetis', '080000000001', 'Bandung', '["Jawa Barat","Jabodetabek"]', '["cde_engkel_box","cdd_dobel_box","cdd_dobel_bak"]', 'active', 'Data sintetis khusus pengujian', 'seed-sintetis', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z');

INSERT OR IGNORE INTO partner_fleets (partner_id, fleet_code)
SELECT partner.id, fleet.code
FROM partners AS partner
JOIN json_each(partner.available_fleets) AS declared
JOIN fleet_types AS fleet ON fleet.code = declared.value
WHERE partner.created_by = 'seed-sintetis'
  AND partner.id = 'partner-syn-001';

INSERT OR IGNORE INTO vendor_buy_prices (
  id, partner_id, service_category, fleet_code, origin_area, destination_area,
  buy_price_idr, price_includes, effective_from, effective_to, is_active,
  source_note, recorded_by, recorded_at
) VALUES
  ('vbp-syn-001', 'partner-syn-001', 'antar_kota', 'cde_engkel_box', 'Bandung', 'Jakarta', 900000, '[SINTETIS] Armada + sopir contoh', '2026-12-28', NULL, 0, 'Catatan sintetis', 'seed-sintetis', '2026-12-28T00:00:00.000Z'),
  ('vbp-syn-002', 'partner-syn-001', 'antar_kota', 'cdd_dobel_bak', 'Bandung', 'Semarang', 1500000, '[SINTETIS] Armada + sopir contoh', '2026-12-28', NULL, 0, 'Catatan sintetis', 'seed-sintetis', '2026-12-28T00:00:00.000Z');

-- 4. Contoh harga jual manual sintetis (SEMUA is_active = 0 / nonaktif)
INSERT OR IGNORE INTO selling_prices (
  id, price_code, service_category, fleet_code, origin_region, destination_region,
  price_idr, terms_and_conditions, effective_from, effective_to, is_active, version,
  created_by, updated_by, approved_by, approved_at, created_at, updated_at
) VALUES
  ('sp-syn-001', 'HJ-SYN-GMX-001', 'antar_kota', 'granmax_box', 'Bandung', 'Jakarta', 1000000, '[SINTETIS] S&K contoh: satu armada FTL dengan sopir, belum termasuk tenaga bongkar muat.', '2026-12-28', NULL, 0, 1, 'seed-sintetis', 'seed-sintetis', NULL, NULL, '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z'),
  ('sp-syn-002', 'HJ-SYN-CDE-001', 'antar_kota', 'cde_engkel_box', 'Bandung', 'Jakarta', 1200000, '[SINTETIS] S&K contoh: satu armada FTL dengan sopir.', '2026-12-28', NULL, 0, 1, 'seed-sintetis', 'seed-sintetis', NULL, NULL, '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z'),
  ('sp-syn-003', 'HJ-SYN-CDB-001', 'antar_kota', 'cdd_dobel_box', 'Bandung', 'Jakarta', 1400000, '[SINTETIS] S&K contoh: satu armada FTL dengan sopir.', '2026-12-28', NULL, 0, 1, 'seed-sintetis', 'seed-sintetis', NULL, NULL, '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z'),
  ('sp-syn-004', 'HJ-SYN-CDK-001', 'antar_kota', 'cdd_dobel_bak', 'Bandung', 'Semarang', 1800000, '[SINTETIS] S&K contoh: bak terbuka dengan sopir untuk muatan non-pecah belah.', '2026-12-28', NULL, 0, 1, 'seed-sintetis', 'seed-sintetis', NULL, NULL, '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z');

INSERT OR IGNORE INTO selling_price_history (
  id, selling_price_id, version, action, previous_price_idr, new_price_idr,
  previous_terms, new_terms, previous_is_active, new_is_active,
  previous_effective_from, new_effective_from, previous_effective_to, new_effective_to,
  change_reason, changed_by, changed_at
) VALUES
  ('sph-syn-001', 'sp-syn-001', 1, 'created', NULL, 1000000, NULL, '[SINTETIS] S&K contoh: satu armada FTL dengan sopir, belum termasuk tenaga bongkar muat.', NULL, 0, NULL, '2026-12-28', NULL, NULL, 'Data awal sintetis nonaktif', 'seed-sintetis', '2026-12-28T00:00:00.000Z'),
  ('sph-syn-002', 'sp-syn-002', 1, 'created', NULL, 1200000, NULL, '[SINTETIS] S&K contoh: satu armada FTL dengan sopir.', NULL, 0, NULL, '2026-12-28', NULL, NULL, 'Data awal sintetis nonaktif', 'seed-sintetis', '2026-12-28T00:00:00.000Z'),
  ('sph-syn-003', 'sp-syn-003', 1, 'created', NULL, 1400000, NULL, '[SINTETIS] S&K contoh: satu armada FTL dengan sopir.', NULL, 0, NULL, '2026-12-28', NULL, NULL, 'Data awal sintetis nonaktif', 'seed-sintetis', '2026-12-28T00:00:00.000Z'),
  ('sph-syn-004', 'sp-syn-004', 1, 'created', NULL, 1800000, NULL, '[SINTETIS] S&K contoh: bak terbuka dengan sopir untuk muatan non-pecah belah.', NULL, 0, NULL, '2026-12-28', NULL, NULL, 'Data awal sintetis nonaktif', 'seed-sintetis', '2026-12-28T00:00:00.000Z');

-- 5. Contoh Knowledge Base (publik disetujui, draf publik, dan internal)
INSERT OR IGNORE INTO knowledge_base_entries (
  id, slug, category, title, content, visibility, status, sort_order, version,
  updated_by, approved_by, approved_at, created_at, updated_at
) VALUES
  ('kb-syn-001', 'armada-tersedia', 'layanan', 'Pilihan Armada FTL', 'Tersedia Granmax Box, CDE Engkel Box, CDD Dobel Box, dan CDD Dobel Bak. Semua disewa satu armada khusus dengan sopir (FTL), tanpa sewa lepas kunci.', 'public', 'approved', 1, 1, 'seed-sintetis', 'owner-sintetis', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z'),
  ('kb-syn-002', 'sk-umum-publik', 'syarat_ketentuan', 'Ketentuan Umum Pengiriman', 'Fauzi Transindo melayani sewa satu armada penuh (FTL) dengan sopir, bukan pengiriman paket per kg. Penawaran harga final dilakukan manual oleh tim melalui WhatsApp.', 'public', 'approved', 2, 1, 'seed-sintetis', 'owner-sintetis', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z'),
  ('kb-syn-003', 'draft-promo-publik', 'layanan', 'Draf Promo Contoh', '[SINTETIS] Belum disetujui, tidak boleh tampil di publik atau dikirim ke OpenAI.', 'public', 'draft', 99, 1, 'seed-sintetis', NULL, NULL, '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z'),
  ('kb-syn-004', 'catatan-internal-vendor', 'catatan_internal', 'Catatan Internal Contoh', '[SINTETIS] RAHASIA INTERNAL: hanya boleh dibuka admin terautentikasi.', 'internal', 'approved', 100, 1, 'seed-sintetis', 'owner-sintetis', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z');
