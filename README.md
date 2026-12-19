# Intertek Petro Inventory

Aplikasi inventory laboratorium untuk 4 area penyimpanan:

1. Gudang Gedung J
2. Lemari Justrite Water Merah
3. Lemari Justrite Water Kuning
4. Lemari Justrite Mercury

## Fitur

| Halaman (web admin) | Isi |
|---|---|
| **Dashboard** | KPI, kartu 4 area, **grafik penggunaan harian 14 hari** (filter per area / per barang) dengan **penanda anomali**, daftar "Perlu perhatian", barang paling sering dipakai, transaksi terakhir |
| **Stok per Lemari** | Tab per area, status stok, kedaluwarsa terdekat, export CSV, cetak label barcode, stock opname (admin) |
| **Barang Masuk** | Scan barcode (kamera / scanner USB) → jumlah, area, batch, kedaluwarsa, no. PO |
| **Barang Keluar** | Scan barcode → jumlah, area, keperluan/metode uji. Stok tidak bisa minus |
| **Database Jenis Barang** | Master data: barcode, nama, kategori, CAS, satuan, lokasi default, kelas bahaya, stok minimum. Registrasi & edit |
| **Stok Minimum** | Daftar barang di bawah buffer, saran jumlah order, export daftar order |
| **Pengguna** (admin) | Tambah pengguna, reset password, nonaktifkan |

**Versi HP** (`/m`): tombol besar Barang Masuk / Barang Keluar / Registrasi Barang Baru, scan pakai kamera HP, cek stok, notifikasi. Bisa di-"Add to Home Screen" seperti aplikasi.

**Notifikasi** otomatis untuk:
- stok di bawah minimum (Kritis = ≤ 50% minimum, atau Di bawah min.)
- anomali pemakaian (pemakaian hari ini > 1,8× rata-rata harian 14 hari terakhir — angka bisa diubah di `.env`)
- barang yang akan / sudah kedaluwarsa

Notifikasi muncul di ikon lonceng (web & HP), sebagai notifikasi browser, dan **email** jika SMTP diisi di `.env`.

---

## 1. Persiapan (sekali saja)

1. Instal **Node.js versi LTS** (20 atau lebih baru): https://nodejs.org
2. Buka folder ini di **VS Code** (File → Open Folder).
3. Buka terminal di VS Code (**Terminal → New Terminal**), lalu jalankan:

```bash
npm install
cp .env.example .env        # Windows (PowerShell): copy .env.example .env
```

4. Buka file `.env` dan **ganti `ADMIN_PASSWORD`**.

## 2. Menjalankan

```bash
npm run seed:demo   # OPSIONAL: isi data contoh supaya grafik langsung terlihat
npm run dev         # jalankan server (otomatis restart saat file diubah)
```

Lalu buka:
- Web admin: http://localhost:3000
- Versi HP: http://localhost:3000/m

Login dengan username/password admin dari `.env` (default `admin` / `admin123`).

> Ingin mulai dari database kosong (hapus data contoh)? Matikan server, hapus folder `data/`, lalu jalankan lagi.

## 3. Mencoba dari HP

- HP dan laptop harus di **WiFi yang sama**. Saat server jalan, terminal menampilkan alamat seperti `http://192.168.1.10:3000` → buka `/m` di HP.
- **Kamera untuk scan barcode hanya bisa dibuka lewat HTTPS** (atau localhost). Lewat alamat `http://192.168.x.x` kamera akan diblokir browser — input manual tetap bisa.
  Untuk mencoba kamera, pakai tunnel HTTPS gratis, misalnya Cloudflare Tunnel:
  ```bash
  npx cloudflared tunnel --url http://localhost:3000
  ```
  lalu buka alamat `https://....trycloudflare.com/m` yang muncul di HP.

## 4. Scanner barcode

- **Scanner USB / Bluetooth** bekerja seperti keyboard: klik kolom "Barcode / kode barang" lalu tembak barcode → otomatis Enter.
- **Kamera HP / laptop**: tombol "Scan dengan kamera". Mendukung barcode 1D (Code128, EAN, dll.) dan QR.
- Barang baru otomatis diberi kode `IPI-0001`, `IPI-0002`, … jika kolom barcode dikosongkan. Kalau kemasan sudah punya barcode pabrik, scan saja barcode itu saat registrasi.
- **Cetak label**: menu Database Jenis Barang / Stok per Lemari → "Cetak label barcode" (ukuran label 62 mm, cocok untuk printer label atau kertas A4 lalu digunting).

## 5. Membuat online (deploy)

Aplikasi ini satu server Node.js + satu file database SQLite, jadi bisa dijalankan di:

- **Server/PC kantor** yang selalu menyala (paling sederhana untuk jaringan internal). Pasang HTTPS (misalnya lewat Nginx/Caddy) agar kamera HP bisa dipakai.
- **VPS** (mis. DigitalOcean, Biznet Gio, IDCloudHost) dengan Caddy sebagai HTTPS otomatis, dan `pm2` untuk menjaga server tetap jalan:
  ```bash
  npm install -g pm2
  pm2 start server/index.js --name ipi-inventory
  pm2 save
  ```
- **Railway / Render / Fly.io**: pastikan memakai **persistent volume/disk** dan set `DB_PATH` ke folder di volume itu, supaya database tidak hilang saat deploy ulang.

**Backup**: cukup salin file `data/inventory.db` (lakukan rutin, misalnya harian).

> Sebelum dipakai online: ganti password admin, buat akun per orang di menu **Pengguna**, dan pastikan memakai HTTPS. Cek juga kebijakan IT kantor Anda tentang aplikasi yang diakses dari internet.

## 6. Notifikasi email (opsional)

Isi di `.env`, contoh Gmail (pakai *App Password*, bukan password biasa):

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=lab.anda@gmail.com
SMTP_PASS=xxxx xxxx xxxx xxxx
SMTP_FROM="Intertek Petro Inventory <lab.anda@gmail.com>"
NOTIFY_EMAILS=supervisor@contoh.com,purchasing@contoh.com
```

Ide pengembangan berikutnya: notifikasi WhatsApp (mis. lewat layanan WhatsApp Business API / gateway lokal) — tambahkan di `server/notify.js`.

## 7. Struktur folder

```
server/
  index.js        # server Express + semua endpoint API (/api/...)
  db.js           # koneksi SQLite + skema tabel + data awal 4 area & akun admin
  inventory.js    # logika: status stok, transaksi, anomali, kedaluwarsa, dashboard
  notify.js       # notifikasi di aplikasi + email
  auth.js         # login, sesi, peran (admin/staff)
  seed-demo.js    # data contoh
  add-user.js     # tambah pengguna dari terminal
public/
  index.html      # web admin
  m/index.html    # versi HP
  label.html      # cetak label barcode
  js/common.js    # fungsi bersama (API, scanner kamera, notifikasi, form barang)
  js/admin.js     # halaman-halaman web admin
  js/mobile.js    # halaman-halaman versi HP
  css/style.css   # tema warna (#282F44, #E6AF2E, #F5D061, #ECECEC)
  css/mobile.css
data/inventory.db # database (dibuat otomatis, jangan di-commit)
```

## 8. Ringkasan API

Semua endpoint (kecuali login) butuh header `Authorization: Bearer <token>`.

| Method | Endpoint | Keterangan |
|---|---|---|
| POST | `/api/login` | `{username, password}` → `{token, user}` |
| GET | `/api/areas` | 4 area + jumlah barang |
| GET | `/api/items?q=` | daftar barang + total stok + status |
| GET | `/api/items/code/:barcode` | cari barang dari barcode |
| POST | `/api/items` | registrasi barang (opsional `initial_qty`) |
| PUT | `/api/items/:id` | edit barang (admin) |
| GET | `/api/stock?area_id=` | stok per area |
| GET | `/api/min-stock` | daftar stok minimum |
| GET/POST | `/api/transactions` | riwayat / catat transaksi `{type: IN\|OUT\|ADJ, code, qty, area_id, ...}` |
| GET | `/api/dashboard?area_id=&item_id=` | data dashboard |
| GET | `/api/notifications` | notifikasi |
| GET | `/api/export/stock.csv`, `/transactions.csv`, `/min-stock.csv` | export (buka di Excel) |

## Deploy production (Dokploy)

- Project Dokploy: `intertek-petro-inventory` (environment `production`), domain https://petchemocm-inventory.vectorsync.web.id
  (domain lama https://inventory.vector-intertek.web.id di-redirect 301 ke domain baru, path & query ikut —
  lewat env `PUBLIC_HOST` / `OLD_HOSTS` di aplikasi; domain lama tetap terdaftar di Dokploy agar sertifikat HTTPS-nya tetap aktif)
- Aplikasi `inventory-web`: build dari `Dockerfile`, sumber repo GitHub ini (branch `main`, via SSH deploy key).
  Database SQLite disimpan di volume `ipi-data` → `/app/data`.
- Compose `rustfs`: object storage S3-compatible dari `deploy/rustfs.compose.yml`
  (API S3 port 9010, konsol web port 9011 di `/rustfs/console/`, bucket `inventory-media`).
  Dari dalam aplikasi, RustFS dicapai di `http://ipi-rustfs:9000` (env `S3_*` sudah terpasang).
- Compose `adminer`: Adminer dari `deploy/adminer.compose.yml` (port 9012), membuka file SQLite produksi
  di volume `ipi-data`. Login: System **SQLite**, Database `/data/inventory.db`, password dari env compose.
  Gunakan untuk MELIHAT data — perubahan stok tetap wajib lewat aplikasi (`recordTransaction`).
- Kredensial (API key Dokploy, password admin, key RustFS) hanya ada di `.env` lokal & env Dokploy — jangan di-commit.
- Auto-deploy: setiap push ke `main` memicu deploy otomatis lewat webhook GitHub → Dokploy. Deploy manual tetap bisa lewat tombol **Deploy** di Dokploy.
