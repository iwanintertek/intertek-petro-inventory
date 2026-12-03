// Membuat notifikasi di aplikasi + kirim email (opsional, jika SMTP diisi di .env).
const db = require('./db');

let transporter = null;
if (process.env.SMTP_HOST) {
  const nodemailer = require('nodemailer');
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE) === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined
  });
}

const LEVEL_LABEL = { critical: 'KRITIS', warning: 'PERINGATAN', info: 'INFO' };

/**
 * Buat notifikasi. Jika masih ada notifikasi belum dibaca dengan dedupeKey yang sama,
 * notifikasi baru tidak dibuat (supaya tidak spam).
 * @returns {object|null} notifikasi yang dibuat
 */
function createNotification({ level, kind, message, itemId = null, areaId = null, dedupeKey = null }) {
  if (dedupeKey) {
    const exists = db.prepare('SELECT id FROM notifications WHERE dedupe_key = ? AND is_read = 0').get(dedupeKey);
    if (exists) return null;
  }
  const info = db.prepare(
    'INSERT INTO notifications (level, kind, message, item_id, area_id, dedupe_key) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(level, kind, message, itemId, areaId, dedupeKey);

  sendEmail(level, message).catch((err) => console.error('[notify] Gagal kirim email:', err.message));
  return db.prepare('SELECT * FROM notifications WHERE id = ?').get(info.lastInsertRowid);
}

async function sendEmail(level, message) {
  const to = (process.env.NOTIFY_EMAILS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!transporter || to.length === 0) return;
  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject: `[Intertek Petro Inventory] ${LEVEL_LABEL[level] || ''}: ${message.slice(0, 80)}`,
    text: `${message}\n\nPesan otomatis dari Intertek Petro Inventory.`
  });
}

/** Tandai notifikasi stok rendah sebuah barang sebagai selesai (dipakai saat stok sudah aman lagi). */
function resolveLowStock(itemId) {
  db.prepare("UPDATE notifications SET is_read = 1 WHERE kind = 'low_stock' AND item_id = ? AND is_read = 0").run(itemId);
}

module.exports = { createNotification, resolveLowStock };
