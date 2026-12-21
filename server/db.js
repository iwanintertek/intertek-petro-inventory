// Koneksi database SQLite + skema tabel.
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, '..', 'data', 'inventory.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS areas (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  code    TEXT UNIQUE NOT NULL,
  name    TEXT NOT NULL,
  short   TEXT NOT NULL,
  color   TEXT NOT NULL DEFAULT '#282F44',
  sort    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS items (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  code            TEXT UNIQUE NOT NULL,          -- isi barcode
  name            TEXT NOT NULL,
  category        TEXT,
  unit            TEXT NOT NULL DEFAULT 'Pcs',
  cas             TEXT,
  hazard          TEXT,
  default_area_id INTEGER REFERENCES areas(id),
  min_stock       REAL NOT NULL DEFAULT 0,       -- stok buffer (total semua area)
  notes           TEXT,
  active          INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS stock (
  item_id INTEGER NOT NULL REFERENCES items(id),
  area_id INTEGER NOT NULL REFERENCES areas(id),
  qty     REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (item_id, area_id)
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT UNIQUE NOT NULL,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin','staff')),
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  type       TEXT NOT NULL CHECK (type IN ('IN','OUT','ADJ')),
  item_id    INTEGER NOT NULL REFERENCES items(id),
  area_id    INTEGER NOT NULL REFERENCES areas(id),
  qty        REAL NOT NULL,
  batch      TEXT,
  expiry     TEXT,          -- YYYY-MM-DD
  purpose    TEXT,          -- keperluan / metode uji (barang keluar)
  reference  TEXT,          -- no. PO / supplier (barang masuk)
  note       TEXT,
  user_id    INTEGER REFERENCES users(id),
  user_name  TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_tx_created ON transactions(created_at);
CREATE INDEX IF NOT EXISTS idx_tx_item ON transactions(item_id, created_at);

CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  level      TEXT NOT NULL CHECK (level IN ('critical','warning','info')),
  kind       TEXT NOT NULL,  -- low_stock | anomaly | expiry
  message    TEXT NOT NULL,
  item_id    INTEGER REFERENCES items(id),
  area_id    INTEGER REFERENCES areas(id),
  dedupe_key TEXT,
  is_read    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_notif_dedupe ON notifications(dedupe_key, is_read);
`);

// --- Migrasi aman (boleh dijalankan berulang): kolom dokumen SDS & COA per jenis barang ---
{
  const cols = new Set(db.prepare('PRAGMA table_info(items)').all().map((c) => c.name));
  for (const kind of ['sds', 'coa']) {
    for (const [suffix, type] of [['key', 'TEXT'], ['name', 'TEXT'], ['type', 'TEXT'], ['uploaded_at', 'TEXT']]) {
      const col = `${kind}_${suffix}`;
      if (!cols.has(col)) db.exec(`ALTER TABLE items ADD COLUMN ${col} ${type}`);
    }
  }
}
{
  const cols = new Set(db.prepare('PRAGMA table_info(areas)').all().map((c) => c.name));
  if (!cols.has('active')) db.exec('ALTER TABLE areas ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
}

// --- Data awal: 4 area penyimpanan (bawaan) + akun admin ---
const AREAS = [
  { code: 'GJ', name: 'Gudang Gedung J', short: 'Gudang J', color: '#5A6178', sort: 1 },
  { code: 'JWM', name: 'Lemari Justrite Water Merah', short: 'Justrite Merah', color: '#D92D20', sort: 2 },
  { code: 'JWK', name: 'Lemari Justrite Water Kuning', short: 'Justrite Kuning', color: '#F5D061', sort: 3 },
  { code: 'JHG', name: 'Lemari Justrite Mercury', short: 'Justrite Mercury', color: '#98A2B3', sort: 4 }
];

const insertArea = db.prepare(
  'INSERT OR IGNORE INTO areas (code, name, short, color, sort) VALUES (@code, @name, @short, @color, @sort)'
);
// Hanya saat database masih kosong: setelah itu lokasi dikelola admin dari menu "Lokasi Penyimpanan".
if (db.prepare('SELECT COUNT(*) AS n FROM areas').get().n === 0) for (const a of AREAS) insertArea.run(a);

const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
if (userCount === 0) {
  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || 'admin123';
  db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(username, process.env.ADMIN_NAME || 'Admin Lab', bcrypt.hashSync(password, 10), 'admin');
  console.log(`[db] Akun admin dibuat: ${username} (segera ganti passwordnya)`);
}

module.exports = db;
