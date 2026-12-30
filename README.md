# GadgetKu (`gadgetku.web.app`)

Situs rangkuman **review gadget terbaru** bergaya ringkas, padat, dan ringan di HP (*WebP* terkompresi, *system font*, pipeline **Pola 1** otomatis ke Firebase Hosting, dilengkapi **Admin Dashboard** & **Auto-Publisher YouTube GadgetIn tiap 1 jam**).

> **Catatan independen:** GadgetKu bukan situs resmi channel YouTube GadgetIn. Seluruh artikel diringkas ulang secara orisinal dengan mencantumkan tautan referensi video publiknya.

## Perintah Lokal

```bash
npm run sync -- --source=csv   # Validasi & konversi CSV + overlay Firestore -> data/articles.json
npm run auto-article -- --dry-run --count=10  # Uji pemilihan hingga 10 video review berikutnya dari YouTube GadgetIn
npm run build                  # Build halaman statis + review-view.html + scheduler-status.json
npm run verify                 # Uji kepatuhan Shopee, SEO & anggaran bobot mobile
npm run deploy                 # Build, verify, & deploy ke gadgetku.web.app
```

## Setup GitHub Actions (Auto-Publish 10 Artikel / Jam)

Workflow `.github/workflows/hourly-gadgetin.yml` berjalan **setiap 1 jam (`0 * * * *`)** untuk:
1. Mengecek video baru (RSS) dan mengindeks antrean channel `@GadgetIn` (`data/channel-queue.json`).
2. Otomatis melewati video non-review (vlog/pengumuman) dan produk terlarang Shopee (KW/replika/vape).
3. Membuat **hingga 10 artikel baru** sekaligus (bisa diatur `1–25` via input `count` saat *Run workflow* manual atau flag `--count=N` di CLI) + mengonversi thumbnail YouTube ke WebP `800x450` (memakai Gemini `gemini-helium` bila `GEMINI_API_KEY` diset, atau generator deterministik bila kosong).
4. Melakukan `sync` (termasuk edit/artikel manual dari Dashboard Firestore), `build`, `verify`, commit `[skip ci]`, dan deploy ke `https://gadgetku.web.app`.

Tambahkan **Repository Secrets** di **Settings &rarr; Secrets and variables &rarr; Actions**:
- **`FIREBASE_TOKEN`** *(wajib untuk deploy otomatis)* — token CI Firebase Anda.
- **`GEMINI_API_KEY`** *(opsional)* — agar artikel otomatis diringkas oleh Gemini (`gemini-helium`).
- **`GOOGLE_SHEET_CSV_URL`** *(opsional)* — jika ingin sinkronisasi link Shopee dari Google Sheets.
- **`SHOPEE_AFFILIATE_ID`** *(opsional)* — ID angka akun Shopee Affiliate Indonesia untuk fallback env (disarankan cukup isi sekali dari Dashboard **Kelola &rarr; Situs**).
- **`SHOPEE_APP_ID`** & **`SHOPEE_APP_SECRET`** *(opsional)* — jika akun sudah punya akses Shopee Affiliate Open API.

## Menghubungkan Shopee Affiliate Otomatis (`an_redir`)

1. Buka `https://gadgetku.web.app/dashboard` &rarr; **Kelola** &rarr; **Situs**.
2. Isi kolom **Shopee Affiliate ID (Angka)** dari portal `https://affiliate.shopee.co.id`, lalu klik **Simpan Pengaturan**.
3. Semua tautan pencarian `shopee.co.id` (artikel lama, artikel manual, maupun artikel otomatis per jam) otomatis dibungkus ke format resmi `https://s.shopee.co.id/an_redir?origin_link=...&affiliate_id=...&sub_id=...`. Shortlink manual `s.shopee.co.id/...`, `shope.ee`, dan `shp.ee` tidak akan ditimpa.

## Admin Dashboard (`/dashboard`)

Akses melalui tautan **Login** di footer situs (khusus akun Google admin `alh4ro@gmail.com`):
- **Statistik (1 layar + detail):** KPI `Views`, `Clicks`, `CTR`, `Sessions`, grafik `Tren`, `Top Artikel` (dengan hyperlink & `more...` ke detail statistik artikel yang dapat diurutkan/dicari), serta `Perangkat` (link `Detail` untuk statistik perangkat, negara/wilayah, OS, browser, referrer, kategori, aktivitas per jam WIB, bahasa, zona waktu, dan resolusi layar).
- **Kelola:**
  - **Tulis:** buat & posting artikel review manual (termasuk *Ambil Info* dari URL YouTube).
  - **Artikel:** cari, edit cepat link `s.shopee.co.id/...`, buka, atau hapus/sembunyikan artikel.
  - **Auto:** pantau antrean channel GadgetIn, atur jumlah artikel otomatis per jam (`1–25`), toggle jeda/aktifkan scheduler & filter non-review, serta jalankan cron manual 1-klik (memakai Fine-Grained GitHub Token lokal di browser dengan izin `Actions: Read and write` khusus repo `alharo/gadgetku`).
  - **Situs:** atur **Shopee Affiliate ID**, default prefix `sub_id`, **Title web** (judul utama beranda), subjudul beranda, notice bar, **teks footer** (tagline bawah), disclosure footer, banner promo, export CSV (lengkap dengan data perangkat/geo), dan reset statistik.

## SEO & Kesiapan AI Search

Build otomatis (`npm run build`) menghasilkan artefak penemuan mesin pencari & AI:
- **Halaman Kategori Statis:** `/kategori/flagship`, `/kategori/lipat-unik`, `/kategori/midrange`, `/kategori/budget`, `/kategori/aksesoris` dengan `CollectionPage` + `ItemList` + `BreadcrumbList`.
- **Rich Results & GEO per Review:** `Article`, `Product` (`worstRating: 1`, `positiveNotes`, `negativeNotes`), `FAQPage` (selaras dengan blok *Pertanyaan Cepat*), `BreadcrumbList` 3 level, serta `<time datetime="...">`.
- **Discovery Files:** `/sitemap.xml` (dengan Image Sitemap), `/robots.txt` (izin crawler pencarian & AI serta `Disallow` pada `/dashboard` & `/review-view`), `/rss.xml` (RSS 2.0 terbaru), `/llms.txt`, dan `/llms-full.txt`.
- **Verifikasi Google Search Console (opsional):** isi `googleSiteVerification` di `site.config.json` atau set env `GOOGLE_SITE_VERIFICATION` saat build.

