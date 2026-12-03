// Mengisi database dengan DATA CONTOH (barang, stok, riwayat 14 hari) supaya dashboard & grafik langsung terlihat.
// Jalankan: npm run seed:demo        (hanya untuk percobaan; hapus folder data/ untuk mulai dari kosong)
require('dotenv').config({ quiet: true });
const db = require('./db');
const inv = require('./inventory');
const { createNotification } = require('./notify');

if (db.prepare('SELECT COUNT(*) AS n FROM items').get().n > 0) {
  console.log('Database sudah berisi barang. Hapus folder data/ dulu jika ingin mengisi ulang data contoh.');
  process.exit(0);
}

const area = Object.fromEntries(db.prepare('SELECT code, id FROM areas').all().map((a) => [a.code, a.id]));

// [kode, nama, kategori, satuan, area, stok akhir, minimum, CAS, kelas bahaya, pemakaian per transaksi]
const ITEMS = [
  ['IPI-0001', 'Toluene AR', 'Pelarut', 'L', 'GJ', 24, 10, '108-88-3', 'Mudah terbakar', 2],
  ['IPI-0002', 'n-Heptane HPLC', 'Pelarut', 'L', 'JWM', 6, 8, '142-82-5', 'Mudah terbakar', 1],
  ['IPI-0003', 'Isooctane', 'Pelarut', 'L', 'JWM', 12, 6, '540-84-1', 'Mudah terbakar', 1],
  ['IPI-0004', 'Xylene', 'Pelarut', 'L', 'JWM', 3, 6, '1330-20-7', 'Mudah terbakar', 1],
  ['IPI-0005', 'Acetone', 'Pelarut', 'L', 'JWM', 18, 10, '67-64-1', 'Mudah terbakar', 2],
  ['IPI-0006', 'Methanol', 'Pelarut', 'L', 'JWM', 9, 8, '67-56-1', 'Mudah terbakar, toksik', 1],
  ['IPI-0007', 'Asam Sulfat 98%', 'Asam', 'L', 'JWK', 5, 4, '7664-93-9', 'Korosif', 0.5],
  ['IPI-0008', 'KOH 0,1 N alkoholik', 'Larutan standar', 'L', 'JWK', 2, 4, '1310-58-3', 'Korosif', 0.5],
  ['IPI-0009', 'Reagen Karl Fischer', 'Reagen', 'Btl', 'JWK', 7, 5, '', 'Mudah terbakar', 1],
  ['IPI-0010', 'Merkuri (Hg)', 'Logam berat', 'kg', 'JHG', 1.5, 1, '7439-97-6', 'Toksik', 0.1],
  ['IPI-0011', 'Termometer Hg ASTM', 'Alat ukur', 'Pcs', 'JHG', 4, 2, '', 'Mengandung Hg', 1],
  ['IPI-0012', 'Botol sampel 1 L', 'Consumable', 'Pcs', 'GJ', 340, 200, '', '', 12],
  ['IPI-0013', 'Kertas saring No. 42', 'Consumable', 'Box', 'GJ', 6, 5, '', '', 1],
  ['IPI-0014', 'Sarung tangan nitrile M', 'APD', 'Box', 'GJ', 9, 12, '', '', 1]
];
const USERS = ['Rina', 'Dedi', 'Yoga', 'Sari', 'Andi'];
const PURPOSE = ['ASTM D86', 'ASTM D1319', 'ASTM D4294', 'ASTM D664', 'ASTM D2700', 'ASTM D6304', 'ASTM D445'];

// generator acak yang selalu sama hasilnya
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const insItem = db.prepare(`INSERT INTO items (code, name, category, unit, cas, hazard, default_area_id, min_stock) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
const insTx = db.prepare(`INSERT INTO transactions (type, item_id, area_id, qty, batch, expiry, purpose, reference, note, user_name, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime', ?, ?))`);
const setStock = db.prepare('INSERT OR REPLACE INTO stock (item_id, area_id, qty) VALUES (?, ?, ?)');

db.transaction(() => {
  for (const [code, name, cat, unit, ar, finalQty, min, cas, haz, per] of ITEMS) {
    const id = insItem.run(code, name, cat, unit, cas || null, haz || null, area[ar], min).lastInsertRowid;
    const outs = [];
    for (let day = 13; day >= 0; day--) {
      let n = rnd() < 0.55 ? 1 : 0;
      if (day === 3 && code === 'IPI-0005') n = 9; // hari anomali: pemakaian Acetone melonjak
      if (day === 3 && ['IPI-0002', 'IPI-0004', 'IPI-0006'].includes(code)) n += 2;
      if (day === 6 || day === 13) n = 0; // akhir pekan
      for (let k = 0; k < n; k++) outs.push({ day, qty: per, hour: 8 + Math.floor(rnd() * 8) });
    }
    const totalOut = outs.reduce((s, o) => s + o.qty, 0);
    // stok awal 20 hari lalu
    insTx.run('IN', id, area[ar], finalQty + totalOut, 'LOT-' + (2400 + id), null, null, 'PO-' + (900 + id), 'Stok awal (data contoh)', 'Admin Lab', '-20 days', '+0 hours');
    for (const o of outs) {
      insTx.run('OUT', id, area[ar], o.qty, null, null, PURPOSE[Math.floor(rnd() * PURPOSE.length)], null, null,
        USERS[Math.floor(rnd() * USERS.length)], `-${o.day} days`, `+0 hours`);
    }
    setStock.run(id, area[ar], finalQty);
  }
  // tanggal kedaluwarsa contoh: reagen KF segera kedaluwarsa, sisanya tahun depan
  db.prepare("UPDATE transactions SET expiry = date('now','localtime','+300 days') WHERE type = 'IN'").run();
  db.prepare(`UPDATE transactions SET expiry = date('now','localtime','+11 days')
    WHERE type = 'IN' AND item_id = (SELECT id FROM items WHERE code = 'IPI-0009')`).run();
  db.prepare("UPDATE transactions SET expiry = NULL WHERE type = 'IN' AND item_id IN (SELECT id FROM items WHERE category IN ('Consumable','APD','Alat ukur'))").run();
  // rapikan jam transaksi agar tidak semua tepat jam sekarang
  db.prepare(`UPDATE transactions SET created_at = min(
    date(created_at) || ' ' || printf('%02d:%02d:00', 8 + (id * 7) % 9, (id * 13) % 60),
    datetime('now','localtime'))`).run();
})();

// Notifikasi awal
for (const it of inv.listItems()) {
  if (it.status_rank <= 1) {
    createNotification({
      level: it.status === 'critical' ? 'critical' : 'warning', kind: 'low_stock',
      message: `${it.name} tersisa ${it.total_stock} ${it.unit} (minimum ${it.min_stock} ${it.unit}). Saran order: ${it.suggested_order} ${it.unit}.`,
      itemId: it.id, areaId: it.default_area_id, dedupeKey: `low:${it.id}:${it.status}`
    });
  }
}
const anomalyDate = db.prepare("SELECT date('now','localtime','-3 days') AS d").get().d;
createNotification({
  level: 'warning', kind: 'anomaly',
  message: `Anomali pemakaian Acetone pada ${anomalyDate}: jauh di atas rata-rata harian (Lemari Justrite Water Merah).`,
  itemId: db.prepare("SELECT id FROM items WHERE code='IPI-0005'").get().id, areaId: area.JWM, dedupeKey: `anom:demo`
});
inv.checkExpiry();

console.log(`Data contoh selesai dibuat: ${ITEMS.length} barang + riwayat transaksi 14 hari.`);
