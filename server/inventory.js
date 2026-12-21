// Logika inti: status stok, transaksi masuk/keluar, deteksi anomali, kedaluwarsa, dashboard.
const db = require('./db');
const { createNotification, resolveLowStock } = require('./notify');

const ANOMALY_FACTOR = Number(process.env.ANOMALY_FACTOR || 1.8);
const EXPIRY_WARNING_DAYS = Number(process.env.EXPIRY_WARNING_DAYS || 30);

// ---------- Helper ----------
const round = (n, d = 2) => Math.round(Number(n) * 10 ** d) / 10 ** d;

/** Status stok terhadap stok minimum (buffer). */
function stockStatus(total, min) {
  if (!min || min <= 0) return { key: 'safe', label: 'Aman', rank: 3 };
  if (total <= min * 0.5) return { key: 'critical', label: 'Kritis', rank: 0 };
  if (total < min) return { key: 'low', label: 'Di bawah min.', rank: 1 };
  if (total < min * 1.25) return { key: 'near', label: 'Mendekati', rank: 2 };
  return { key: 'safe', label: 'Aman', rank: 3 };
}

function today() {
  return db.prepare("SELECT date('now','localtime') AS d").get().d;
}

/** Daftar N tanggal terakhir (YYYY-MM-DD), urut lama → baru, berakhir hari ini. */
function lastDays(n) {
  const end = new Date(today() + 'T00:00:00Z');
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(end);
    d.setUTCDate(d.getUTCDate() - i);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

// ---------- Barang & stok ----------
const ITEM_SELECT = `
  SELECT i.*, a.name AS default_area_name, a.short AS default_area_short,
         COALESCE((SELECT SUM(qty) FROM stock s WHERE s.item_id = i.id), 0) AS total_stock
  FROM items i LEFT JOIN areas a ON a.id = i.default_area_id`;

function decorateItem(it) {
  if (!it) return it;
  const st = stockStatus(it.total_stock, it.min_stock);
  return {
    ...it,
    total_stock: round(it.total_stock),
    status: st.key,
    status_label: st.label,
    status_rank: st.rank,
    suggested_order: it.total_stock < it.min_stock ? Math.ceil(it.min_stock * 2 - it.total_stock) : 0
  };
}

function listItems({ q = '', includeInactive = false } = {}) {
  const where = [];
  const params = {};
  if (!includeInactive) where.push('i.active = 1');
  if (q) {
    where.push('(i.name LIKE @q OR i.code LIKE @q OR i.category LIKE @q OR i.cas LIKE @q)');
    params.q = `%${q}%`;
  }
  const sql = `${ITEM_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY i.name`;
  const items = db.prepare(sql).all(params).map(decorateItem);
  const perArea = db.prepare('SELECT item_id, area_id, qty FROM stock WHERE qty <> 0').all();
  const map = {};
  for (const r of perArea) (map[r.item_id] ||= {})[r.area_id] = round(r.qty);
  return items.map((it) => ({ ...it, stock_by_area: map[it.id] || {} }));
}

function getItem(id) {
  const it = decorateItem(db.prepare(`${ITEM_SELECT} WHERE i.id = ?`).get(id));
  if (!it) return null;
  const rows = db.prepare('SELECT area_id, qty FROM stock WHERE item_id = ?').all(id);
  it.stock_by_area = Object.fromEntries(rows.map((r) => [r.area_id, round(r.qty)]));
  return it;
}

function getItemByCode(code) {
  const row = db.prepare('SELECT id FROM items WHERE code = ? COLLATE NOCASE').get(String(code).trim());
  return row ? getItem(row.id) : null;
}

/** Stok per area (satu baris per barang yang ada di area tsb, atau semua area jika areaId kosong). */
function stockByArea(areaId) {
  const params = {};
  let sql = `
    SELECT s.item_id, s.area_id, s.qty, s.updated_at, a.name AS area_name, a.short AS area_short, a.color AS area_color
    FROM stock s JOIN areas a ON a.id = s.area_id JOIN items i ON i.id = s.item_id
    WHERE i.active = 1 AND (s.qty <> 0 OR i.default_area_id = s.area_id)`;
  if (areaId) { sql += ' AND s.area_id = @areaId'; params.areaId = areaId; }
  const rows = db.prepare(sql).all(params);
  const items = Object.fromEntries(listItems().map((i) => [i.id, i]));

  // Barang yang lokasi default-nya di area ini tapi belum pernah ada stok tetap ditampilkan (qty 0).
  const seen = new Set(rows.map((r) => `${r.item_id}:${r.area_id}`));
  for (const it of Object.values(items)) {
    if (it.default_area_id && (!areaId || Number(areaId) === it.default_area_id) && !seen.has(`${it.id}:${it.default_area_id}`)) {
      rows.push({ item_id: it.id, area_id: it.default_area_id, qty: 0, updated_at: null, area_name: it.default_area_name, area_short: it.default_area_short });
    }
  }

  // Kedaluwarsa terdekat per barang (dari transaksi masuk)
  const exp = Object.fromEntries(db.prepare(`
    SELECT item_id, MIN(expiry) AS next_expiry FROM transactions
    WHERE type = 'IN' AND expiry IS NOT NULL AND expiry >= date('now','localtime') GROUP BY item_id`).all()
    .map((r) => [r.item_id, r.next_expiry]));

  return rows
    .filter((r) => items[r.item_id])
    .map((r) => {
      const it = items[r.item_id];
      return {
        item_id: it.id, code: it.code, name: it.name, category: it.category, unit: it.unit,
        area_id: r.area_id, area_name: r.area_name, area_short: r.area_short,
        qty: round(r.qty), total_stock: it.total_stock, min_stock: it.min_stock,
        status: it.status, status_label: it.status_label, status_rank: it.status_rank,
        next_expiry: exp[it.id] || null, updated_at: r.updated_at
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function listAreas({ includeInactive = false } = {}) {
  const areas = db.prepare(`SELECT * FROM areas ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sort, id`).all();
  const items = listItems();
  return areas.map((a) => {
    const inArea = items.filter((i) => (i.stock_by_area[a.id] || 0) > 0 || i.default_area_id === a.id);
    return {
      ...a,
      item_count: inArea.length,
      low_count: inArea.filter((i) => i.status_rank <= 1).length
    };
  });
}

// ---------- Transaksi ----------
/**
 * Catat transaksi masuk (IN), keluar (OUT) atau penyesuaian/stock opname (ADJ, qty = stok baru di area tsb).
 * Melempar Error dengan pesan berbahasa Indonesia jika data tidak valid.
 */
function recordTransaction(input, user) {
  const type = String(input.type || '').toUpperCase();
  if (!['IN', 'OUT', 'ADJ'].includes(type)) throw httpError(400, 'Jenis transaksi harus IN, OUT atau ADJ.');

  const item = input.item_id ? getItem(input.item_id) : input.code ? getItemByCode(input.code) : null;
  if (!item) throw httpError(404, 'Barang tidak ditemukan. Registrasi barang baru terlebih dahulu.');
  if (!item.active) throw httpError(400, 'Barang ini sudah dinonaktifkan.');

  const areaId = Number(input.area_id || item.default_area_id);
  const area = db.prepare('SELECT * FROM areas WHERE id = ?').get(areaId);
  if (!area) throw httpError(400, 'Area penyimpanan tidak valid.');
  if (!area.active) throw httpError(400, `${area.name} sudah dinonaktifkan. Pilih lokasi lain.`);

  const qty = Number(input.qty);
  if (!Number.isFinite(qty) || qty < 0 || (type !== 'ADJ' && qty === 0)) throw httpError(400, 'Jumlah tidak valid.');

  const current = db.prepare('SELECT qty FROM stock WHERE item_id = ? AND area_id = ?').get(item.id, areaId)?.qty || 0;
  if (type === 'OUT' && qty > current + 1e-9) {
    throw httpError(400, `Stok ${item.name} di ${area.name} hanya ${round(current)} ${item.unit}.`);
  }
  const newQty = type === 'IN' ? current + qty : type === 'OUT' ? current - qty : qty;
  const txQty = type === 'ADJ' ? newQty - current : qty;

  const run = db.transaction(() => {
    db.prepare(`
      INSERT INTO stock (item_id, area_id, qty, updated_at) VALUES (?, ?, ?, datetime('now','localtime'))
      ON CONFLICT(item_id, area_id) DO UPDATE SET qty = excluded.qty, updated_at = excluded.updated_at`)
      .run(item.id, areaId, newQty);
    const info = db.prepare(`
      INSERT INTO transactions (type, item_id, area_id, qty, batch, expiry, purpose, reference, note, user_id, user_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(type, item.id, areaId, txQty, input.batch || null, input.expiry || null, input.purpose || null,
        input.reference || null, input.note || null, user?.id || null, user?.name || null);
    return info.lastInsertRowid;
  });
  const txId = run();

  afterTransaction(type, item.id, areaId);
  return { transaction: getTransaction(txId), item: getItem(item.id) };
}

function afterTransaction(type, itemId, areaId) {
  const item = getItem(itemId);
  const area = db.prepare('SELECT * FROM areas WHERE id = ?').get(areaId);

  // 1) Stok minimum
  if (item.status_rank <= 1) {
    createNotification({
      level: item.status === 'critical' ? 'critical' : 'warning',
      kind: 'low_stock',
      message: `${item.name} tersisa ${item.total_stock} ${item.unit} (minimum ${item.min_stock} ${item.unit}). Saran order: ${item.suggested_order} ${item.unit}.`,
      itemId, areaId, dedupeKey: `low:${itemId}:${item.status}`
    });
  } else if (item.total_stock >= item.min_stock) {
    resolveLowStock(itemId);
  }

  // 2) Anomali pemakaian per barang
  if (type === 'OUT') {
    const t = today();
    const usedToday = db.prepare(`
      SELECT COALESCE(SUM(qty),0) AS q FROM transactions
      WHERE type='OUT' AND item_id=? AND date(created_at)=?`).get(itemId, t).q;
    const hist = db.prepare(`
      SELECT COUNT(DISTINCT date(created_at)) AS days, COALESCE(SUM(qty),0) AS q FROM transactions
      WHERE type='OUT' AND item_id=? AND date(created_at) >= date(?, '-14 days') AND date(created_at) < ?`).get(itemId, t, t);
    const avg = hist.q / 14;
    // butuh riwayat minimal 3 hari pemakaian supaya tidak terlalu sensitif
    if (hist.days >= 3 && avg > 0 && usedToday > ANOMALY_FACTOR * avg) {
      createNotification({
        level: 'warning',
        kind: 'anomaly',
        message: `Anomali pemakaian ${item.name} hari ini: ${round(usedToday)} ${item.unit} (rata-rata ${round(avg)} ${item.unit}/hari) di ${area.name}.`,
        itemId, areaId, dedupeKey: `anom:${itemId}:${t}`
      });
    }
  }
}

function getTransaction(id) {
  return db.prepare(`
    SELECT t.*, i.code, i.name AS item_name, i.unit, a.name AS area_name, a.short AS area_short
    FROM transactions t JOIN items i ON i.id = t.item_id JOIN areas a ON a.id = t.area_id
    WHERE t.id = ?`).get(id);
}

function listTransactions({ type, areaId, itemId, from, to, limit = 100 } = {}) {
  const where = [];
  const p = {};
  if (type) { where.push('t.type = @type'); p.type = String(type).toUpperCase(); }
  if (areaId) { where.push('t.area_id = @areaId'); p.areaId = areaId; }
  if (itemId) { where.push('t.item_id = @itemId'); p.itemId = itemId; }
  if (from) { where.push('date(t.created_at) >= @from'); p.from = from; }
  if (to) { where.push('date(t.created_at) <= @to'); p.to = to; }
  p.limit = Math.min(Number(limit) || 100, 5000);
  return db.prepare(`
    SELECT t.*, i.code, i.name AS item_name, i.unit, a.name AS area_name, a.short AS area_short
    FROM transactions t JOIN items i ON i.id = t.item_id JOIN areas a ON a.id = t.area_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY t.created_at DESC, t.id DESC LIMIT @limit`).all(p);
}

// ---------- Kedaluwarsa ----------
function checkExpiry() {
  const rows = db.prepare(`
    SELECT t.id, t.expiry, t.batch, t.item_id, t.area_id, i.name, i.unit,
           COALESCE((SELECT SUM(qty) FROM stock s WHERE s.item_id = t.item_id), 0) AS total
    FROM transactions t JOIN items i ON i.id = t.item_id
    WHERE t.type = 'IN' AND t.expiry IS NOT NULL AND i.active = 1
      AND t.expiry <= date('now','localtime', '+' || ? || ' days')
      AND t.expiry >= date('now','localtime','-60 days')`).all(EXPIRY_WARNING_DAYS);
  const t = today();
  for (const r of rows) {
    if (r.total <= 0) continue;
    const expired = r.expiry < t;
    createNotification({
      level: expired ? 'warning' : 'info',
      kind: 'expiry',
      message: expired
        ? `${r.name}${r.batch ? ' (batch ' + r.batch + ')' : ''} sudah kedaluwarsa sejak ${r.expiry}.`
        : `${r.name}${r.batch ? ' (batch ' + r.batch + ')' : ''} akan kedaluwarsa pada ${r.expiry}.`,
      itemId: r.item_id, areaId: r.area_id, dedupeKey: `exp:${r.id}:${expired ? 'x' : 'soon'}`
    });
  }
}

// ---------- Dashboard ----------
/**
 * Data grafik penggunaan 14 hari.
 * - tanpa itemId: jumlah transaksi keluar per hari (bisa difilter per area)
 * - dengan itemId: jumlah unit keluar per hari untuk barang itu
 */
function usageSeries({ areaId, itemId, days = 14 } = {}) {
  const dates = lastDays(days);
  const p = { from: dates[0] };
  let where = "type = 'OUT' AND date(created_at) >= @from";
  if (areaId) { where += ' AND area_id = @areaId'; p.areaId = areaId; }
  if (itemId) { where += ' AND item_id = @itemId'; p.itemId = itemId; }
  const agg = itemId ? 'SUM(qty)' : 'COUNT(*)';
  const rows = db.prepare(`SELECT date(created_at) AS d, ${agg} AS v FROM transactions WHERE ${where} GROUP BY d`).all(p);
  const map = Object.fromEntries(rows.map((r) => [r.d, r.v]));
  const values = dates.map((d) => round(map[d] || 0));
  const avg = values.reduce((s, v) => s + v, 0) / values.length;
  const minAbs = itemId ? 0 : 3;
  const anomalies = values.map((v) => avg > 0 && v > ANOMALY_FACTOR * avg && v >= minAbs);
  return { dates, values, average: round(avg), factor: ANOMALY_FACTOR, anomalies, metric: itemId ? 'qty' : 'transactions' };
}

function dashboard({ areaId, itemId } = {}) {
  const items = listItems();
  const t = today();
  const todayCounts = db.prepare(`
    SELECT SUM(type='IN') AS masuk, SUM(type='OUT') AS keluar FROM transactions WHERE date(created_at) = ?`).get(t);
  const series = usageSeries({ areaId, itemId });
  const top = db.prepare(`
    SELECT i.name, i.unit, SUM(t.qty) AS qty, COUNT(*) AS n FROM transactions t JOIN items i ON i.id = t.item_id
    WHERE t.type='OUT' AND date(t.created_at) >= date('now','localtime','-30 days')
    GROUP BY t.item_id ORDER BY COUNT(*) DESC, qty DESC LIMIT 6`).all().map((r) => ({ ...r, qty: round(r.qty) }));
  const expSoon = db.prepare(`
    SELECT COUNT(DISTINCT item_id) AS n FROM transactions
    WHERE type='IN' AND expiry IS NOT NULL AND expiry >= date('now','localtime')
      AND expiry <= date('now','localtime','+' || ? || ' days')`).get(EXPIRY_WARNING_DAYS).n;

  return {
    today: t,
    kpi: {
      item_count: items.length,
      tx_today: (todayCounts.masuk || 0) + (todayCounts.keluar || 0),
      in_today: todayCounts.masuk || 0,
      out_today: todayCounts.keluar || 0,
      below_min: items.filter((i) => i.status_rank <= 1).length,
      anomaly_days: series.anomalies.filter(Boolean).length,
      expiring_soon: expSoon
    },
    areas: listAreas(),
    usage: series,
    top_usage: top,
    recent: listTransactions({ limit: 8 }),
    notifications: listNotifications({ unreadOnly: true, limit: 8 })
  };
}

function minStockList() {
  return listItems()
    .filter((i) => i.min_stock > 0)
    .sort((a, b) => a.status_rank - b.status_rank || a.total_stock / a.min_stock - b.total_stock / b.min_stock);
}

// ---------- Notifikasi ----------
function listNotifications({ unreadOnly = false, limit = 50 } = {}) {
  return db.prepare(`
    SELECT n.*, i.name AS item_name FROM notifications n LEFT JOIN items i ON i.id = n.item_id
    ${unreadOnly ? 'WHERE n.is_read = 0' : ''}
    ORDER BY n.is_read ASC, n.created_at DESC, n.id DESC LIMIT ?`).all(Math.min(Number(limit) || 50, 500));
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// ---------- Kelola lokasi penyimpanan (admin) ----------
const AREA_USAGE = `
  SELECT a.*,
    COALESCE((SELECT SUM(qty) FROM stock s WHERE s.area_id = a.id), 0) AS total_qty,
    (SELECT COUNT(*) FROM stock s WHERE s.area_id = a.id AND s.qty <> 0) AS stocked_items,
    (SELECT COUNT(*) FROM transactions t WHERE t.area_id = a.id) AS tx_count,
    (SELECT COUNT(*) FROM items i WHERE i.default_area_id = a.id AND i.active = 1) AS default_items
  FROM areas a`;

function listAreasAdmin() {
  return db.prepare(`${AREA_USAGE} ORDER BY a.sort, a.id`).all();
}
function getAreaAdmin(id) {
  return db.prepare(`${AREA_USAGE} WHERE a.id = ?`).get(id);
}

function cleanArea(input, existing = {}) {
  const pick = (k) => (input[k] !== undefined ? input[k] : existing[k]);
  const name = String(pick('name') || '').trim();
  if (!name) throw httpError(400, 'Nama lokasi wajib diisi.');
  if (name.length > 80) throw httpError(400, 'Nama lokasi maksimal 80 karakter.');
  const short = String(pick('short') || '').trim() || name.slice(0, 24);
  if (short.length > 24) throw httpError(400, 'Nama singkat maksimal 24 karakter.');
  const code = String(pick('code') || '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{2,10}$/.test(code)) throw httpError(400, 'Kode lokasi 2–10 karakter: huruf, angka atau tanda minus (cth. LAB2).');
  const color = String(pick('color') || '#282F44').trim();
  if (!/^#[0-9A-Fa-f]{6}$/.test(color)) throw httpError(400, 'Warna harus format #RRGGBB.');
  const dupCode = db.prepare('SELECT 1 FROM areas WHERE code = ? COLLATE NOCASE AND id <> ?').get(code, existing.id || 0);
  if (dupCode) throw httpError(400, `Kode ${code} sudah dipakai lokasi lain.`);
  const dupName = db.prepare('SELECT 1 FROM areas WHERE name = ? COLLATE NOCASE AND id <> ?').get(name, existing.id || 0);
  if (dupName) throw httpError(400, `Lokasi "${name}" sudah ada.`);
  return { code, name, short, color };
}

function createArea(input) {
  const a = cleanArea(input);
  const sort = (db.prepare('SELECT MAX(sort) AS m FROM areas').get().m || 0) + 1;
  const info = db.prepare('INSERT INTO areas (code, name, short, color, sort, active) VALUES (?, ?, ?, ?, ?, 1)')
    .run(a.code, a.name, a.short, a.color, sort);
  return getAreaAdmin(info.lastInsertRowid);
}

/** Ubah data lokasi. input.active = false menonaktifkan (hanya bila stok di lokasi itu 0). */
function updateArea(id, input) {
  const area = getAreaAdmin(id);
  if (!area) throw httpError(404, 'Lokasi tidak ditemukan.');
  const a = cleanArea(input, area);
  let active = area.active;
  let clearedDefaults = 0;
  if (input.active !== undefined) {
    active = input.active ? 1 : 0;
    if (!active && area.active) {
      if (area.stocked_items > 0) {
        throw httpError(400, `${area.name} masih menyimpan ${area.stocked_items} jenis barang. Pindahkan / keluarkan stoknya dulu sebelum dinonaktifkan.`);
      }
      if (db.prepare('SELECT COUNT(*) AS n FROM areas WHERE active = 1 AND id <> ?').get(area.id).n === 0) {
        throw httpError(400, 'Minimal harus ada satu lokasi aktif.');
      }
    }
  }
  db.transaction(() => {
    db.prepare('UPDATE areas SET code = ?, name = ?, short = ?, color = ?, active = ? WHERE id = ?')
      .run(a.code, a.name, a.short, a.color, active, area.id);
    if (!active && area.active) {
      clearedDefaults = db.prepare('UPDATE items SET default_area_id = NULL WHERE default_area_id = ?').run(area.id).changes;
    }
  })();
  return { ...getAreaAdmin(area.id), cleared_defaults: clearedDefaults };
}

/** Geser urutan tampil lokasi (dir = -1 naik, +1 turun). */
function moveArea(id, dir) {
  const list = db.prepare('SELECT id FROM areas ORDER BY sort, id').all().map((r) => r.id);
  const i = list.indexOf(Number(id));
  if (i < 0) throw httpError(404, 'Lokasi tidak ditemukan.');
  const j = i + (dir < 0 ? -1 : 1);
  if (j < 0 || j >= list.length) return listAreasAdmin();
  [list[i], list[j]] = [list[j], list[i]];
  const upd = db.prepare('UPDATE areas SET sort = ? WHERE id = ?');
  db.transaction(() => list.forEach((aid, idx) => upd.run(idx + 1, aid)))();
  return listAreasAdmin();
}

/** Hapus permanen: hanya untuk lokasi yang belum pernah dipakai (tanpa stok & riwayat transaksi). */
function deleteArea(id) {
  const area = getAreaAdmin(id);
  if (!area) throw httpError(404, 'Lokasi tidak ditemukan.');
  if (area.stocked_items > 0 || area.tx_count > 0) {
    throw httpError(400, `${area.name} sudah punya riwayat transaksi, jadi tidak bisa dihapus. Gunakan "Nonaktifkan".`);
  }
  if (db.prepare('SELECT COUNT(*) AS n FROM areas WHERE active = 1 AND id <> ?').get(area.id).n === 0) {
    throw httpError(400, 'Minimal harus ada satu lokasi aktif.');
  }
  db.transaction(() => {
    db.prepare('UPDATE items SET default_area_id = NULL WHERE default_area_id = ?').run(area.id);
    db.prepare('UPDATE notifications SET area_id = NULL WHERE area_id = ?').run(area.id);
    db.prepare('DELETE FROM stock WHERE area_id = ?').run(area.id);
    db.prepare('DELETE FROM areas WHERE id = ?').run(area.id);
  })();
}

// ---------- Dokumen SDS / COA per jenis barang ----------
const storage = require('./storage');
const DOC_KINDS = { sds: 'SDS', coa: 'COA' };
const DOC_TYPES = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx'
};
const DOC_MAX_BYTES = 20 * 1024 * 1024;

function docKind(kind) {
  const k = String(kind || '').toLowerCase();
  if (!DOC_KINDS[k]) throw httpError(400, 'Jenis dokumen harus SDS atau COA.');
  return k;
}

/** Simpan / ganti dokumen SDS atau COA untuk satu barang. */
async function saveItemDoc(itemId, kind, { buffer, contentType, filename }) {
  const k = docKind(kind);
  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
  if (!item) throw httpError(404, 'Barang tidak ditemukan.');
  if (!buffer || !buffer.length) throw httpError(400, 'File kosong.');
  if (buffer.length > DOC_MAX_BYTES) throw httpError(400, 'Ukuran file maksimal 20 MB.');
  const type = String(contentType || '').split(';')[0].trim().toLowerCase();
  const ext = DOC_TYPES[type];
  if (!ext) throw httpError(400, 'Format file harus PDF, gambar (JPG/PNG/WEBP) atau Word.');
  const name = String(filename || `${DOC_KINDS[k]}-${item.code}.${ext}`).replace(/[\r\n"\\/]/g, '_').slice(0, 150);
  const key = `items/${item.id}/${k}-${Date.now()}.${ext}`;
  await storage.put(key, buffer, type);
  db.prepare(`UPDATE items SET ${k}_key = ?, ${k}_name = ?, ${k}_type = ?, ${k}_uploaded_at = datetime('now','localtime') WHERE id = ?`)
    .run(key, name, type, item.id);
  if (item[`${k}_key`]) storage.remove(item[`${k}_key`]).catch((e) => console.warn('[docs] hapus file lama gagal:', e.message));
  return getItem(item.id);
}

async function deleteItemDoc(itemId, kind) {
  const k = docKind(kind);
  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
  if (!item) throw httpError(404, 'Barang tidak ditemukan.');
  if (!item[`${k}_key`]) throw httpError(404, `${DOC_KINDS[k]} belum diupload.`);
  db.prepare(`UPDATE items SET ${k}_key = NULL, ${k}_name = NULL, ${k}_type = NULL, ${k}_uploaded_at = NULL WHERE id = ?`).run(item.id);
  await storage.remove(item[`${k}_key`]).catch((e) => console.warn('[docs] hapus file gagal:', e.message));
  return getItem(item.id);
}

/** Ambil isi dokumen: { buffer, type, name }. */
async function readItemDoc(itemId, kind) {
  const k = docKind(kind);
  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
  if (!item) throw httpError(404, 'Barang tidak ditemukan.');
  if (!item[`${k}_key`]) throw httpError(404, `${DOC_KINDS[k]} untuk ${item.name} belum diupload.`);
  const buffer = await storage.get(item[`${k}_key`]);
  if (!buffer) throw httpError(404, `File ${DOC_KINDS[k]} tidak ditemukan di penyimpanan.`);
  return { buffer, type: item[`${k}_type`] || 'application/octet-stream', name: item[`${k}_name`] };
}

module.exports = {
  listAreasAdmin, createArea, updateArea, moveArea, deleteArea,
  saveItemDoc, deleteItemDoc, readItemDoc, DOC_MAX_BYTES,
  stockStatus, listItems, getItem, getItemByCode, stockByArea, listAreas,
  recordTransaction, listTransactions, checkExpiry, usageSeries, dashboard, minStockList,
  listNotifications, httpError, today
};
