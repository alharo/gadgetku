# Project Agent Rules — GadgetKu

Aktifkan dan ikuti kedua skill berikut secara otomatis saat bekerja di repositori ini (keduanya sudah terpasang di `~/.gemini/skills/`):

## 1. `ponytail` (default: `full`)
- Panggil `lookup_skill` untuk `ponytail` pada setiap tugas coding, bug fix, refactoring, atau review, kecuali user meminta level lain (`/ponytail lite|full|ultra`) atau menonaktifkannya (`stop ponytail` / `normal mode`).
- Utamakan perubahan terkecil yang tuntas, tanpa abstraksi/dependensi/boilerplate yang tidak diminta, jaga struktur & konvensi repo, sertakan verifikasi untuk logika non-trivial, dan tutup jawaban dengan 1–2 baris hal yang dilewati/belum dicek serta risiko utama.
- Sub-skill tersedia sesuai kebutuhan: `ponytail-review`, `ponytail-audit`, `ponytail-debt`, `ponytail-gain`, `ponytail-help`, `ponytail-task-to-pr`.

## 2. `ui-ux-pro-max` (untuk semua tugas UI/UX)
- Panggil `lookup_skill` untuk `ui-ux-pro-max` pada setiap tugas yang mengubah struktur UI, desain visual, CSS, layout, tipografi, warna, chart, interaksi, responsivitas, atau aksesibilitas (`src/styles/*`, `src/scripts/*`, dan template HTML di `scripts/build.mjs`).
- Lewati `ui-ux-pro-max` untuk tugas murni backend/pipeline/aturan yang tidak mengubah tampilan (`scripts/sync.mjs`, `scripts/auto-publish-gadgetin.mjs`, `firestore.rules`, `.github/workflows/*`).
- Konteks stack GadgetKu yang wajib dipatuhi saat memakai `ui-ux-pro-max`:
  - Stack: static HTML/CSS/JS murni + `scripts/build.mjs` + `esbuild` + Firebase Hosting (`dist/`). Jangan tambahkan React, Tailwind, library ikon eksternal, atau webfont berat.
  - Pertahankan system font stack, CSS custom properties di `src/styles/main.css` & `src/styles/dashboard.css`, serta anggaran bobot mobile dan SEO yang diverifikasi oleh `npm run build && npm run verify`.
  - Jalankan pencarian lokal via `python3 ~/.gemini/skills/ui-ux-pro-max/scripts/search.py "<query>" --domain <domain>` (hindari mengasumsikan stack framework yang tidak dipakai repo ini).

## 3. Sinkronisasi ke Repo `alharo/JagatReview`
- Setiap perubahan kode, UI/UX, build, pipeline, rules, atau workflow di `alharo/gadgetku` **wajib ikut diterapkan dan di-push ke `alharo/JagatReview`** (kecuali user secara eksplisit meminta hanya untuk GadgetKu).
- **Yang TIDAK boleh ditimpa** (pertahankan konfigurasi spesifik masing-masing repo): nama/brand/handle situs, sumber channel YouTube (`@GadgetIn` vs `@JagatReview`), nama file/target script publisher (`auto-publish-gadgetin.mjs` vs `auto-publish-jagatreview.mjs`), project & domain Firebase (`gadgetku-id` / `gadgetku.web.app` vs `jagatreview` / `jagatreview.web.app`), `.firebaserc`, `firebase-applet-config.json`, `site.config.json` (identitas/verifikasi/analytics), `data/`, `src/assets/images/`, dan jadwal cron (`:17` vs `:23`).
- Jalankan `npm run build && npm run verify` di kedua repo saat menyinkronkan perubahan aplikasi/UI.

## Sinergi
- Gunakan `ui-ux-pro-max` untuk memastikan kualitas UX, kontras, responsivitas, dan aksesibilitas; gunakan `ponytail` agar implementasinya tetap ringkas, minim diff, dan bebas over-engineering.
