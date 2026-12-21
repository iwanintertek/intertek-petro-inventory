# CLAUDE.md — panduan untuk Claude saat mengerjakan proyek ini

## Tentang proyek
Intertek Petro Inventory: aplikasi inventory laboratorium (bahan kimia, consumable, alat). Area penyimpanan bawaan (dibuat saat
database kosong): Gudang Gedung J, Lemari Justrite Water Merah, Lemari Justrite Water Kuning, Lemari Justrite Mercury.
Admin bisa menambah / mengubah / mengurutkan / menonaktifkan lokasi lewat menu "Lokasi Penyimpanan" (`#/areas`).
Lokasi hanya bisa dinonaktifkan bila stoknya 0, dan hanya bisa dihapus bila belum pernah punya transaksi.
Pengguna adalah staf lab di Indonesia — **semua teks antarmuka & pesan error dalam Bahasa Indonesia**.

## Stack
- Node.js ≥ 20, Express 5, SQLite via `better-sqlite3` (sinkron), `bcryptjs`, `nodemailer` (opsional).
- Front-end: HTML + CSS + JavaScript biasa (tanpa framework, tanpa build step). Library browser
  (Chart.js, html5-qrcode, JsBarcode) disajikan dari `node_modules` lewat route `/vendor/*` di `server/index.js`.
- Jalankan: `npm run dev` (port dari `.env`, default 3000). Data contoh: `npm run seed:demo`.

## Arsitektur
- `server/db.js` — skema tabel (areas, items, stock, transactions, users, sessions, notifications). Perubahan skema:
  tambahkan `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE` yang aman dijalankan berulang (belum ada sistem migrasi).
- `server/inventory.js` — SEMUA logika bisnis (status stok, transaksi, anomali, kedaluwarsa, dashboard). Endpoint di
  `server/index.js` sebaiknya tipis dan memanggil fungsi di sini.
- Stok disimpan per (barang, area) di tabel `stock`; setiap perubahan stok WAJIB lewat `recordTransaction()` agar
  riwayat & notifikasi konsisten. Jangan update tabel `stock` langsung.
- `min_stock` adalah buffer untuk TOTAL stok barang di semua area.
- Status stok: `critical` (≤50% min), `low` (<min), `near` (<125% min), `safe`.
- Anomali: pemakaian hari ini > `ANOMALY_FACTOR` × rata-rata harian 14 hari (butuh ≥3 hari riwayat).
- Dokumen SDS/COA per jenis barang: kolom `sds_*`/`coa_*` di `items`, file lewat `server/storage.js`
  (S3/RustFS bila `S3_ENDPOINT` diisi, jika tidak disk `data/files/`). Upload/hapus = admin; buka/unduh = semua user.
- Notifikasi lewat `createNotification()` di `server/notify.js` (punya `dedupeKey` agar tidak spam).
- Auth: token Bearer di tabel `sessions`; peran `admin` dan `staff`. Penyesuaian stok (ADJ), edit barang, kelola user = admin.

## Front-end
- `public/js/common.js` berisi helper bersama: `api()`, `esc()` (WAJIB dipakai untuk setiap data yang masuk ke HTML),
  `scanBarcode()`, `openModal()`, `toast()`, `itemFormHtml()`.
- `public/js/admin.js` — router hash (`#/dashboard`, `#/stock`, `#/in`, `#/out`, `#/items`, `#/min`, `#/areas`, `#/users`).
- `public/js/mobile.js` — versi HP, layar: home, tx, reg, stock, notif, done.
- Tema warna di `public/css/style.css` (`--navy #282F44`, `--gold #E6AF2E`, `--yellow #F5D061`, `--bg #ECECEC`).
  Merah hanya untuk status Kritis, biru untuk barang masuk / info.
- Tombol & target sentuh minimal 44px (dipakai di HP dengan sarung tangan lab).

## Kebiasaan
- Jaga agar tetap tanpa build step dan tanpa framework kecuali pengguna meminta.
- Setelah mengubah logika, uji cepat dengan `curl` ke API atau buka di browser.
- Jangan commit `.env` atau folder `data/`.
