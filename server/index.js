// Server utama Intertek Petro Inventory.
require('dotenv').config({ quiet: true });
const path = require('path');
const os = require('os');
const express = require('express');

const db = require('./db');
const inv = require('./inventory');
const auth = require('./auth');

const app = express();

// Redirect 301 dari domain lama ke domain utama (path & query ikut).
// PUBLIC_HOST = domain utama, OLD_HOSTS = daftar domain lama dipisah koma.
const PUBLIC_HOST = (process.env.PUBLIC_HOST || '').trim().toLowerCase();
const OLD_HOSTS = new Set((process.env.OLD_HOSTS || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean));
if (PUBLIC_HOST && OLD_HOSTS.size) {
  app.use((req, res, next) => {
    const host = (req.headers.host || '').split(':')[0].toLowerCase();
    if (!OLD_HOSTS.has(host)) return next();
    res.redirect(301, `https://${PUBLIC_HOST}${req.originalUrl}`);
  });
}

// Konektor Command Center (aktif bila HUB_KEY diisi). Dipasang sebelum express.json karena butuh body mentah untuk HMAC.
app.use('/hub-api', require('./hub-api'));

app.use(express.json({ limit: '1mb' }));
// Halaman HTML: tambahkan ?v=<versi> ke JS/CSS lokal agar browser & Cloudflare mengambil file baru setiap deploy.
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const ASSET_VERSION = Date.now().toString(36);
const HTML_PAGES = { '/': 'index.html', '/index.html': 'index.html', '/m': 'm/index.html', '/m/': 'm/index.html', '/m/index.html': 'm/index.html', '/label.html': 'label.html' };
const htmlCache = {};
app.get(Object.keys(HTML_PAGES), (req, res) => {
  if (req.path === '/m') return res.redirect(301, '/m/');
  const file = HTML_PAGES[req.path];
  htmlCache[file] ??= require('fs').readFileSync(path.join(PUBLIC_DIR, file), 'utf8')
    .replace(/((?:src|href)="\/(?:js|css)\/[^"?]+\.(?:js|css))"/g, `$1?v=${ASSET_VERSION}"`);
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(htmlCache[file]);
});
app.use(express.static(PUBLIC_DIR));

// Health check untuk Docker / Dokploy
app.get('/health', (req, res) => res.json({ ok: true }));

// Library front-end disajikan dari node_modules (tidak bergantung CDN, aman untuk jaringan internal lab)
const VENDOR = {
  'chart.umd.min.js': 'chart.js/dist/chart.umd.min.js',
  'html5-qrcode.min.js': 'html5-qrcode/html5-qrcode.min.js',
  'JsBarcode.all.min.js': 'jsbarcode/dist/JsBarcode.all.min.js'
};
app.get('/vendor/:file', (req, res, next) => {
  const rel = VENDOR[req.params.file];
  if (!rel) return next();
  res.sendFile(path.join(__dirname, '..', 'node_modules', rel), { maxAge: '7d' });
});

const api = express.Router();

// ---------- Auth ----------
api.post('/login', (req, res) => {
  const result = auth.login(req.body.username, req.body.password);
  if (!result) return res.status(401).json({ error: 'Username atau password salah.' });
  res.json(result);
});

api.use(auth.requireAuth);

api.post('/logout', (req, res) => { auth.logout(req.token); res.json({ ok: true }); });
api.get('/me', (req, res) => res.json(req.user));
api.post('/me/password', (req, res) => { auth.changePassword(req.user.id, req.body.password); res.json({ ok: true }); });

// ---------- Area ----------
api.get('/areas', (req, res) => res.json(inv.listAreas()));
api.get('/areas/manage', auth.requireAdmin, (req, res) => res.json(inv.listAreasAdmin()));
api.post('/areas', auth.requireAdmin, (req, res) => res.status(201).json(inv.createArea(req.body)));
api.put('/areas/:id', auth.requireAdmin, (req, res) => res.json(inv.updateArea(req.params.id, req.body)));
api.post('/areas/:id/move', auth.requireAdmin, (req, res) => res.json(inv.moveArea(req.params.id, Number(req.body.dir))));
api.delete('/areas/:id', auth.requireAdmin, (req, res) => { inv.deleteArea(req.params.id); res.json({ ok: true }); });

// ---------- Barang (database jenis barang) ----------
api.get('/items', (req, res) => res.json(inv.listItems({ q: req.query.q, includeInactive: req.query.all === '1' })));
api.get('/items/code/:code', (req, res) => {
  const it = inv.getItemByCode(req.params.code);
  if (!it) return res.status(404).json({ error: `Barcode "${req.params.code}" belum terdaftar.` });
  res.json(it);
});
api.get('/items/next-code', (req, res) => res.json({ code: nextItemCode() }));
api.get('/items/:id', (req, res) => {
  const it = inv.getItem(req.params.id);
  if (!it) return res.status(404).json({ error: 'Barang tidak ditemukan.' });
  res.json(it);
});

api.post('/items', (req, res) => {
  const b = req.body;
  if (!b.name || !String(b.name).trim()) throw inv.httpError(400, 'Nama barang wajib diisi.');
  const code = String(b.code || '').trim() || nextItemCode();
  if (db.prepare('SELECT 1 FROM items WHERE code = ? COLLATE NOCASE').get(code)) throw inv.httpError(400, `Barcode ${code} sudah dipakai barang lain.`);
  const info = db.prepare(`
    INSERT INTO items (code, name, category, unit, cas, hazard, default_area_id, min_stock, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(code, String(b.name).trim(), b.category || null, b.unit || 'Pcs', b.cas || null, b.hazard || null,
      b.default_area_id || null, Number(b.min_stock) || 0, b.notes || null);
  const id = info.lastInsertRowid;
  // Stok awal (opsional) dicatat sebagai barang masuk
  if (Number(b.initial_qty) > 0) {
    inv.recordTransaction({ type: 'IN', item_id: id, area_id: b.default_area_id, qty: b.initial_qty, note: 'Stok awal saat registrasi', batch: b.batch, expiry: b.expiry }, req.user);
  }
  res.status(201).json(inv.getItem(id));
});

api.put('/items/:id', auth.requireAdmin, (req, res) => {
  const it = inv.getItem(req.params.id);
  if (!it) throw inv.httpError(404, 'Barang tidak ditemukan.');
  const b = { ...it, ...req.body };
  if (b.code !== it.code && db.prepare('SELECT 1 FROM items WHERE code = ? COLLATE NOCASE AND id <> ?').get(b.code, it.id)) {
    throw inv.httpError(400, `Barcode ${b.code} sudah dipakai barang lain.`);
  }
  db.prepare(`
    UPDATE items SET code=?, name=?, category=?, unit=?, cas=?, hazard=?, default_area_id=?, min_stock=?, notes=?, active=?
    WHERE id=?`)
    .run(String(b.code).trim(), String(b.name).trim(), b.category || null, b.unit || 'Pcs', b.cas || null, b.hazard || null,
      b.default_area_id || null, Number(b.min_stock) || 0, b.notes || null, b.active ? 1 : 0, it.id);
  res.json(inv.getItem(it.id));
});

// ---------- Dokumen SDS / COA ----------
// Upload: body = isi file mentah, Content-Type = jenis file, header X-Filename = nama file (encodeURIComponent).
api.put('/items/:id/docs/:kind', auth.requireAdmin, express.raw({ type: () => true, limit: inv.DOC_MAX_BYTES }), async (req, res) => {
  let filename = '';
  try { filename = decodeURIComponent(req.get('x-filename') || ''); } catch { /* abaikan */ }
  res.json(await inv.saveItemDoc(req.params.id, req.params.kind, {
    buffer: Buffer.isBuffer(req.body) ? req.body : null, contentType: req.get('content-type'), filename
  }));
});
api.delete('/items/:id/docs/:kind', auth.requireAdmin, async (req, res) => {
  res.json(await inv.deleteItemDoc(req.params.id, req.params.kind));
});
// Buka (inline) atau unduh (?download=1). Token boleh lewat ?token= agar bisa dibuka sebagai link biasa.
api.get('/items/:id/docs/:kind', async (req, res) => {
  const doc = await inv.readItemDoc(req.params.id, req.params.kind);
  const ascii = doc.name.replace(/[^\x20-\x7E]/g, '_');
  res.setHeader('Content-Type', doc.type);
  res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(doc.name)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(doc.buffer);
});

// ---------- Stok ----------
api.get('/stock', (req, res) => res.json(inv.stockByArea(req.query.area_id ? Number(req.query.area_id) : null)));
api.get('/min-stock', (req, res) => res.json(inv.minStockList()));

// ---------- Transaksi (barang masuk / keluar) ----------
api.get('/transactions', (req, res) => res.json(inv.listTransactions({
  type: req.query.type, areaId: req.query.area_id, itemId: req.query.item_id,
  from: req.query.from, to: req.query.to, limit: req.query.limit
})));
api.post('/transactions', (req, res) => {
  if (String(req.body.type).toUpperCase() === 'ADJ' && req.user.role !== 'admin') {
    throw inv.httpError(403, 'Penyesuaian stok (stock opname) hanya untuk admin.');
  }
  res.status(201).json(inv.recordTransaction(req.body, req.user));
});

// ---------- Dashboard ----------
api.get('/dashboard', (req, res) => res.json(inv.dashboard({
  areaId: req.query.area_id ? Number(req.query.area_id) : null,
  itemId: req.query.item_id ? Number(req.query.item_id) : null
})));
api.get('/usage', (req, res) => res.json(inv.usageSeries({
  areaId: req.query.area_id ? Number(req.query.area_id) : null,
  itemId: req.query.item_id ? Number(req.query.item_id) : null,
  days: Math.min(Number(req.query.days) || 14, 90)
})));

// ---------- Notifikasi ----------
api.get('/notifications', (req, res) => {
  const list = inv.listNotifications({ unreadOnly: req.query.unread === '1', limit: req.query.limit });
  const unread = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE is_read = 0').get().n;
  res.json({ unread, items: list });
});
api.post('/notifications/read-all', (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE is_read = 0').run();
  res.json({ ok: true });
});
api.post('/notifications/:id/read', (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- Pengguna (admin) ----------
api.get('/users', auth.requireAdmin, (req, res) => {
  res.json(db.prepare('SELECT id, username, name, role, active, created_at FROM users ORDER BY name').all());
});
api.post('/users', auth.requireAdmin, (req, res) => res.status(201).json(auth.createUser(req.body)));
api.put('/users/:id', auth.requireAdmin, (req, res) => {
  const { name, role, active, password } = req.body;
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) throw inv.httpError(404, 'Pengguna tidak ditemukan.');
  db.prepare('UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?')
    .run(name ?? u.name, ['admin', 'staff'].includes(role) ? role : u.role, active === undefined ? u.active : (active ? 1 : 0), u.id);
  if (password) auth.changePassword(u.id, password);
  res.json({ ok: true });
});
api.delete('/users/:id', auth.requireAdmin, (req, res) => {
  auth.deleteUser(Number(req.params.id), req.user.id);
  res.json({ ok: true });
});

// ---------- Export CSV ----------
function sendCsv(res, filename, headers, rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + [headers.join(';'), ...rows.map((r) => r.map(esc).join(';'))].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
}
api.get('/export/stock.csv', (req, res) => {
  const rows = inv.stockByArea(req.query.area_id ? Number(req.query.area_id) : null);
  sendCsv(res, `stok-${inv.today()}.csv`,
    ['Kode', 'Nama barang', 'Kategori', 'Area', 'Stok di area', 'Total stok', 'Minimum', 'Satuan', 'Status', 'Kedaluwarsa terdekat'],
    rows.map((r) => [r.code, r.name, r.category, r.area_name, r.qty, r.total_stock, r.min_stock, r.unit, r.status_label, r.next_expiry]));
});
api.get('/export/transactions.csv', (req, res) => {
  const rows = inv.listTransactions({ type: req.query.type, from: req.query.from, to: req.query.to, limit: 5000 });
  sendCsv(res, `transaksi-${inv.today()}.csv`,
    ['Waktu', 'Jenis', 'Kode', 'Nama barang', 'Jumlah', 'Satuan', 'Area', 'Batch', 'Kedaluwarsa', 'Keperluan', 'Referensi', 'Catatan', 'Oleh'],
    rows.map((t) => [t.created_at, t.type, t.code, t.item_name, t.qty, t.unit, t.area_name, t.batch, t.expiry, t.purpose, t.reference, t.note, t.user_name]));
});
api.get('/export/min-stock.csv', (req, res) => {
  const rows = inv.minStockList().filter((i) => i.status_rank <= 1);
  sendCsv(res, `daftar-order-${inv.today()}.csv`,
    ['Kode', 'Nama barang', 'Stok', 'Minimum', 'Satuan', 'Status', 'Saran order'],
    rows.map((i) => [i.code, i.name, i.total_stock, i.min_stock, i.unit, i.status_label, i.suggested_order]));
});

app.use('/api', api);

// Error handler (Express 5 meneruskan error dari handler secara otomatis)
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Ukuran file / data terlalu besar.' });
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan di server.' });
});

function nextItemCode() {
  const rows = db.prepare("SELECT code FROM items WHERE code LIKE 'IPI-%'").all();
  const max = rows.reduce((m, r) => Math.max(m, parseInt(r.code.slice(4), 10) || 0), 0);
  return 'IPI-' + String(max + 1).padStart(4, '0');
}

// Cek kedaluwarsa saat start dan setiap 6 jam
inv.checkExpiry();
setInterval(() => inv.checkExpiry(), 6 * 60 * 60 * 1000).unref();

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log(`\nIntertek Petro Inventory berjalan:`);
  console.log(`  Web admin : http://localhost:${PORT}`);
  console.log(`  Versi HP  : http://localhost:${PORT}/m`);
  for (const ip of ips) console.log(`  Jaringan  : http://${ip}:${PORT}  (HP di WiFi yang sama)`);
  console.log('');
});
