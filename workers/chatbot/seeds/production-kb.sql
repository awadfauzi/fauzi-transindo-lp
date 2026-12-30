-- PAKET MATERI KNOWLEDGE BASE PUBLIK RESMI (20 ENTRI) & MASTER ARMADA TERVALIDASI
-- Khusus untuk inisialisasi D1 produksi (fauzi-transindo-site) setelah disetujui pemilik pada Tahap 8D.
-- HANYA memuat informasi publik resmi dari website & kebijakan publik yang disetujui.
-- TIDAK memuat harga beli vendor, cost Granmax, kontak mitra, Price Policy internal, atau tarif jual aktif.
-- Kuota API OpenAI default = 0 (nonaktif) dan retensi data konsumen ditetapkan 90 hari (penghapusan manual sementara; Cron Trigger otomatis tetap NONAKTIF).

PRAGMA foreign_keys = ON;

-- 1. Pengaturan chatbot produksi aman (mode mock / kuota OpenAI 0 sampai disetujui terpisah)
UPDATE chatbot_settings
SET enabled = 1,
    assistant_name = 'Konsultasi Fauzi Transindo',
    api_daily_limit = 0,
    proposed_retention_days = 90,
    updated_by = 'owner-staging-8c',
    updated_at = '2026-12-30T00:00:00.000Z'
WHERE id = 1;

-- 2. Master Armada tervalidasi (sesuai spesifikasi publik situs; bak terbuka tidak memaksa batas tinggi)
UPDATE fleet_types
SET cargo_body = 'box', length_cm = 220, width_cm = 150, height_cm = 120, capacity_kg = 800,
    spec_status = 'verified', is_active = 1, updated_at = '2026-12-30T00:00:00.000Z'
WHERE code = 'granmax_box';

UPDATE fleet_types
SET cargo_body = 'box', length_cm = 300, width_cm = 160, height_cm = 160, capacity_kg = 2000,
    spec_status = 'verified', is_active = 1, updated_at = '2026-12-30T00:00:00.000Z'
WHERE code = 'cde_engkel_box';

UPDATE fleet_types
SET cargo_body = 'box', length_cm = 400, width_cm = 180, height_cm = 180, capacity_kg = 4000,
    spec_status = 'verified', is_active = 1, updated_at = '2026-12-30T00:00:00.000Z'
WHERE code = 'cdd_dobel_box';

UPDATE fleet_types
SET cargo_body = 'open_bed', length_cm = 400, width_cm = 180, height_cm = NULL, capacity_kg = 4000,
    spec_status = 'verified', is_active = 1, updated_at = '2026-12-30T00:00:00.000Z'
WHERE code = 'cdd_dobel_bak';

-- 3. 20 Materi Knowledge Base Publik Resmi (visibility = 'public', status = 'approved')
INSERT OR REPLACE INTO knowledge_base_entries (
  id, slug, category, title, content, visibility, status, sort_order, version,
  fleet_code, updated_by, approved_by, approved_at, created_at, updated_at
) VALUES
  (
    'kb-prod-01', 'alur-konsultasi', 'sop_publik', 'Alur Konsultasi Fauzi Transindo',
    '{"greeting":"Halo, Kak! Saya asisten konsultasi Fauzi Transindo. Untuk menyiapkan kebutuhan armada Anda, berikut 7 informasi yang akan kita bahas bertahap:\n1. Jenis barang\n2. Ukuran atau volume\n3. Berat\n4. Jumlah\n5. Rencana pengiriman\n6. Alamat muat (alamat tertulis / tautan Google Maps)\n7. Alamat tujuan (alamat tertulis / tautan Google Maps)\n\nSilakan mulai dari jenis barangnya, atau kirim beberapa info sekaligus.","fields":["cargo","specs","origin","destination","schedule","loadingLabor"]}',
    'public', 'approved', 1, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-02', 'armada-granmax-box', 'armada', 'Granmax Box',
    'Spesifikasi terhubung langsung ke Master Armada.',
    'public', 'approved', 2, 1, 'granmax_box', 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-03', 'armada-cde-engkel-box', 'armada', 'CDE Engkel Box',
    'Spesifikasi terhubung langsung ke Master Armada.',
    'public', 'approved', 3, 1, 'cde_engkel_box', 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-04', 'armada-cdd-dobel-box', 'armada', 'CDD Dobel Box',
    'Spesifikasi terhubung langsung ke Master Armada.',
    'public', 'approved', 4, 1, 'cdd_dobel_box', 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-05', 'armada-cdd-dobel-bak', 'armada', 'CDD Dobel Bak',
    'Spesifikasi terhubung langsung ke Master Armada.',
    'public', 'approved', 5, 1, 'cdd_dobel_bak', 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-06', 'layanan-ftl-dengan-sopir', 'layanan', 'Sistem Sewa Satu Armada Khusus (FTL) dengan Sopir',
    'Fauzi Transindo melayani sewa satu armada khusus (Full Truck Load / FTL) yang sudah termasuk sopir. Kami tidak melayani sewa lepas kunci dan bukan pengiriman paket eceran per kg.',
    'public', 'approved', 6, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-07', 'layanan-antar-kota', 'layanan', 'Pengiriman Barang Antar Kota',
    'Layanan sewa satu armada dengan sopir untuk pengiriman barang dari Bandung atau Jakarta menuju berbagai kota di Pulau Jawa sesuai jadwal dan rute yang disepakati.',
    'public', 'approved', 7, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-08', 'layanan-antar-pulau', 'layanan', 'Pengiriman Barang Antar Pulau',
    'Melayani pengiriman barang antar pulau menggunakan armada khusus menuju wilayah Sumatera, Bali, dan NTB dengan koordinasi penyeberangan serta rute yang disepakati.',
    'public', 'approved', 8, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-09', 'layanan-pindahan-rumah', 'layanan', 'Layanan Pindahan Rumah dan Kos',
    'Melayani pindahan rumah, apartemen, dan kos dalam kota maupun antar kota. Tenaga bantu muat dan bongkar dapat didiskusikan terpisah sesuai kebutuhan.',
    'public', 'approved', 9, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-10', 'layanan-pindahan-kantor', 'layanan', 'Layanan Pindahan Kantor',
    'Melayani pindahan kantor terkoordinasi untuk furnitur, dokumen, dan perangkat kerja agar meminimalkan gangguan operasional bisnis Anda.',
    'public', 'approved', 10, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-11', 'layanan-distribusi-dan-proyek', 'layanan', 'Distribusi Rutin Perusahaan dan Pengiriman Proyek',
    'Terbuka untuk kerja sama pengiriman rutin distributor, supplier, pabrik, UMKM, serta pengiriman peralatan dan material proyek menggunakan armada yang sesuai.',
    'public', 'approved', 11, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-12', 'area-layanan-nasional', 'area_layanan', 'Cakupan Area Layanan Fauzi Transindo',
    'Penjemputan utama dari Bandung dan Jakarta menuju berbagai kota di Jawa Barat, Banten, Jawa Tengah, DIY, Jawa Timur, Sumatera (Lampung, Sumatera Selatan, Sumatera Utara, dll.), Bali, dan NTB.',
    'public', 'approved', 12, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-13', 'sk-bandung-sekali-drop', 'syarat_ketentuan', 'Ketentuan Dalam Kota Bandung Sekali Drop',
    'Layanan Dalam Kota Bandung Sekali Drop berlaku satu arah dan satu tempat tujuan. Waktu muat maksimal 1 jam dan waktu turun maksimal 1 jam dihitung terpisah; waktu perjalanan tidak dihitung.',
    'public', 'approved', 13, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-14', 'sk-layanan-harian-dan-cdd', 'syarat_ketentuan', 'Ketentuan Layanan Harian dan Armada CDD',
    'Layanan sewa harian bersifat terpisah dari sekali drop dan tidak berlaku untuk armada CDD (CDD Dobel Box maupun CDD Dobel Bak). Untuk rute khusus atau potensi biaya tambahan, silakan konfirmasi langsung dengan admin.',
    'public', 'approved', 14, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-15', 'sk-penawaran-tarif-manual', 'syarat_ketentuan', 'Ketentuan Penawaran Harga dan Kontak Resmi',
    'Penawaran tarif final ditetapkan secara manual oleh tim admin Fauzi Transindo berdasarkan jenis barang, ukuran/berat, alamat muat-tujuan, jadwal, serta kebutuhan bongkar muat melalui WhatsApp resmi 0821-1720-7037.',
    'public', 'approved', 15, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-16', 'faq-tenaga-bongkar-muat', 'faq', 'Ketersediaan Tenaga Bongkar Muat',
    'Tenaga bantu untuk muat di lokasi asal dan bongkar di lokasi tujuan dapat diatur secara terpisah sesuai kebutuhan, dengan biaya tambahan yang disampaikan jelas pada penawaran admin.',
    'public', 'approved', 16, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-17', 'faq-asuransi-dan-barang-sensitif', 'faq', 'Asuransi dan Penanganan Barang Sensitif',
    'Untuk barang bernilai tinggi atau sensitif, informasikan sejak awal agar tim menyesuaikan armada dan pengamanan. Kebutuhan asuransi tambahan dapat didiskusikan langsung bersama admin.',
    'public', 'approved', 17, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-18', 'faq-pembayaran-dan-booking', 'faq', 'Sistem Pembayaran dan Pemesanan Armada',
    'Pembayaran dilakukan melalui transfer bank dengan skema DP atau lunas sesuai kesepakatan saat konfirmasi pesanan. Pemesanan mendadak dapat dibantu sesuai ketersediaan unit; pemesanan lebih awal sangat disarankan.',
    'public', 'approved', 18, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-19', 'faq-estimasi-dan-update-posisi', 'faq', 'Estimasi Waktu dan Update Posisi Pengiriman',
    'Estimasi waktu tempuh menyesuaikan jarak dan rute tujuan. Selama pengiriman berlangsung, tim memberikan pembaruan posisi berkala kepada PIC hingga barang tiba dengan selamat.',
    'public', 'approved', 19, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  ),
  (
    'kb-prod-20', 'faq-lokasi-akses-dan-muatan-parsial', 'faq', 'Akses Lokasi Sempit dan Muatan Belum Penuh',
    'Armada tetap dapat disewa walau muatan tidak penuh (sistem satu unit khusus, misalnya Granmax Box untuk muatan kecil). Jika akses jalan lokasi sempit, informasikan sejak awal agar tim memilih unit yang dapat masuk.',
    'public', 'approved', 20, 1, NULL, 'owner-staging-8c', 'owner-staging-8c', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
  );
