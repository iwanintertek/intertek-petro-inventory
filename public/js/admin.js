// Web admin: Dashboard, Stok per Lemari, Barang Masuk, Barang Keluar, Database Barang, Stok Minimum, Pengguna.
const root = document.getElementById('root');
const state = { areas: [], notif: { unread: 0, items: [] }, notifOpen: false, chart: null, chartArea: '', chartItem: '', stockArea: '' };

const ICON = {
  dashboard: '<rect x="3" y="3" width="7" height="9"/><rect x="14" y="3" width="7" height="5"/><rect x="14" y="12" width="7" height="9"/><rect x="3" y="16" width="7" height="5"/>',
  stock: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M4 12h16M10 7.5h4M10 16.5h4"/>',
  in: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  out: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  items: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  min: '<path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M17 11a3 3 0 1 0 0-6M22 21c0-3-2-5-5-5.5"/>',
  scan: '<path d="M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3M7 8v8M10 8v8M13 8v8M17 8v8"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>'
};
const svg = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${ICON[name]}</svg>`;

const PAGES = {
  dashboard: { title: 'Dashboard', sub: () => `Ringkasan stok ${state.areas.length} area penyimpanan`, render: renderDashboard },
  stock: { title: 'Stok per Lemari', sub: 'Posisi stok terkini di setiap area penyimpanan', render: renderStock },
  in: { title: 'Barang Masuk', sub: 'Catat penerimaan barang dengan scan barcode', render: (el) => renderTxPage(el, 'IN') },
  out: { title: 'Barang Keluar', sub: 'Catat pemakaian barang dengan scan barcode', render: (el) => renderTxPage(el, 'OUT') },
  items: { title: 'Database Jenis Barang', sub: 'Master data bahan kimia, consumable & alat', render: renderItems },
  min: { title: 'Stok Minimum (Buffer)', sub: 'Barang yang perlu segera dipesan ulang', render: renderMin },
  areas: { title: 'Lokasi Penyimpanan', sub: 'Tambah, ubah & urutkan lemari / area penyimpanan', render: renderAreas },
  users: { title: 'Pengguna', sub: 'Akun yang bisa login ke aplikasi', render: renderUsers }
};

// ---------- Start ----------
document.addEventListener('DOMContentLoaded', () => {
  if (!App.token) return renderLogin(root, boot);
  boot();
});

async function boot() {
  try {
    state.areas = await api('/areas');
  } catch (e) { return; }
  renderShell();
  window.addEventListener('hashchange', route);
  route();
  askNotificationPermission();
  startNotificationPolling((data) => { state.notif = data; renderNotifBadge(); });
}

function renderShell() {
  const u = App.user || {};
  const nav = [
    ['dashboard', 'Dashboard', 'dashboard'], ['stock', 'Stok per Lemari', 'stock'], ['in', 'Barang Masuk', 'in'],
    ['out', 'Barang Keluar', 'out'], ['items', 'Database Jenis Barang', 'items'], ['min', 'Stok Minimum', 'min']
  ];
  if (u.role === 'admin') nav.push(['areas', 'Lokasi Penyimpanan', 'stock'], ['users', 'Pengguna', 'users']);
  root.innerHTML = `
  <div class="shell">
    <aside class="sidebar no-print">
      <div class="brand"><div class="logo">IPI</div><div><b>Intertek Petro</b><span>Inventory Laboratorium</span></div></div>
      <nav class="nav" aria-label="Menu utama">
        ${nav.map(([k, label, icon]) => `<a class="nav-btn" href="#/${k}" data-nav="${k}">${svg(icon)}<span>${label}</span>${k === 'min' ? '<span class="badge" id="min-badge" hidden></span>' : ''}</a>`).join('')}
      </nav>
      <div class="nav" aria-label="Area penyimpanan">
        <span class="nav-label">AREA PENYIMPANAN</span>
        ${state.areas.map((a) => `<a class="nav-btn" style="font-size:13px" href="#/stock" data-area-link="${a.id}"><span style="width:10px;height:10px;border-radius:3px;background:${esc(a.color)};border:1px solid #ffffff55;flex:none"></span><span style="flex:1">${esc(a.name)}</span></a>`).join('')}
        <a class="nav-btn" style="font-size:13px" href="/m">${svg('phone', 16)}<span>Buka versi HP</span></a>
      </div>
      <div class="side-foot">
        <div class="avatar">${esc((u.name || '?').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase())}</div>
        <div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">${esc(u.name)}</div><div style="font-size:12px;color:var(--muted-2)">${u.role === 'admin' ? 'Admin' : 'Staff'}</div></div>
        <button class="btn-link" style="color:#fff;font-size:12px" id="logout-btn">Keluar</button>
      </div>
    </aside>
    <main class="main">
      <header class="topbar no-print">
        <div style="flex:1 1 260px"><h1 id="page-title"></h1><div class="sub" id="page-sub"></div></div>
        <form id="global-search" style="flex:0 1 280px" role="search"><label><span class="hidden">Cari barang</span><input class="inp" name="q" placeholder="Cari nama / kode barang…"></label></form>
        <button class="btn btn-primary" id="scan-btn">${svg('scan')}Scan Barcode</button>
        <button class="btn btn-light bell" id="bell-btn" aria-label="Notifikasi">${svg('bell', 20)}<span class="dot hidden" id="bell-dot"></span></button>
        <div class="card notif-panel hidden" id="notif-panel"></div>
      </header>
      <div class="content" id="page"></div>
    </main>
  </div>`;

  root.querySelector('#logout-btn').onclick = logout;
  root.querySelectorAll('[data-area-link]').forEach((a) => a.addEventListener('click', () => { state.stockArea = a.dataset.areaLink; }));
  root.querySelector('#bell-btn').onclick = () => { state.notifOpen = !state.notifOpen; renderNotifPanel(); };
  root.querySelector('#scan-btn').onclick = quickScan;
  root.querySelector('#global-search').onsubmit = (e) => {
    e.preventDefault();
    state.itemSearch = e.target.q.value.trim();
    if (location.hash === '#/items') route(); else location.hash = '#/items';
  };
}

function route() {
  const key = (location.hash.replace('#/', '') || 'dashboard').split('?')[0];
  const page = PAGES[key] || PAGES.dashboard;
  root.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === key));
  root.querySelector('#page-title').textContent = page.title;
  root.querySelector('#page-sub').textContent = typeof page.sub === 'function' ? page.sub() : page.sub;
  state.notifOpen = false;
  renderNotifPanel();
  if (state.chart) { state.chart.destroy(); state.chart = null; }
  const el = root.querySelector('#page');
  el.innerHTML = '<div class="empty">Memuat…</div>';
  page.render(el).catch((e) => { el.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; });
}

// ---------- Notifikasi ----------
function renderNotifBadge() {
  const dot = root.querySelector('#bell-dot');
  if (!dot) return;
  dot.textContent = state.notif.unread;
  dot.classList.toggle('hidden', !state.notif.unread);
  const low = state.notif.items.filter((n) => !n.is_read && n.kind === 'low_stock').length;
  const b = root.querySelector('#min-badge');
  if (b) { b.textContent = low; b.hidden = !low; }
  if (state.notifOpen) renderNotifPanel();
}
function renderNotifPanel() {
  const p = root.querySelector('#notif-panel');
  if (!p) return;
  p.classList.toggle('hidden', !state.notifOpen);
  if (!state.notifOpen) return;
  const items = state.notif.items;
  p.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px">
      <strong style="font-size:15px">Notifikasi</strong>
      ${state.notif.unread ? '<button class="btn-link" id="read-all" style="font-size:13px">Tandai semua dibaca</button>' : ''}
    </div>
    ${items.length ? items.map((n) => `
      <div class="notif-row ${n.is_read ? 'read' : ''}">
        ${levelPill(n)}
        <div style="flex:1;display:flex;flex-direction:column;gap:2px"><span style="font-size:13px">${esc(n.message)}</span><span class="muted" style="font-size:12px">${fmtDate(n.created_at)}</span></div>
        ${n.is_read ? '' : `<button class="btn-link" style="font-size:12px" data-read="${n.id}">Dibaca</button>`}
      </div>`).join('') : '<div class="empty">Tidak ada notifikasi.</div>'}`;
  p.querySelector('#read-all')?.addEventListener('click', async () => { await api('/notifications/read-all', { method: 'POST' }); refreshNotif(); });
  p.querySelectorAll('[data-read]').forEach((b) => b.onclick = async () => { await api(`/notifications/${b.dataset.read}/read`, { method: 'POST' }); refreshNotif(); });
}
async function refreshNotif() { state.notif = await api('/notifications?limit=30'); renderNotifBadge(); renderNotifPanel(); }

// ---------- Scan cepat dari topbar ----------
async function quickScan() {
  const code = await scanBarcode();
  if (!code) return;
  try {
    const it = await api('/items/code/' + encodeURIComponent(code));
    const m = openModal(`
      <div class="modal-head"><h2 style="font-size:18px">${esc(it.name)}</h2><button class="btn btn-light" data-close>Tutup</button></div>
      <div class="found"><span class="mono">${esc(it.code)}</span><div>Total stok <b>${fmtNum(it.total_stock)} ${esc(it.unit)}</b> · minimum ${fmtNum(it.min_stock)} · ${statusPill(it.status, it.status_label)}</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn btn-primary" href="#/in" data-go>Barang masuk</a><a class="btn btn-dark" href="#/out" data-go>Barang keluar</a>
      </div>`);
    m.querySelector('[data-close]').onclick = () => closeModal();
    m.querySelectorAll('[data-go]').forEach((a) => a.addEventListener('click', () => { state.prefillCode = it.code; closeModal(); }));
  } catch (e) {
    const m = openModal(`
      <div class="modal-head"><h2 style="font-size:18px">Barcode belum terdaftar</h2><button class="btn btn-light" data-close>Tutup</button></div>
      <p style="margin:0">Kode <span class="mono">${esc(code)}</span> belum ada di database.</p>
      <button class="btn btn-primary" id="reg-new">+ Registrasi sebagai barang baru</button>`);
    m.querySelector('[data-close]').onclick = () => closeModal();
    m.querySelector('#reg-new').onclick = () => openItemModal({ code });
  }
}

// ---------- Dashboard ----------
async function renderDashboard(el) {
  const q = new URLSearchParams();
  if (state.chartArea) q.set('area_id', state.chartArea);
  if (state.chartItem) q.set('item_id', state.chartItem);
  const [d, items] = await Promise.all([api('/dashboard?' + q), api('/items')]);
  const k = d.kpi;
  const u = d.usage;
  const anomalyIdx = u.anomalies.map((a, i) => (a ? i : -1)).filter((i) => i >= 0);
  const unitLabel = state.chartItem ? (items.find((i) => i.id === Number(state.chartItem))?.unit || 'unit') : 'transaksi';

  el.innerHTML = `
    <div class="grid-kpi">
      <div class="card kpi"><span class="k-label">Jenis barang terdaftar</span><span class="k-val">${k.item_count}</span><span class="k-sub">di ${d.areas.length} area penyimpanan</span></div>
      <div class="card kpi"><span class="k-label">Transaksi hari ini</span><span class="k-val">${k.tx_today}</span><span class="k-sub">${k.in_today} masuk · ${k.out_today} keluar</span></div>
      <div class="card kpi" style="${k.below_min ? 'border-color:#FDA29B' : ''}"><span class="k-label">Di bawah stok minimum</span><span class="k-val" style="${k.below_min ? 'color:var(--red)' : ''}">${k.below_min}</span><a href="#/min" class="k-sub" style="color:var(--navy)">Lihat daftar order</a></div>
      <div class="card kpi"><span class="k-label">Hari anomali (14 hari)</span><span class="k-val" style="${k.anomaly_days ? 'color:var(--gold-dark)' : ''}">${k.anomaly_days}</span><span class="k-sub">${k.expiring_soon} barang segera kedaluwarsa</span></div>
    </div>

    <div class="grid-areas">
      ${d.areas.map((a) => `
        <div class="card area-card"><div class="bar" style="background:${esc(a.color)}"></div>
          <div style="padding:16px;display:flex;flex-direction:column;gap:10px">
            <strong style="font-size:15px">${esc(a.name)}</strong>
            <div style="display:flex;gap:20px">
              <div><div style="font-size:22px;font-weight:700">${a.item_count}</div><div class="muted" style="font-size:12px">jenis barang</div></div>
              <div><div style="font-size:22px;font-weight:700;${a.low_count ? 'color:var(--red)' : ''}">${a.low_count}</div><div class="muted" style="font-size:12px">di bawah min.</div></div>
            </div>
            <a href="#/stock" data-area="${a.id}" style="font-size:13px;font-weight:600">Lihat stok →</a>
          </div></div>`).join('')}
    </div>

    <div class="row">
      <div class="card card-pad grow-2" style="display:flex;flex-direction:column;gap:14px">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;align-items:center">
          <div><div class="card-title">Grafik penggunaan harian</div><div class="muted" style="font-size:13px">${state.chartItem ? 'Jumlah keluar (' + esc(unitLabel) + ')' : 'Jumlah transaksi keluar'} per hari · 14 hari terakhir</div></div>
          <label style="min-width:200px"><span class="hidden">Pilih barang</span>
            <select class="inp" id="chart-item"><option value="">Semua barang (jumlah transaksi)</option>${items.map((i) => `<option value="${i.id}" ${String(i.id) === String(state.chartItem) ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select></label>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">
          <button class="chip ${!state.chartArea ? 'active' : ''}" data-chart-area="">Semua area</button>
          ${d.areas.map((a) => `<button class="chip ${String(a.id) === String(state.chartArea) ? 'active' : ''}" data-chart-area="${a.id}">${esc(a.short)}</button>`).join('')}
        </div>
        <div class="chart-box"><canvas id="usage-chart" aria-label="Grafik penggunaan harian" role="img"></canvas></div>
        <div style="display:flex;flex-wrap:wrap;gap:16px;font-size:12px" class="muted">
          <span style="display:flex;align-items:center;gap:6px"><span style="width:12px;height:12px;border-radius:3px;background:var(--navy)"></span>Normal</span>
          <span style="display:flex;align-items:center;gap:6px"><span style="width:12px;height:12px;border-radius:3px;background:var(--gold)"></span>Anomali (&gt; ${u.factor}× rata-rata)</span>
          <span style="display:flex;align-items:center;gap:6px"><span style="width:16px;border-top:2px dashed #98A2B3"></span>Rata-rata ${fmtNum(u.average)}</span>
        </div>
        ${anomalyIdx.length ? `<div class="alert">${svg('min', 20)}<div><strong>Anomali terdeteksi: ${anomalyIdx.map((i) => fmtDate(u.dates[i], false)).join(', ')}</strong><br>
          <span>Nilai ${anomalyIdx.map((i) => fmtNum(u.values[i])).join(', ')} vs rata-rata ${fmtNum(u.average)}. Cek riwayat barang keluar di tanggal tersebut.</span></div></div>` : ''}
      </div>
      <div class="card card-pad grow-1" style="display:flex;flex-direction:column;gap:8px">
        <div class="card-title">Perlu perhatian</div>
        ${d.notifications.length ? d.notifications.map((n) => `
          <div style="display:flex;gap:10px;padding:10px 0;border-bottom:1px solid var(--bg)">${levelPill(n)}
            <div><div style="font-size:13px">${esc(n.message)}</div><div class="muted" style="font-size:12px">${fmtDate(n.created_at)}</div></div></div>`).join('') : '<div class="empty">Semua aman, tidak ada peringatan.</div>'}
      </div>
    </div>

    <div class="row">
      <div class="card card-pad grow-1" style="display:flex;flex-direction:column;gap:14px">
        <div class="card-title">Paling sering dipakai (30 hari)</div>
        ${d.top_usage.length ? (() => { const max = Math.max(...d.top_usage.map((t) => t.n)); return d.top_usage.map((t) => `
          <div style="display:flex;flex-direction:column;gap:6px">
            <div style="display:flex;justify-content:space-between;font-size:13px"><span>${esc(t.name)}</span><span><strong>${t.n}× diambil</strong> <span class="muted">· ${fmtNum(t.qty)} ${esc(t.unit)}</span></span></div>
            <div class="level-bar"><div style="width:${Math.max(4, Math.round((t.n / max) * 100))}%;background:var(--navy)"></div></div>
          </div>`).join(''); })() : '<div class="empty">Belum ada data.</div>'}
      </div>
      <div class="card grow-2" style="overflow:hidden">
        <div class="card-head"><div class="card-title">Transaksi terakhir</div></div>
        ${txTable(d.recent, { showType: true })}
      </div>
    </div>`;

  el.querySelector('.alert svg')?.setAttribute('stroke', '#8A6410');
  el.querySelectorAll('[data-area]').forEach((a) => a.addEventListener('click', () => { state.stockArea = a.dataset.area; }));
  el.querySelectorAll('[data-chart-area]').forEach((b) => b.onclick = () => { state.chartArea = b.dataset.chartArea; route(); });
  el.querySelector('#chart-item').onchange = (e) => { state.chartItem = e.target.value; route(); };
  drawUsageChart(el.querySelector('#usage-chart'), u, unitLabel);
}

function drawUsageChart(canvas, u, unitLabel) {
  if (typeof Chart === 'undefined') { canvas.parentElement.innerHTML = '<div class="empty">Grafik tidak termuat (cek koneksi internet).</div>'; return; }
  state.chart = new Chart(canvas, {
    data: {
      labels: u.dates.map((d) => fmtDate(d, false).replace(/ \d{4}$/, '')),
      datasets: [
        { type: 'bar', label: unitLabel, data: u.values, backgroundColor: u.anomalies.map((a) => (a ? '#E6AF2E' : '#282F44')), borderRadius: 4, maxBarThickness: 36 },
        { type: 'line', label: 'Rata-rata', data: u.values.map(() => u.average), borderColor: '#98A2B3', borderDash: [6, 4], borderWidth: 2, pointRadius: 0 }
      ]
    },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { afterLabel: (c) => (c.datasetIndex === 0 && u.anomalies[c.dataIndex] ? 'Anomali' : '') } } },
      scales: { y: { beginAtZero: true, grid: { color: '#ECECEC' } }, x: { grid: { display: false } } }
    }
  });
}

function txTable(rows, { showType = false, showCode = false, showPurpose = false, showRef = false } = {}) {
  if (!rows.length) return '<div class="empty">Belum ada transaksi.</div>';
  return `<div class="table-wrap"><table class="tbl"><thead><tr>
    <th>Waktu</th>${showType ? '<th>Jenis</th>' : ''}${showCode ? '<th>Kode</th>' : ''}<th>Barang</th><th>Jumlah</th><th>Area</th>
    ${showRef ? '<th>Batch</th><th>Kedaluwarsa</th><th>Referensi</th>' : ''}${showPurpose ? '<th>Keperluan</th>' : ''}<th>Oleh</th></tr></thead><tbody>
    ${rows.map((t) => `<tr>
      <td class="muted">${fmtDate(t.created_at)}</td>${showType ? `<td>${typePill(t.type)}</td>` : ''}${showCode ? `<td class="mono">${esc(t.code)}</td>` : ''}
      <td>${esc(t.item_name)}</td><td>${qtyText(t)}</td><td>${esc(t.area_short)}</td>
      ${showRef ? `<td>${esc(t.batch || '—')}</td><td>${t.expiry ? fmtDate(t.expiry, false) : '—'}</td><td>${esc(t.reference || '—')}</td>` : ''}
      ${showPurpose ? `<td>${esc(t.purpose || '—')}</td>` : ''}<td>${esc(t.user_name || '—')}</td></tr>`).join('')}
  </tbody></table></div>`;
}

// ---------- Stok per Lemari ----------
async function renderStock(el) {
  const areaId = state.stockArea || '';
  const [rows, areas] = await Promise.all([api('/stock' + (areaId ? '?area_id=' + areaId : '')), api('/areas')]);
  state.areas = areas;
  const sel = areas.find((a) => String(a.id) === String(areaId));
  const total = areas.reduce((s, a) => s + a.item_count, 0);
  el.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:8px">
      <button class="chip ${!areaId ? 'active' : ''}" data-tab="" style="min-height:40px">Semua area · ${total}</button>
      ${areas.map((a) => `<button class="chip ${String(a.id) === String(areaId) ? 'active' : ''}" data-tab="${a.id}" style="min-height:40px">${esc(a.name)} · ${a.item_count}</button>`).join('')}
    </div>
    <div class="card" style="overflow:hidden;border-top:6px solid ${sel ? esc(sel.color) : 'var(--navy)'}">
      <div class="card-head">
        <div><div class="card-title" style="font-size:17px">${sel ? esc(sel.name) : 'Semua area penyimpanan'}</div><div class="muted" style="font-size:13px">${rows.length} baris stok</div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-light" id="exp-stock">Export CSV / Excel</button>
          <button class="btn btn-light" id="print-labels">Cetak label barcode</button>
          ${App.user?.role === 'admin' ? '<button class="btn btn-light" id="opname">Stock opname</button>' : ''}
        </div>
      </div>
      ${rows.length ? `<div class="table-wrap"><table class="tbl"><thead><tr>
        <th>Kode / Barcode</th><th>Nama barang</th><th>Kategori</th><th>Area</th><th>Stok di area</th><th>Total stok</th><th>Minimum</th><th>Status</th><th>Kedaluwarsa terdekat</th><th>Update</th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td class="mono">${esc(r.code)}</td><td style="font-weight:500">${esc(r.name)}</td><td class="muted">${esc(r.category || '—')}</td>
          <td>${esc(r.area_short)}</td><td style="font-weight:700">${fmtNum(r.qty)} ${esc(r.unit)}</td><td>${fmtNum(r.total_stock)} ${esc(r.unit)}</td>
          <td class="muted">${fmtNum(r.min_stock)} ${esc(r.unit)}</td><td>${statusPill(r.status, r.status_label)}</td>
          <td class="muted">${r.next_expiry ? fmtDate(r.next_expiry, false) : '—'}</td><td class="muted">${r.updated_at ? fmtDate(r.updated_at) : '—'}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">Belum ada barang di area ini.</div>'}
    </div>`;
  el.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { state.stockArea = b.dataset.tab; route(); });
  el.querySelector('#exp-stock').onclick = () => download('/export/stock.csv' + (areaId ? '?area_id=' + areaId : ''));
  el.querySelector('#print-labels').onclick = () => window.open('/label.html?codes=' + encodeURIComponent([...new Set(rows.map((r) => r.code))].join(',')), '_blank');
  el.querySelector('#opname')?.addEventListener('click', () => openOpnameModal(areaId || areas[0].id));
}

function openOpnameModal(areaId) {
  const m = openModal(`
    <div class="modal-head"><h2 style="font-size:18px">Stock opname (penyesuaian stok)</h2><button class="btn btn-light" data-close>Tutup</button></div>
    <p class="muted" style="margin:0;font-size:13px">Isi stok hasil hitung fisik. Selisihnya tercatat sebagai transaksi "Penyesuaian".</p>
    <form id="op-form" class="form-grid">
      <label class="full"><span class="lbl">Barcode / kode barang</span><div style="display:flex;gap:8px"><input class="inp mono" name="code" required><button type="button" class="btn btn-dark" data-scan>Scan</button></div></label>
      <label><span class="lbl">Area</span><select class="inp" name="area_id">${AREA_OPTIONS(state.areas, areaId)}</select></label>
      <label><span class="lbl">Stok fisik</span><input class="inp" type="number" step="any" min="0" name="qty" required></label>
      <label class="full"><span class="lbl">Catatan</span><input class="inp" name="note" placeholder="cth. Opname bulanan Desember"></label>
      <button class="btn btn-primary full">Simpan penyesuaian</button>
    </form>`);
  m.querySelector('[data-close]').onclick = () => closeModal();
  m.querySelector('[data-scan]').onclick = async () => { const c = await scanBarcode(); if (c) m.querySelector('[name=code]').value = c; };
  m.querySelector('#op-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/transactions', { method: 'POST', body: { ...formData(e.target), type: 'ADJ' } });
      closeModal(); toast('Stok disesuaikan.'); route(); refreshNotif();
    } catch (err) { toast(err.message, true); }
  };
}

// ---------- Barang masuk / keluar ----------
async function renderTxPage(el, type) {
  const isIn = type === 'IN';
  const history = await api(`/transactions?type=${type}&limit=50`);
  el.innerHTML = `
    <div class="row">
      <div class="card card-pad grow-1" style="display:flex;flex-direction:column;gap:16px">
        <div class="card-title">${isIn ? 'Input barang masuk' : 'Input barang keluar'}</div>
        <div class="scan-drop">
          ${svg('scan', 36)}
          <span class="muted" style="font-size:13px">Scan dengan kamera, atau klik kolom di bawah lalu tembak dengan scanner USB</span>
          <button class="btn btn-dark" id="cam-scan" type="button">Scan dengan kamera</button>
        </div>
        <form id="tx-form" class="form-grid">
          <label class="full"><span class="lbl">Barcode / kode barang</span><input class="inp mono" name="code" id="code-input" required autocomplete="off" placeholder="Scan atau ketik lalu Enter"></label>
          <div class="full" id="found"></div>
          <label><span class="lbl">Jumlah ${isIn ? 'masuk' : 'keluar'}</span><input class="inp" type="number" step="any" min="0" name="qty" required></label>
          <label><span class="lbl">Satuan</span><input class="inp" id="unit" disabled></label>
          <label class="full"><span class="lbl">${isIn ? 'Disimpan di' : 'Diambil dari'}</span><select class="inp" name="area_id">${AREA_OPTIONS(state.areas)}</select></label>
          ${isIn ? `
            <label><span class="lbl">No. batch / lot</span><input class="inp" name="batch" placeholder="cth. LOT-2411"></label>
            <label><span class="lbl">Tanggal kedaluwarsa</span><input class="inp" type="date" name="expiry"></label>
            <label class="full"><span class="lbl">No. PO / supplier</span><input class="inp" name="reference" placeholder="cth. PO-0912 / nama supplier"></label>`
          : `<label class="full"><span class="lbl">Keperluan / metode uji</span><input class="inp" name="purpose" placeholder="cth. ASTM D86" list="purposes"></label>
            <datalist id="purposes"><option>ASTM D86</option><option>ASTM D445</option><option>ASTM D664</option><option>ASTM D1319</option><option>ASTM D2700</option><option>ASTM D4294</option><option>ASTM D6304</option></datalist>`}
          <label class="full"><span class="lbl">Catatan</span><input class="inp" name="note" placeholder="opsional"></label>
          <button class="btn btn-primary full" id="save-btn">Simpan barang ${isIn ? 'masuk' : 'keluar'}</button>
        </form>
      </div>
      <div class="card grow-2" style="overflow:hidden">
        <div class="card-head"><div class="card-title">Riwayat barang ${isIn ? 'masuk' : 'keluar'}</div>
          <button class="btn btn-light" id="exp-tx">Export CSV</button></div>
        <div id="history">${txTable(history, { showCode: true, showPurpose: !isIn, showRef: isIn })}</div>
      </div>
    </div>`;

  const form = el.querySelector('#tx-form');
  const codeInput = form.querySelector('#code-input');
  const found = el.querySelector('#found');
  let current = null;

  async function lookup(code) {
    current = null;
    found.innerHTML = '';
    if (!code) return;
    try {
      const it = await api('/items/code/' + encodeURIComponent(code));
      current = it;
      codeInput.value = it.code;
      form.querySelector('#unit').value = it.unit;
      if (it.default_area_id) form.area_id.value = it.default_area_id;
      // untuk barang keluar, pilih area yang memang ada stoknya
      if (!isIn && !(it.stock_by_area[form.area_id.value] > 0)) {
        const withStock = Object.entries(it.stock_by_area).find(([, q]) => q > 0);
        if (withStock) form.area_id.value = withStock[0];
      }
      const perArea = state.areas.filter((a) => it.stock_by_area[a.id]).map((a) => `${esc(a.short)}: ${fmtNum(it.stock_by_area[a.id])}`).join(' · ') || 'belum ada stok';
      const warn = it.status_rank <= 1;
      found.innerHTML = `<div class="found ${warn ? 'warn' : ''}"><span class="mono" style="background:#fff;border-radius:6px;padding:4px 8px">${esc(it.code)}</span>
        <div><strong>${esc(it.name)}</strong> ${statusPill(it.status, it.status_label)}<div class="muted" style="font-size:12px">Total ${fmtNum(it.total_stock)} ${esc(it.unit)} (min ${fmtNum(it.min_stock)}) · ${perArea}</div></div></div>`;
      form.qty.focus();
    } catch (e) {
      found.innerHTML = `<div class="found warn"><div><strong>${esc(e.message)}</strong><br><button type="button" class="btn-link" id="reg-new">+ Registrasi sebagai barang baru</button></div></div>`;
      found.querySelector('#reg-new').onclick = () => openItemModal({ code }, () => lookup(code));
    }
  }

  codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lookup(codeInput.value.trim()); } });
  codeInput.addEventListener('change', () => lookup(codeInput.value.trim()));
  el.querySelector('#cam-scan').onclick = async () => { const c = await scanBarcode(); if (c) { codeInput.value = c; lookup(c); } };
  el.querySelector('#exp-tx').onclick = () => download('/export/transactions.csv?type=' + type);
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!current) { await lookup(codeInput.value.trim()); if (!current) return; }
    const btn = form.querySelector('#save-btn');
    btn.disabled = true;
    try {
      const r = await api('/transactions', { method: 'POST', body: { ...formData(form), code: current.code, type } });
      toast(`${isIn ? 'Barang masuk' : 'Barang keluar'} tersimpan: ${r.item.name} (stok sekarang ${fmtNum(r.item.total_stock)} ${r.item.unit})`);
      if (r.item.status_rank <= 1) toast(`Perhatian: ${r.item.name} ${r.item.status_label.toLowerCase()} — notifikasi dikirim.`, true);
      form.reset(); found.innerHTML = ''; current = null; codeInput.focus();
      el.querySelector('#history').innerHTML = txTable(await api(`/transactions?type=${type}&limit=50`), { showCode: true, showPurpose: !isIn, showRef: isIn });
      refreshNotif();
    } catch (err) { toast(err.message, true); }
    btn.disabled = false;
  };

  if (state.prefillCode) { codeInput.value = state.prefillCode; lookup(state.prefillCode); state.prefillCode = null; }
  else codeInput.focus();
}

// ---------- Database jenis barang ----------
async function renderItems(el) {
  const q = state.itemSearch || '';
  const items = await api('/items?q=' + encodeURIComponent(q));
  const isAdmin = App.user?.role === 'admin';
  el.innerHTML = `
    <div class="card" style="overflow:hidden">
      <div class="card-head">
        <div><div class="card-title" style="font-size:17px">Master data jenis barang</div><div class="muted" style="font-size:13px">${items.length} jenis ${q ? `cocok dengan "${esc(q)}" · <button class="btn-link" id="clear-q">hapus filter</button>` : 'terdaftar'} · setiap jenis punya barcode sendiri</div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-light" id="print-all">Cetak label barcode</button>
          <button class="btn btn-primary" id="new-item">+ Registrasi barang baru</button>
        </div>
      </div>
      ${items.length ? `<div class="table-wrap"><table class="tbl"><thead><tr>
        <th>Kode / Barcode</th><th>Nama barang</th><th>Kategori</th><th>No. CAS</th><th>Satuan</th><th>Lokasi default</th><th>Kelas bahaya</th><th>Stok min.</th><th>Total stok</th><th>SDS / COA</th>${isAdmin ? '<th></th>' : ''}</tr></thead><tbody>
        ${items.map((r) => `<tr><td class="mono">${esc(r.code)}</td><td style="font-weight:500">${esc(r.name)}</td><td class="muted">${esc(r.category || '—')}</td>
          <td class="mono muted">${esc(r.cas || '—')}</td><td>${esc(r.unit)}</td><td>${esc(r.default_area_short || '—')}</td><td>${esc(r.hazard || '—')}</td>
          <td>${fmtNum(r.min_stock)} ${esc(r.unit)}</td><td>${fmtNum(r.total_stock)} ${esc(r.unit)} ${statusPill(r.status, r.status_label)}</td>
          <td><div class="doc-cell">${DOC_KINDS.map(([k, l]) => docButtons(r, k, l, isAdmin)).join('')}</div></td>
          ${isAdmin ? `<td><button class="btn-link" data-edit="${r.id}">Edit</button></td>` : ''}</tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">Belum ada barang. Klik "Registrasi barang baru".</div>'}
    </div>`;
  el.querySelector('#new-item').onclick = () => openItemModal({}, route);
  el.querySelector('#clear-q')?.addEventListener('click', () => { state.itemSearch = ''; root.querySelector('#global-search').q.value = ''; route(); });
  el.querySelector('#print-all').onclick = () => window.open('/label.html?codes=' + encodeURIComponent(items.map((i) => i.code).join(',')), '_blank');
  el.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => openItemModal(items.find((i) => i.id === Number(b.dataset.edit)), route));
  el.querySelectorAll('[data-doc-up]').forEach((b) => b.onclick = async () => {
    const [id, kind] = b.dataset.docUp.split(':');
    const label = kind.toUpperCase();
    b.disabled = true; b.textContent = 'Mengupload…';
    try {
      const it = await pickAndUploadDoc({ id }, kind);
      if (it) { toast(`${label} untuk ${it.name} tersimpan.`); route(); return; }
    } catch (err) { toast(err.message, true); }
    route();
  });
  el.querySelectorAll('[data-doc-del]').forEach((b) => b.onclick = async () => {
    const [id, kind] = b.dataset.docDel.split(':');
    const it = items.find((i) => i.id === Number(id));
    if (!window.confirm(`Hapus ${kind.toUpperCase()} untuk ${it.name}?`)) return;
    try { await api(`/items/${id}/docs/${kind}`, { method: 'DELETE' }); toast(`${kind.toUpperCase()} dihapus.`); route(); }
    catch (err) { toast(err.message, true); }
  });
}

/** Tombol dokumen SDS/COA di tabel database barang. */
function docButtons(item, kind, label, isAdmin) {
  if (item[kind + '_key']) {
    return `<div class="doc-row"><a class="doc-chip has" href="${docUrl(item, kind)}" target="_blank" rel="noopener" title="${esc(item[kind + '_name'])} · diupload ${esc(fmtDate(item[kind + '_uploaded_at']))}">${label}</a>
      ${isAdmin ? `<button class="btn-link" data-doc-up="${item.id}:${kind}" title="Ganti file ${label}">Ganti</button><button class="btn-link doc-del" data-doc-del="${item.id}:${kind}" title="Hapus ${label}">Hapus</button>` : ''}</div>`;
  }
  return isAdmin
    ? `<div class="doc-row"><button class="doc-chip up" data-doc-up="${item.id}:${kind}">↑ Upload ${label}</button></div>`
    : `<div class="doc-row"><span class="muted" style="font-size:12px">${label}: —</span></div>`;
}

function openItemModal(item = {}, onSaved) {
  const editing = !!item.id;
  const m = openModal(`
    <div class="modal-head"><h2 style="font-size:18px">${editing ? 'Edit barang' : 'Registrasi barang baru'}</h2><button class="btn btn-light" data-close>Tutup</button></div>
    <form id="item-form" style="display:flex;flex-direction:column;gap:14px">
      ${itemFormHtml(state.areas, item)}
      ${editing ? `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="active_cb" ${item.active ? 'checked' : ''}> Barang aktif</label>` : ''}
      <button class="btn btn-primary">${editing ? 'Simpan perubahan' : 'Daftarkan barang'}</button>
    </form>`);
  m.querySelector('[data-close]').onclick = () => closeModal();
  bindItemFormScan(m);
  m.querySelector('#item-form').onsubmit = async (e) => {
    e.preventDefault();
    const body = formData(e.target);
    if (editing) body.active = e.target.active_cb.checked;
    try {
      const it = await api(editing ? `/items/${item.id}` : '/items', { method: editing ? 'PUT' : 'POST', body });
      closeModal();
      toast(editing ? 'Perubahan disimpan.' : `Barang terdaftar dengan barcode ${it.code}.`);
      if (!editing && confirmPrint(it)) window.open('/label.html?codes=' + encodeURIComponent(it.code), '_blank');
      onSaved?.(it);
    } catch (err) { toast(err.message, true); }
  };
}
function confirmPrint(it) { return window.confirm(`Cetak label barcode untuk ${it.name} (${it.code})?`); }

// ---------- Stok minimum ----------
async function renderMin(el) {
  const rows = await api('/min-stock');
  const count = (k) => rows.filter((r) => r.status === k).length;
  const barColor = { critical: '#D92D20', low: '#E6AF2E', near: '#2E90FA', safe: '#282F44' };
  el.innerHTML = `
    <div class="grid-kpi">
      <div class="card kpi"><span class="pill pill-critical" style="align-self:flex-start">Kritis</span><span class="k-val">${count('critical')}</span><span class="k-sub">stok ≤ 50% dari minimum</span></div>
      <div class="card kpi"><span class="pill pill-low" style="align-self:flex-start">Di bawah min.</span><span class="k-val">${count('low')}</span><span class="k-sub">stok di bawah buffer</span></div>
      <div class="card kpi"><span class="pill pill-near" style="align-self:flex-start">Mendekati</span><span class="k-val">${count('near')}</span><span class="k-sub">stok &lt; 125% dari minimum</span></div>
    </div>
    <div class="card" style="overflow:hidden">
      <div class="card-head">
        <div><div class="card-title" style="font-size:17px">Stok buffer / minimum</div><div class="muted" style="font-size:13px">Urut dari yang paling kritis${App.user?.role === 'admin' ? ' · klik angka minimum untuk mengubah' : ''}</div></div>
        <button class="btn btn-primary" id="order-csv">Export daftar order</button>
      </div>
      ${rows.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Barang</th><th>Lokasi</th><th>Stok / Minimum</th><th style="min-width:180px">Level</th><th>Status</th><th>Saran order</th></tr></thead><tbody>
        ${rows.map((r) => `<tr>
          <td><div style="font-weight:500">${esc(r.name)}</div><div class="mono muted" style="font-size:12px">${esc(r.code)}</div></td>
          <td>${esc(r.default_area_short || '—')}</td>
          <td><strong>${fmtNum(r.total_stock)}</strong> / ${App.user?.role === 'admin' ? `<button class="btn-link" data-min="${r.id}">${fmtNum(r.min_stock)}</button>` : fmtNum(r.min_stock)} ${esc(r.unit)}</td>
          <td><div class="level-bar"><div style="width:${Math.min(100, Math.round((r.total_stock / (r.min_stock * 1.5)) * 100))}%;background:${barColor[r.status]}"></div></div></td>
          <td>${statusPill(r.status, r.status_label)}</td>
          <td style="font-weight:600">${r.suggested_order ? fmtNum(r.suggested_order) + ' ' + esc(r.unit) : '—'}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">Belum ada barang dengan stok minimum. Atur di Database Jenis Barang.</div>'}
    </div>`;
  el.querySelector('#order-csv').onclick = () => download('/export/min-stock.csv');
  el.querySelectorAll('[data-min]').forEach((b) => b.onclick = async () => {
    const it = rows.find((r) => r.id === Number(b.dataset.min));
    const v = window.prompt(`Stok minimum baru untuk ${it.name} (${it.unit}):`, it.min_stock);
    if (v === null || v === '' || isNaN(Number(v))) return;
    try { await api(`/items/${it.id}`, { method: 'PUT', body: { min_stock: Number(v) } }); toast('Stok minimum diperbarui.'); route(); } catch (e) { toast(e.message, true); }
  });
}

// ---------- Pengguna ----------
// ---------- Lokasi penyimpanan (admin) ----------
const AREA_COLORS = ['#282F44', '#5A6178', '#98A2B3', '#E6AF2E', '#F5D061', '#2E90FA', '#12B76A', '#7A5AF8', '#F79009', '#D92D20'];

/** Muat ulang daftar lokasi aktif lalu gambar ulang sidebar & halaman. */
async function reloadAreas() {
  state.areas = await api('/areas');
  renderShell();
  renderNotifBadge();
  route();
}

async function renderAreas(el) {
  const areas = await api('/areas/manage');
  el.innerHTML = `
    <div class="row">
      <div class="card grow-2" style="overflow:hidden">
        <div class="card-head"><div><div class="card-title">Daftar lokasi</div>
          <div class="muted" style="font-size:13px">${areas.filter((a) => a.active).length} aktif dari ${areas.length} lokasi · urutan di sini = urutan di menu & pilihan lokasi</div></div></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Urutan</th><th>Lokasi</th><th>Kode</th><th>Isi</th><th>Status</th><th></th></tr></thead><tbody>
          ${areas.map((a, i) => `<tr style="${a.active ? '' : 'opacity:.6'}">
            <td><div style="display:flex;gap:4px">
              <button class="btn btn-light area-move" data-move="${a.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Naikkan ${esc(a.name)}">▲</button>
              <button class="btn btn-light area-move" data-move="${a.id}" data-dir="1" ${i === areas.length - 1 ? 'disabled' : ''} aria-label="Turunkan ${esc(a.name)}">▼</button></div></td>
            <td><div style="display:flex;gap:10px;align-items:center"><span class="area-swatch" style="background:${esc(a.color)}"></span>
              <div><div style="font-weight:600">${esc(a.name)}</div><div class="muted" style="font-size:12px">Singkat: ${esc(a.short)}</div></div></div></td>
            <td class="mono">${esc(a.code)}</td>
            <td style="font-size:13px">${a.stocked_items} jenis barang<br><span class="muted">${a.tx_count} transaksi</span></td>
            <td>${a.active ? statusPill('safe', 'Aktif') : '<span class="pill" style="background:var(--bg);color:var(--muted)">Nonaktif</span>'}</td>
            <td><div style="display:flex;gap:12px;flex-wrap:wrap">
              <button class="btn-link" data-edit-area="${a.id}">Edit</button>
              <button class="btn-link" data-toggle-area="${a.id}">${a.active ? 'Nonaktifkan' : 'Aktifkan'}</button>
              ${a.tx_count === 0 && a.stocked_items === 0 ? `<button class="btn-link" data-del-area="${a.id}">Hapus</button>` : ''}</div></td></tr>`).join('')}
        </tbody></table></div>
      </div>
      <form class="card card-pad grow-1" id="area-form" style="display:flex;flex-direction:column;gap:12px">
        <div class="card-title">Tambah lokasi baru</div>
        ${areaFormFields({ color: AREA_COLORS[areas.length % AREA_COLORS.length] })}
        <button class="btn btn-primary">Tambah lokasi</button>
        <p class="muted" style="margin:0;font-size:12px">Lokasi yang sudah punya riwayat transaksi tidak bisa dihapus, hanya dinonaktifkan (stoknya harus 0).</p>
      </form>
    </div>`;
  bindAreaForm(el.querySelector('#area-form'));
  el.querySelector('#area-form').onsubmit = async (e) => {
    e.preventDefault();
    try { const a = await api('/areas', { method: 'POST', body: formData(e.target) }); toast(`Lokasi ${a.name} ditambahkan.`); reloadAreas(); }
    catch (err) { toast(err.message, true); }
  };
  el.querySelectorAll('[data-move]').forEach((b) => b.onclick = async () => {
    try { await api(`/areas/${b.dataset.move}/move`, { method: 'POST', body: { dir: Number(b.dataset.dir) } }); reloadAreas(); }
    catch (err) { toast(err.message, true); }
  });
  el.querySelectorAll('[data-edit-area]').forEach((b) => b.onclick = () => openAreaModal(areas.find((a) => a.id === Number(b.dataset.editArea))));
  el.querySelectorAll('[data-toggle-area]').forEach((b) => b.onclick = async () => {
    const a = areas.find((x) => x.id === Number(b.dataset.toggleArea));
    if (a.active && !window.confirm(`Nonaktifkan ${a.name}?\nLokasi ini tidak bisa dipilih lagi untuk barang masuk/keluar. Riwayat transaksinya tetap tersimpan.${a.default_items ? `\n${a.default_items} barang dengan lokasi default di sini akan dikosongkan lokasi default-nya.` : ''}`)) return;
    try {
      const r = await api(`/areas/${a.id}`, { method: 'PUT', body: { active: !a.active } });
      toast(`${a.name} ${r.active ? 'diaktifkan' : 'dinonaktifkan'}.${r.cleared_defaults ? ` Lokasi default ${r.cleared_defaults} barang dikosongkan.` : ''}`);
      reloadAreas();
    } catch (err) { toast(err.message, true); }
  });
  el.querySelectorAll('[data-del-area]').forEach((b) => b.onclick = async () => {
    const a = areas.find((x) => x.id === Number(b.dataset.delArea));
    if (!window.confirm(`Hapus lokasi ${a.name} secara permanen?`)) return;
    try { await api(`/areas/${a.id}`, { method: 'DELETE' }); toast(`Lokasi ${a.name} dihapus.`); reloadAreas(); }
    catch (err) { toast(err.message, true); }
  });
}

function areaFormFields(a = {}) {
  return `
    <label><span class="lbl">Nama lokasi *</span><input class="inp" name="name" required maxlength="80" value="${esc(a.name || '')}" placeholder="cth. Lemari Asam Lab 2"></label>
    <label><span class="lbl">Nama singkat (untuk tombol & tabel)</span><input class="inp" name="short" maxlength="24" value="${esc(a.short || '')}" placeholder="cth. Asam Lab 2"></label>
    <label><span class="lbl">Kode * (2–10 huruf/angka)</span><input class="inp mono" name="code" required maxlength="10" value="${esc(a.code || '')}" placeholder="cth. LAB2" style="text-transform:uppercase" autocomplete="off"></label>
    <div><span class="lbl">Warna penanda</span>
      <div class="area-colors">${AREA_COLORS.map((c) => `<button type="button" class="area-color ${c.toLowerCase() === String(a.color || '').toLowerCase() ? 'active' : ''}" data-color="${c}" style="background:${c}" aria-label="Warna ${c}"></button>`).join('')}
        <input type="color" name="color" value="${esc(a.color || '#282F44')}" aria-label="Warna lain"></div></div>`;
}
function bindAreaForm(form) {
  const input = form.querySelector('[name=color]');
  const mark = () => form.querySelectorAll('[data-color]').forEach((b) => b.classList.toggle('active', b.dataset.color.toLowerCase() === input.value.toLowerCase()));
  form.querySelectorAll('[data-color]').forEach((b) => b.onclick = () => { input.value = b.dataset.color; mark(); });
  input.oninput = mark;
}
function openAreaModal(a) {
  const m = openModal(`
    <div class="modal-head"><h2 style="font-size:18px">Edit lokasi</h2><button class="btn btn-light" data-close>Tutup</button></div>
    <form id="area-edit" style="display:flex;flex-direction:column;gap:12px">
      ${areaFormFields(a)}
      <button class="btn btn-primary">Simpan perubahan</button>
    </form>`);
  m.querySelector('[data-close]').onclick = () => closeModal();
  const form = m.querySelector('#area-edit');
  bindAreaForm(form);
  form.onsubmit = async (e) => {
    e.preventDefault();
    try { await api(`/areas/${a.id}`, { method: 'PUT', body: formData(form) }); closeModal(); toast('Perubahan lokasi disimpan.'); reloadAreas(); }
    catch (err) { toast(err.message, true); }
  };
}

async function renderUsers(el) {
  const users = await api('/users');
  el.innerHTML = `
    <div class="row">
      <div class="card grow-2" style="overflow:hidden">
        <div class="card-head"><div class="card-title">Daftar pengguna</div></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Nama</th><th>Username</th><th>Peran</th><th>Status</th><th></th></tr></thead><tbody>
          ${users.map((u) => `<tr><td>${esc(u.name)}</td><td class="mono">${esc(u.username)}</td><td>${u.role === 'admin' ? 'Admin' : 'Staff'}</td>
            <td>${u.active ? statusPill('safe', 'Aktif') : statusPill('critical', 'Nonaktif')}</td>
            <td style="display:flex;gap:12px"><button class="btn-link" data-pw="${u.id}">Reset password</button>${u.id !== App.user.id ? `<button class="btn-link" data-toggle="${u.id}" data-active="${u.active}">${u.active ? 'Nonaktifkan' : 'Aktifkan'}</button><button class="btn-link" style="color:var(--red)" data-del="${u.id}" data-name="${esc(u.name)}">Hapus akun</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>
      </div>
      <form class="card card-pad grow-1" id="user-form" style="display:flex;flex-direction:column;gap:12px">
        <div class="card-title">Tambah pengguna</div>
        <label><span class="lbl">Nama lengkap</span><input class="inp" name="name" required></label>
        <label><span class="lbl">Username</span><input class="inp" name="username" required autocomplete="off"></label>
        <label><span class="lbl">Password (min. 6 karakter)</span><input class="inp" type="password" name="password" required minlength="6" autocomplete="new-password"></label>
        <label><span class="lbl">Peran</span><select class="inp" name="role"><option value="staff">Staff (scan masuk/keluar, registrasi)</option><option value="admin">Admin (semua akses)</option></select></label>
        <button class="btn btn-primary">Tambah pengguna</button>
      </form>
    </div>`;
  el.querySelector('#user-form').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/users', { method: 'POST', body: formData(e.target) }); toast('Pengguna ditambahkan.'); route(); } catch (err) { toast(err.message, true); }
  };
  el.querySelectorAll('[data-pw]').forEach((b) => b.onclick = async () => {
    const pw = window.prompt('Password baru (min. 6 karakter):');
    if (!pw) return;
    try { await api(`/users/${b.dataset.pw}`, { method: 'PUT', body: { password: pw } }); toast('Password diganti.'); } catch (e) { toast(e.message, true); }
  });
  el.querySelectorAll('[data-toggle]').forEach((b) => b.onclick = async () => {
    try { await api(`/users/${b.dataset.toggle}`, { method: 'PUT', body: { active: b.dataset.active !== '1' } }); route(); } catch (e) { toast(e.message, true); }
  });
  el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    if (!window.confirm(`Hapus akun ${b.dataset.name} secara permanen?\nRiwayat transaksinya tetap tersimpan. Jika hanya ingin memblokir login sementara, pilih "Nonaktifkan".`)) return;
    try { await api(`/users/${b.dataset.del}`, { method: 'DELETE' }); toast('Akun dihapus.'); route(); } catch (e) { toast(e.message, true); }
  });
}
