// Konektor Command Center (/hub-api/v1).
// Dipakai oleh Command Center untuk: kelola akun, menarik notifikasi, dan rekap harian.
// Aktif hanya bila env HUB_KEY diisi. Setiap request wajib ditandatangani HMAC-SHA256:
//   kanonik = `${timestamp}\n${nonce}\n${METHOD}\n${path+query}\n${sha256hex(body)}`
//   header  : X-Hub-Timestamp (detik unix), X-Hub-Nonce, X-Hub-Signature (hex)
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('./db');
const inv = require('./inventory');

const KEY = process.env.HUB_KEY || '';
const WINDOW_SEC = 300;
const PUBLIC_URL = process.env.PUBLIC_HOST ? `https://${process.env.PUBLIC_HOST}` : '';
const ROLES = [{ value: 'admin', label: 'Admin' }, { value: 'staff', label: 'Staf' }];
const KIND_TITLE = { low_stock: 'Stok rendah', anomaly: 'Pemakaian tidak wajar', expiry: 'Kedaluwarsa' };

const seenNonces = new Map(); // nonce -> waktu kedaluwarsa (ms)
function nonceUsed(nonce) {
  const now = Date.now();
  for (const [n, exp] of seenNonces) if (exp < now) seenNonces.delete(n);
  if (seenNonces.has(nonce)) return true;
  seenNonces.set(nonce, now + WINDOW_SEC * 2000);
  return false;
}

function verify(req, res, next) {
  if (!KEY) return res.status(404).json({ error: 'Not found' });
  const ts = Number(req.get('x-hub-timestamp'));
  const nonce = String(req.get('x-hub-nonce') || '');
  const sig = String(req.get('x-hub-signature') || '');
  if (!ts || Math.abs(Date.now() / 1000 - ts) > WINDOW_SEC || !/^[\w-]{16,64}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(sig)) {
    return res.status(401).json({ error: 'Tanda tangan tidak valid.' });
  }
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const canonical = `${ts}\n${nonce}\n${req.method}\n${req.originalUrl}\n${crypto.createHash('sha256').update(body).digest('hex')}`;
  const expected = crypto.createHmac('sha256', KEY).update(canonical).digest();
  const given = Buffer.from(sig, 'hex');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return res.status(401).json({ error: 'Tanda tangan tidak valid.' });
  }
  if (nonceUsed(nonce)) return res.status(401).json({ error: 'Permintaan sudah pernah dipakai.' });
  try {
    req.json = body.length ? JSON.parse(body.toString('utf8')) : {};
  } catch {
    return res.status(400).json({ error: 'JSON tidak valid.' });
  }
  next();
}

const fail = (res, status, error) => res.status(status).json({ error });
const toIso = (s) => (s ? new Date(String(s).replace(' ', 'T')).toISOString() : null); // waktu lokal kontainer (sama dgn SQLite localtime)
const publicUser = (u) => ({ id: String(u.id), username: u.username, name: u.name, role: u.role, active: !!u.active, created_at: toIso(u.created_at), last_login_at: null });
const activeAdmins = () => db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").get().n;

const router = express.Router();
router.use(express.raw({ type: '*/*', limit: '256kb' }));
router.use(verify);

router.get('/v1/health', (req, res) => res.json({ ok: true, app: 'petro-inventory', version: 1 }));

router.get('/v1/meta', (req, res) => res.json({
  app: 'petro-inventory',
  name: 'Intertek Petro Inventory',
  url: PUBLIC_URL,
  roles: ROLES,
  features: { users: { list: true, create: true, update: true, deactivate: true, reset_password: true }, notifications: true, summary: true },
}));

// ---------- Akun ----------
router.get('/v1/users', (req, res) => {
  res.json(db.prepare('SELECT id, username, name, role, active, created_at FROM users ORDER BY active DESC, name').all().map(publicUser));
});

router.post('/v1/users', (req, res) => {
  const { username, name, role, password } = req.json;
  const uname = String(username || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(uname)) return fail(res, 400, 'Username 3–32 karakter: huruf kecil, angka, titik, minus, garis bawah.');
  if (!String(name || '').trim()) return fail(res, 400, 'Nama wajib diisi.');
  if (!ROLES.some((r) => r.value === role)) return fail(res, 400, 'Peran tidak valid.');
  if (String(password || '').length < 8) return fail(res, 400, 'Password minimal 8 karakter.');
  try {
    const info = db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(uname, String(name).trim(), bcrypt.hashSync(String(password), 10), role);
    res.status(201).json(publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid)));
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return fail(res, 409, 'Username sudah dipakai.');
    throw e;
  }
});

router.patch('/v1/users/:id', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return fail(res, 404, 'Pengguna tidak ditemukan.');
  const { name, role, active } = req.json;
  const nextRole = role === undefined ? u.role : role;
  const nextActive = active === undefined ? !!u.active : !!active;
  if (!ROLES.some((r) => r.value === nextRole)) return fail(res, 400, 'Peran tidak valid.');
  if (name !== undefined && !String(name).trim()) return fail(res, 400, 'Nama wajib diisi.');
  const losesAdmin = u.role === 'admin' && u.active && (nextRole !== 'admin' || !nextActive);
  if (losesAdmin && activeAdmins() <= 1) return fail(res, 400, 'Harus ada minimal satu admin aktif.');
  db.transaction(() => {
    db.prepare('UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?')
      .run(name === undefined ? u.name : String(name).trim(), nextRole, nextActive ? 1 : 0, u.id);
    if (!nextActive || nextRole !== u.role) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  })();
  res.json(publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id)));
});

router.post('/v1/users/:id/reset-password', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return fail(res, 404, 'Pengguna tidak ditemukan.');
  const password = String(req.json.password || '');
  if (password.length < 8) return fail(res, 400, 'Password minimal 8 karakter.');
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 10), u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  })();
  res.json({ ok: true });
});

// ---------- Notifikasi (cursor = id terakhir) ----------
router.get('/v1/notifications', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 200, 500);
  const since = req.query.since === undefined ? null : Number(req.query.since) || 0;
  const rows = since === null
    ? db.prepare('SELECT n.*, i.name AS item_name FROM notifications n LEFT JOIN items i ON i.id = n.item_id ORDER BY n.id DESC LIMIT 50').all().reverse()
    : db.prepare('SELECT n.*, i.name AS item_name FROM notifications n LEFT JOIN items i ON i.id = n.item_id WHERE n.id > ? ORDER BY n.id LIMIT ?').all(since, limit);
  const maxId = db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM notifications').get().m;
  res.json({
    items: rows.map((n) => ({
      id: String(n.id),
      level: n.level,
      kind: n.kind,
      title: KIND_TITLE[n.kind] || 'Notifikasi',
      message: n.message,
      url: PUBLIC_URL ? `${PUBLIC_URL}/` : null,
      created_at: toIso(n.created_at),
      read: !!n.is_read,
    })),
    cursor: String(rows.length ? rows[rows.length - 1].id : since === null ? maxId : since),
    has_more: since !== null && rows.length === limit,
  });
});

// ---------- Rekap ----------
router.get('/v1/summary', (req, res) => {
  const d = inv.dashboard();
  const items = inv.minStockList();
  const critical = items.filter((i) => i.status === 'critical');
  const low = items.filter((i) => i.status_rank <= 1);
  const unread = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE is_read = 0').get().n;
  const lvl = (n, bad = 'warning') => (n > 0 ? bad : 'ok');
  res.json({
    app: 'petro-inventory',
    generated_at: new Date().toISOString(),
    metrics: [
      { key: 'critical', label: 'Barang stok kritis', value: critical.length, level: lvl(critical.length, 'critical') },
      { key: 'below_min', label: 'Barang di bawah minimum', value: d.kpi.below_min, level: lvl(d.kpi.below_min) },
      { key: 'expiring_soon', label: 'Barang segera kedaluwarsa', value: d.kpi.expiring_soon, level: lvl(d.kpi.expiring_soon) },
      { key: 'anomaly_days', label: 'Hari pemakaian tidak wajar (14 hari)', value: d.kpi.anomaly_days, level: lvl(d.kpi.anomaly_days) },
      { key: 'tx_today', label: 'Transaksi hari ini', value: d.kpi.tx_today, level: 'info' },
      { key: 'item_count', label: 'Jenis barang aktif', value: d.kpi.item_count, level: 'info' },
      { key: 'unread', label: 'Notifikasi belum dibaca', value: unread, level: lvl(unread, 'info') },
    ],
    highlights: low.slice(0, 5).map((i) => `${i.name}: ${i.total_stock}/${i.min_stock} ${i.unit} (${i.status_label})`),
  });
});

router.use((req, res) => fail(res, 404, 'Not found'));
router.use((err, req, res, _next) => {
  console.error('[hub-api]', err);
  fail(res, 500, 'Terjadi kesalahan di server.');
});

module.exports = router;
