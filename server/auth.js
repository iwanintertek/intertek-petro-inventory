// Login sederhana berbasis token (disimpan di tabel sessions).
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');

const SESSION_DAYS = Number(process.env.SESSION_DAYS || 7);

function login(username, password) {
  const user = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE AND active = 1').get(String(username || '').trim());
  if (!user || !bcrypt.compareSync(String(password || ''), user.password_hash)) return null;
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, datetime('now','localtime', '+' || ? || ' days'))`)
    .run(token, user.id, SESSION_DAYS);
  db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now','localtime')").run();
  return { token, user: publicUser(user) };
}

function logout(token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function publicUser(u) {
  return { id: u.id, username: u.username, name: u.name, role: u.role };
}

/** Middleware: wajib login. Token dikirim lewat header "Authorization: Bearer <token>". */
function requireAuth(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.token;
  if (!token) return res.status(401).json({ error: 'Silakan login terlebih dahulu.' });
  const row = db.prepare(`
    SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > datetime('now','localtime') AND u.active = 1`).get(token);
  if (!row) return res.status(401).json({ error: 'Sesi berakhir, silakan login ulang.' });
  req.user = publicUser(row);
  req.token = token;
  next();
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Hanya admin yang boleh melakukan ini.' });
  next();
}

function createUser({ username, name, password, role = 'staff' }) {
  if (!username || !name || !password) throw Object.assign(new Error('Username, nama dan password wajib diisi.'), { status: 400 });
  if (String(password).length < 6) throw Object.assign(new Error('Password minimal 6 karakter.'), { status: 400 });
  if (!['admin', 'staff'].includes(role)) role = 'staff';
  try {
    const info = db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(String(username).trim(), String(name).trim(), bcrypt.hashSync(String(password), 10), role);
    return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid));
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw Object.assign(new Error('Username sudah dipakai.'), { status: 400 });
    throw e;
  }
}

function changePassword(userId, newPassword) {
  if (String(newPassword || '').length < 6) throw Object.assign(new Error('Password minimal 6 karakter.'), { status: 400 });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(String(newPassword), 10), userId);
}

/**
 * Hapus akun secara permanen. Riwayat transaksi tetap ada (nama pengguna tersimpan di transactions.user_name),
 * hanya tautan user_id yang dikosongkan. Tidak boleh menghapus akun sendiri atau admin aktif terakhir.
 */
function deleteUser(userId, actingUserId) {
  const err = (status, msg) => Object.assign(new Error(msg), { status });
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!u) throw err(404, 'Pengguna tidak ditemukan.');
  if (u.id === actingUserId) throw err(400, 'Tidak bisa menghapus akun Anda sendiri.');
  if (u.role === 'admin' && u.active) {
    const admins = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").get().n;
    if (admins <= 1) throw err(400, 'Tidak bisa menghapus admin aktif terakhir.');
  }
  db.transaction(() => {
    db.prepare('UPDATE transactions SET user_name = COALESCE(user_name, ?), user_id = NULL WHERE user_id = ?').run(u.name, u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
  })();
}

module.exports = { login, logout, requireAuth, requireAdmin, createUser, changePassword, deleteUser, publicUser };
