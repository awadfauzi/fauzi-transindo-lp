-- Hanya untuk D1 preview baru. Jangan salin pelanggan, tarif, akun, atau kebijakan produksi.
CREATE TABLE preview_marker (environment TEXT PRIMARY KEY CHECK(environment='fauzi-transindo-preview'));
INSERT INTO preview_marker VALUES ('fauzi-transindo-preview');
UPDATE chatbot_settings SET api_daily_limit=0, assistant_name='Asisten Uji Fauzi Transindo' WHERE id=1;
INSERT INTO knowledge_base_entries (
 id,slug,category,title,content,visibility,status,updated_by,approved_by,approved_at,created_at,updated_at
) VALUES
 ('preview-flow','alur-konsultasi','sop_publik','Alur uji',
 '{"greeting":"Halo, Kak! Ini simulasi konsultasi Fauzi Transindo (gunakan data fiktif saja). Berikut 7 informasi yang akan kita bahas bertahap:\\n1. Jenis barang\\n2. Ukuran atau volume\\n3. Berat\\n4. Jumlah\\n5. Rencana pengiriman\\n6. Alamat muat (alamat tertulis / tautan Google Maps)\\n7. Alamat tujuan (alamat tertulis / tautan Google Maps)\\n\\nSilakan mulai dari jenis barangnya, atau kirim beberapa info sekaligus.","fields":["cargo","specs","origin","destination","schedule","loadingLabor"]}',
 'public','approved','preview','preview',datetime('now'),datetime('now'),datetime('now')),
 ('preview-faq','simulasi-pengiriman','faq','Simulasi pengiriman',
 'Ini adalah simulasi konsultasi. Gunakan barang dan rute fiktif. Tidak ada pemesanan.',
 'public','approved','preview','preview',datetime('now'),datetime('now'),datetime('now'));
