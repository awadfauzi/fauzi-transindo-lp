# Backend chatbot Fauzi Transindo

Worker ini menyediakan satu endpoint untuk widget landing page dan halaman `/chat`. Gunakan Node.js 24 untuk menyamai runtime build website dan menjalankan pengujian TypeScript.

```sh
cd workers/chatbot
npm ci
npm run typecheck
npm test
npm run dev
```

Wrangler berjalan di `127.0.0.1:8787`. Skrip `dev` menggunakan mock dan menerima origin browser `http://localhost:3000` serta `http://127.0.0.1:3000`. Contoh permintaan lokal:

```sh
curl -i http://127.0.0.1:8787/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Saya ingin konsultasi pindahan"}'
```

## Kontrak endpoint

- `POST /api/chat` menerima JSON dengan `message` dan, jika ada, `history`. Riwayat berisi maksimal empat pasangan pesan `user` dan `assistant` dalam urutan kronologis, setiap pesan menggunakan field `role` dan `content`. Kirim riwayat tanpa pesan terbaru karena pesan tersebut sudah berada di `message`.
- Batas permintaan 32 KiB, 2.000 unit UTF-16 per pesan, dan 8.000 unit UTF-16 gabungan isi percakapan. Tidak ada field untuk harga, data vendor, atau instruksi dari klien.
- Respons sukses mengembalikan `reply` sebagai teks dan `handoff.whatsappUrl`. Respons gagal memiliki `error.code` serta `error.message`. Kegagalan layanan dan pembatasan trafik juga menyertakan tautan WhatsApp. Render balasan sebagai teks.
- `400` menandai input tidak valid, `413` ukuran badan melebihi batas, dan `415` tipe media salah. `429` menandai batas trafik dan menyertakan `Retry-After`. Gunakan fallback WhatsApp saat layanan mengembalikan `502`, `503`, atau `504`.

## Mode dan pemakaian

- Konfigurasi bawaan memakai `CHAT_MODE=disabled`. Mode `mock` memberi balasan deterministik tanpa panggilan ke OpenAI. Mode `openai` memakai Responses API dengan model `gpt-6-luna` dan memerlukan Worker secret `OPENAI_API_KEY`.
- Konfigurasi origin menggunakan daftar yang dipisahkan koma. CORS membatasi origin browser dan tidak berfungsi sebagai autentikasi. Pembatas Cloudflare memakai alamat klien dari `CF-Connecting-IP` dengan ambang 10 permintaan per menit per klien, serta 120 permintaan valid per menit per lokasi Cloudflare. Pembatas Cloudflare berlaku per lokasi dan bersifat perkiraan, sehingga angka ini tidak menjadi kuota global atau batas tagihan.
- Panggilan OpenAI dibatasi satu per permintaan, 20 detik, dan 768 token keluaran. Hanya aturan layanan publik, pesan, dan riwayat yang dikirim. `store: false` mematikan penyimpanan objek respons untuk pengambilan kembali melalui API, tetapi tidak menetapkan kebijakan Zero Data Retention. Worker tidak mencatat isi percakapan, kredensial, atau badan kegagalan OpenAI.

## Penyimpanan D1 (Tahap 5)

Worker mendukung binding `DB` (Cloudflare D1) melalui `migrations/0001_initial_schema.sql`. Data sintetis pengujian dipisahkan di `seeds/synthetic.sql` dan **tidak boleh dijalankan di produksi**.

```sh
cd workers/chatbot
npm run d1:migrate:local
npm run d1:seed:local
```

- **Kontrol akses sesi**: saat membuat sesi baru melalui `POST /api/chat`, Worker mengembalikan `session.id`, `session.referenceNumber`, `session.token`, dan `session.retainUntil`. Hanya hash SHA-256 token (`access_token_hash`) yang disimpan di D1; verifikasi memakai perbandingan constant-time.
- **Baca & hapus riwayat pelanggan**: `GET /api/chat/sessions/:id` dan `DELETE /api/chat/sessions/:id` wajib menyertakan header `X-Chat-Session-Token`. Token salah, tidak ada, sesi kadaluwarsa, atau ID tidak cocok ditolak (`401`/`403`) tanpa membocorkan keberadaan sesi.
- **Melanjutkan sesi**: kirim `sessionId` dan `sessionToken` bersama `message` pada `POST /api/chat`. Saat `DB` aktif, Worker memuat riwayat otoritatif langsung dari D1.
- **Batas privasi & bisnis**: tabel `granmax_cost_entries`, `partners`, `vendor_buy_prices`, `selling_prices`, `selling_price_history`, `chat_session_admin_notes`, dan baris internal/draf `knowledge_base_entries` **tidak** diekspos melalui endpoint publik dan **tidak** dikirim ke OpenAI. Jalur OpenAI hanya membaca view `public_approved_knowledge_base`.
- **Aturan harga**: semua tarif awal berstatus nonaktif (`is_active = 0`), aktivasi membutuhkan `approved_by` dan `approved_at` admin, perubahan harga beli vendor tidak memengaruhi harga jual, dan tidak ada modul analisis margin maupun order.
- Helper di `src/db/admin-store.ts` disiapkan khusus untuk Tahap 7 (`/admin`) dan tidak diimpor oleh `src/index.ts` maupun `src/replies.ts`. Belum ada endpoint HTTP admin yang dibuka pada Tahap 5.

## Login admin lokal (Tahap 7.2)

Jalankan dari `workers/chatbot` dengan Node.js 24. Gunakan direktori yang sudah ada di luar checkout untuk menyimpan kredensial pengujian.

```sh
npm run d1:migrate:local
npm run admin:provision:local -- owner@example.test /direktori/pribadi
npm run admin:dev
```

Buka `http://127.0.0.1:8791/admin/login` di browser yang berjalan pada mesin yang sama. Ambil kredensial dari `credentials.json` di jalur yang dicetak skrip. Skrip membuat kata sandi acak 32 byte, menerima alamat `.test`, dan hanya menulis ke D1 lokal. Simpan file kredensial itu di luar Git.

Gerbang Worker melindungi `/admin` dan `/api/admin`. `/admin/login` menangani login, `/api/admin/session` memeriksa sesi pemilik dan `/admin/logout` mencabut sesi. Sesi berlaku delapan jam dan dicabut jika akses akun dinonaktifkan atau kredensial berubah. D1 menyimpan hash kata sandi dengan salt dan hanya hash token sesi. Login dibatasi hingga lima percobaan per klien dan 30 percobaan per lokasi Cloudflare dalam satu menit. Pembatasan ini bersifat perkiraan dan berlaku per lokasi.

`ADMIN_ORIGIN` kosong secara bawaan. Di luar alamat loopback pengujian, Worker memerlukan origin HTTPS yang cocok persis. Halaman dan endpoint admin dilayani oleh Worker. Helper data bisnis tetap internal, dan chatbot publik tetap membaca view publiknya.

## Dashboard dan percakapan (Tahap 7.3)

Setelah migrasi `0004` dan login lokal, buka `/admin`. Angka sesi baru, sesi lengkap, dan klik memakai hari kalender WIB. Angka perlu tindak lanjut mencakup sesi berstatus **Baru** atau **Perlu tindak lanjut** yang masih dalam masa retensi.

Riwayat dapat dicari menurut referensi, rute, atau barang dan difilter berdasarkan tanggal mulai sesi dalam WIB. Detail menampilkan semua pesan yang masih tersimpan. Kelengkapan dihitung dari data konsultasi, sedangkan status dan catatan tindak lanjut dikelola pemilik.

Klik WhatsApp dicatat dari tautan di panel chatbot ketika sesi pelanggan valid. Catatan klik tidak mengonfirmasi pesan terkirim dan tidak mengubah status tindak lanjut. Saat layanan pencatatan tidak tersedia, tautan WhatsApp tetap bisa dibuka. Klik sebelum migrasi tidak dapat dihitung ulang.


## Master Armada dan Mitra (Tahap 7.4A)

Setelah migrasi `0005` dan login, buka **Armada** atau **Mitra** dari navigasi admin. Kode armada terbentuk saat dibuat dan dipertahankan jika nama diubah. Granmax memakai referensi cost internal. Armada lain memakai referensi harga mitra. Status aktif armada terpisah dari validasi spesifikasi. Perubahan dimensi atau kapasitas membatalkan validasi sebelumnya kecuali admin memilih memvalidasi ulang pada penyimpanan tersebut.

Satu mitra dapat ditautkan ke beberapa armada. Nomor WhatsApp opsional. Jika valid, klik nama mitra untuk membuka chat WhatsApp secara manual. Nama, kontak, cakupan layanan, dan catatan tetap dalam area admin.

Migrasi mempertahankan tarif serta riwayat yang ada dan mengganti daftar kode armada tetap pada tabel harga beli dan jual dengan referensi ke master armada. Master tidak mengubah status aktivasi tarif atau memasukkan spesifikasi dan kontak mitra ke sumber publik chatbot.

## Harga Mitra dan Cost Granmax (Tahap 7.4B)

Jalankan migrasi lokal `0006`, lalu buka **Harga Mitra** atau **Cost Granmax** di navigasi admin. Gunakan **Revisi harga** atau **Revisi cost** untuk membuat entri baru yang terhubung ke versi sebelumnya. Versi lama tetap ada di riwayat. Untuk harga mitra baru, relasi armada harus sudah ditambahkan di **Master Mitra**. Granmax Box memakai halaman cost internal.

Filter harga mitra memakai tanggal penawaran, sedangkan filter cost memakai tanggal cost. Untuk data harga lama tanpa tanggal penawaran tersendiri, riwayat memakai tanggal mulai berlaku. Perbandingan mengelompokkan penawaran dari minimal dua mitra dengan rute searah, armada, kategori, cakupan harga, dan S&K yang sama serta berlaku pada tanggal yang dipilih. Penawaran yang tidak mencantumkan cakupan atau S&K masih tampil di riwayat.

Di **Master Mitra**, klik nama atau nomor untuk menyiapkan WhatsApp. Draf memakai harga terakhir per rute searah, armada, dan kategori dari mitra yang dipilih, termasuk tanggal penawaran, masa berlaku, serta S&K bila tersedia. Untuk draf panjang, salin teks lengkap dan tempel di WhatsApp. Tautan membuka draf untuk dikirim manual. Jika nomor belum diisi, nama mitra mengarah ke formulir edit.

## Harga Jual dan S&K (Tahap 7.4C)

Setelah migrasi `0007`, buka **Harga Jual** sebagai pemilik. Simpan harga manual sebagai draft. Lengkapi bagian **Termasuk**, **Tidak termasuk**, dan **Ketentuan layanan** sebelum menekan **Setujui dan aktifkan**. Isi bagian tersebut dengan informasi yang boleh dilihat konsumen. Revisi menyimpan nominal, S&K, periode, dan status versi sebelumnya, lalu mengembalikan tarif ke draft. Untuk mengganti rute, armada, kategori, jenis tarif, atau cakupan, buat draft terpisah. Periode bertumpang tindih untuk rute searah, armada, kategori layanan, dan jenis tarif yang sama ditolak, termasuk jika cakupan yang dicantumkan berbeda.

Panel referensi privat menampilkan maksimal 12 entri Cost Granmax atau harga mitra dari rute searah, armada, dan kategori yang dipilih. Perubahan referensi tidak memperbarui nominal harga jual. Tarif lama tanpa S&K terstruktur perlu ditinjau sebelum dipublikasikan kembali.

Chatbot mengutip harga hanya bila ada satu tarif yang cocok dengan rute searah yang dinyatakan, armada, kategori layanan, jenis tarif drop/harian, serta tanggal pengiriman. Rentang tarif harus mencakup hari ini dalam WIB dan tanggal pengiriman. Chatbot menerima tanggal ISO, atau hari ini/besok/lusa pada pesan terakhir. Jika tarif dibatasi pada cakupan tertentu, konsumen perlu menyebut cakupan yang sama, misalnya `cakupan: pusat kota`. Detail ambigu atau tidak cocok diarahkan ke admin lewat WhatsApp. Kutipan dibentuk dari view tarif publik tanpa memanggil model AI.

## Tahap 7.5 · Knowledge Base dan Pengaturan Chatbot

- `/admin/knowledge` mengelola informasi layanan, wilayah, FAQ, ketentuan umum, panduan, dan tautan spesifikasi. Simpan draft, tinjau isinya, lalu pilih **Setujui dan terbitkan**. Draft revisi mempertahankan versi publik sebelumnya sampai disetujui atau ditarik. Riwayat mencatat versi, aksi, waktu, dan admin. Spesifikasi dibaca langsung dari Master Armada dan tampil hanya jika armada masih aktif serta tervalidasi.
- `/admin/price-policy` menyimpan pedoman dan riwayat secara privat. Tarif publik tetap dikelola lewat persetujuan manual di **Harga Jual**.
- `/admin/pengaturan` mengaktifkan atau menonaktifkan chat di server. Halaman chat dan widget membaca proyeksi publik yang hanya memuat status, nama, sapaan, dan tautan WhatsApp resmi. Saat penyimpanan atau provider bermasalah, fallback tetap menuju **082117207037**.
- Sapaan dan daftar pertanyaan memiliki alur persetujuan tersendiri. Saat belum ada versi terbit, alur lama tetap digunakan. Pilihan pertanyaan mengatur apa yang ditanyakan asisten dan tidak mengubah kriteria kelengkapan laporan admin.
- Kuota wajib untuk mode OpenAI membatasi percobaan panggilan provider per hari kalender WIB secara atomik di D1. Kegagalan provider tetap dihitung sebagai percobaan. Nilai 0 atau kosong memblokir provider, dan mode mock tidak memakai kuota. API key tetap menjadi secret server.
- Retensi baru disimpan sebagai usulan tanpa mengubah masa akses sesi yang sudah berlaku. Migrasi ini tidak menambah penjadwal atau mengaktifkan penghapusan otomatis.
- Migrasi `0008` tidak memuat materi bisnis baru. Gunakan salinan teks Knowledge Base yang telah disetujui dan tinjau publikasinya di admin. Data pada `seeds/synthetic.sql` hanya untuk pengujian lokal.

## Tahap 8B — Cloudflare lokal

Gunakan Node 24 dan npm dengan kedua `package-lock.json`. Perintah ini hanya untuk lingkungan lokal. Build memakai TanStack untuk menghasilkan HTML saat build. Hanya direktori `client` berisi aset publik. Modul server, database, seed dan berkas kredensial berada di luar aset.

| Tujuan | Perintah dari root | Keluaran |
| --- | --- | --- |
| Preview tanpa pelacakan | `npm run build:cf-preview` | `dist/preview/client` + `wrangler.preview.jsonc` |
| Simulasi situs dengan SEO asli | `npm run build:cf-site` | `dist/site/client` + `wrangler.site.jsonc` |
| Build lama | `npm run build` | `.vercel/output` |

Jalankan `npm ci` dari root dan dari `workers/chatbot` sebelum build pertama. Untuk preview baru, setelah build preview, jalankan dari `workers/chatbot` dengan database lokal kosong. Direktori sementara harus di luar Git dan hanya dapat diakses operator.

```sh
private_dir=$(mktemp -d)
npm run preview:migrate
node scripts/prepare-preview.mjs "$private_dir"
node_modules/.bin/wrangler d1 execute PREVIEW_DB --config wrangler.preview.jsonc --local --persist-to .wrangler/preview --file seeds/preview.sql
node_modules/.bin/wrangler d1 execute PREVIEW_DB --config wrangler.preview.jsonc --local --persist-to .wrangler/preview --file "$private_dir/preview-owner/owner.sql"
npm run preview:dev -- --env-file "$private_dir/preview-owner/preview.env"
```

Akses lokal di `http://127.0.0.1:8796` menggunakan `/`, `/chat` dan `/admin/login`. Gunakan kredensial acak dari `preview-owner/credentials.json` melalui pengelola sandi. Pada sesi berikutnya gunakan kembali perintah terakhir dengan direktori privat yang sama. Jangan mengulang seed pada database yang sudah diisi.

- Preview memakai kunci acak 32 byte dari generator sistem. Jangan menggantinya dengan sandi buatan manusia. Verifier terikat ke ID dan revisi hash akun. Simpan `PREVIEW_KEY_VERIFIER` hanya sebagai secret Worker preview. D1 menyimpan hash PBKDF2. Verifier hilang atau salah menutup akses admin. Cabut akun lama melalui `is_enabled=0` untuk mencabut seluruh sesi sebelum rotasi. Buat kredensial baru untuk setiap lingkungan.
- Browser Cloudflare memakai cookie host-only HttpOnly, Secure, SameSite Strict. Protokol token JSON dan header di bagian Tahap 5 hanya berlaku untuk Worker lama. Mutasi cookie memerlukan origin yang tepat. Gunakan data fiktif dan cegat navigasi WhatsApp saat pengujian. Penghapusan otomatis belum diaktifkan.
- `npm test`, `npm run typecheck`, dan `npm run bench:free` berjalan lokal. Benchmark menggunakan CPU proses Node, SQLite dalam memori, dan pembatas tiruan. Hasil dapat terpengaruh kompilasi dan GC. Gunakan metrik Worker untuk memutuskan kelayakan Free setelah uji publik disetujui.
- `wrangler.preview.jsonc` memerlukan ID D1 preview baru dan origin HTTPS persis di `https://fauzi-transindo-preview.<subdomain>.workers.dev`. Worker memeriksa penanda D1, memaksa mock dan mengabaikan key provider. Hanya gunakan `seeds/preview.sql` dan akun sintetis terpisah. Jangan memasukkan file privat atau menyalin D1 pengembangan. Preview tidak memiliki rute domain utama.
- `wrangler.site.jsonc` hanya templat. Konfigurasi default mematikan rute publik, origin dan chat. Build situs ini mempertahankan GTM dan SEO produksi. Jangan gunakan untuk preview. Jika diperlukan kelak, aktifkan UI pada saat build lewat `VITE_CHAT_ENABLED=true` dan siapkan origin, DB, keamanan admin, dan mode server secara terpisah. Kedua entry Cloudflare baru menolak inference berbayar. Adaptor lama hanya boleh memilih ID KB publik, dengan verifikasi ulang di server.
- Sebelum uji publik, periksa paket, ID dan binding, migrasi 0001–0010, kuota AI nol, akun dan verifier terpisah, nol tarif aktif, serta konfigurasi privasi dan penutupan preview. Setelah persetujuan deployment, ukur CPU, galat 1102, penggunaan D1, serta ketiadaan GTM/Ads di jaringan. Jika terjadi masalah, tutup akses preview dan cabut akun. Pertahankan Vercel dan DNS. Jangan menjalankan tindakan remote tanpa persetujuan.

### Akses penguji untuk preview workers.dev

Preview workers.dev meminta kredensial HTTP Basic khusus penguji sebelum mengirim HTML, aset statis atau API. Dashboard tetap meminta kredensial admin terpisah. Gunakan kata sandi acak 32 byte dan simpan hanya SHA-256 dari header Authorization lengkap sebagai Worker secret `PREVIEW_ACCESS_VERIFIER`. Jangan meneruskan kredensial ke binding aset atau membagikan keduanya melalui chat. Rotasi secret untuk mencabut akses penguji. Pada loopback lokal, gerbang ini aktif bila verifier diatur.

Konfigurasi preview memakai `run_worker_first: true` agar gerbang berlaku pada semua aset. Setiap permintaan preview melewati Worker dan ikut memakai kuota request Free. Konfigurasi situs utama tetap menggunakan perutean aset langsung.

Untuk uji deployment, periksa respons 401 tanpa kredensial pada HTML, aset dan API. Dengan kredensial penguji, pastikan HTML dan aset mengandung header noindex dan halaman admin masih memerlukan login sendiri. Ukur CPU dan request Worker preview di Analytics setelah pengujian.
