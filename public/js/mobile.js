// Versi HP: halaman sederhana untuk scan barang masuk/keluar, registrasi barang baru, cek stok, notifikasi.
const root = document.getElementById('root');
const S = { screen: 'home', mode: 'OUT', item: null, areas: [], notif: { unread: 0, items: [] }, last: null };

const IC = {
  in: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  out: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  home: '<path d="M3 11l9-8 9 8v10H3z"/>',
  scan: '<path d="M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3M7 8v8M10 8v8M13 8v8M17 8v8"/>',
  stock: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M4 12h16"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  check: '<path d="M5 12l5 5L20 7"/>'
};
const ic = (n, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${IC[n]}</svg>`;

document.addEventListener('DOMContentLoaded', () => {
  if (!App.token) return renderLogin(root, boot, 'Versi HP');
  boot();
});

async function boot() {
  try { S.areas = await api('/areas'); } catch { return; }
  askNotificationPermission();
  startNotificationPolling((d) => { S.notif = d; updateBell(); if (S.screen === 'home' || S.screen === 'notif') render(); }, 60000);
  render();
}

function go(screen, extra = {}) { Object.assign(S, { screen }, extra); render(); window.scrollTo(0, 0); }

const TITLES = {
  home: ['Intertek Petro Inventory', () => 'Halo, ' + (App.user?.name || '')],
  tx: [() => (S.mode === 'IN' ? 'Barang Masuk' : 'Barang Keluar'), 'Scan barcode pada kemasan'],
  reg: ['Registrasi Barang Baru', 'Tambah jenis barang ke database'],
  stock: ['Cek Stok', 'Cari barang atau scan barcode'],
  notif: ['Notifikasi', 'Stok minimum, anomali, kedaluwarsa'],
  done: ['Berhasil', 'Data sudah masuk ke sistem']
};
const val = (v) => (typeof v === 'function' ? v() : v);

function render() {
  const [t, sub] = TITLES[S.screen];
  root.innerHTML = `
  <div class="m-app">
    <header class="m-head">
      ${S.screen === 'home' ? '<div class="logo" style="width:40px;height:40px">IPI</div>' : `<button class="m-icon-btn" id="back" aria-label="Kembali">${ic('back', 20)}</button>`}
      <div class="t"><b>${esc(val(t))}</b><span>${esc(val(sub))}</span></div>
      <button class="m-icon-btn" id="bell" aria-label="Notifikasi">${ic('bell', 20)}<span class="dot" id="bell-dot" ${S.notif.unread ? '' : 'hidden'}>${S.notif.unread}</span></button>
    </header>
    <main class="m-body" id="body"></main>
    <nav class="m-tabs" aria-label="Menu">
      ${[['home', 'Beranda', 'home'], ['scan', 'Scan', 'scan'], ['stock', 'Stok', 'stock'], ['notif', 'Notifikasi', 'bell']].map(([k, l, i]) =>
        `<button class="m-tab ${(S.screen === k || (k === 'scan' && S.screen === 'tx')) ? 'active' : ''}" data-tab="${k}">${ic(i)}${l}</button>`).join('')}
    </nav>
  </div>`;
  root.querySelector('#back')?.addEventListener('click', () => go('home'));
  root.querySelector('#bell').onclick = () => go('notif');
  root.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => {
    const k = b.dataset.tab;
    if (k === 'scan') go('tx', { mode: 'OUT', item: null }); else go(k);
  });
  const body = root.querySelector('#body');
  ({ home: renderHome, tx: renderTx, reg: renderReg, stock: renderStockLookup, notif: renderNotif, done: renderDone })[S.screen](body);
}

function updateBell() {
  const d = root.querySelector('#bell-dot');
  if (d) { d.textContent = S.notif.unread; d.hidden = !S.notif.unread; }
}

// ---------- Beranda ----------
async function renderHome(el) {
  const alerts = S.notif.items.filter((n) => !n.is_read).slice(0, 4);
  el.innerHTML = `
    <button class="big" data-go="IN" style="background:var(--gold);color:var(--navy)">
      <span class="ic" style="background:var(--navy);color:var(--gold)">${ic('in', 24)}</span>
      <span><strong>Barang Masuk</strong><span class="s">Scan barcode lalu isi jumlah</span></span></button>
    <button class="big" data-go="OUT" style="background:var(--navy);color:#fff">
      <span class="ic" style="background:var(--gold);color:var(--navy)">${ic('out', 24)}</span>
      <span><strong>Barang Keluar</strong><span class="s" style="color:#CDCDCD">Scan barcode barang yang diambil</span></span></button>
    <button class="big" id="go-reg" style="background:#fff;color:var(--navy);border:1px solid var(--line)">
      <span class="ic" style="background:var(--bg)">${ic('plus', 24)}</span>
      <span><strong>Registrasi Barang Baru</strong><span class="s muted">Daftarkan jenis barang &amp; cetak barcode</span></span></button>
    <div class="m-section"><strong>Perlu perhatian</strong><button class="btn-link" id="see-all" style="font-size:13px">Lihat semua</button></div>
    <div class="m-list">${alerts.length ? alerts.map((n) => `<div>${levelPill(n)}<span>${esc(n.message)}</span></div>`).join('') : '<div class="muted">Tidak ada peringatan.</div>'}</div>
    <strong style="font-size:15px;margin-top:4px">Aktivitas saya terakhir</strong>
    <div class="m-list" id="mine"><div class="muted">Memuat…</div></div>
    <a href="/" class="muted" style="font-size:13px;text-align:center">Buka versi web (dashboard lengkap)</a>`;
  el.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => go('tx', { mode: b.dataset.go, item: null }));
  el.querySelector('#go-reg').onclick = () => go('reg');
  el.querySelector('#see-all').onclick = () => go('notif');
  try {
    const tx = (await api('/transactions?limit=30')).filter((t) => t.user_id === App.user.id).slice(0, 5);
    el.querySelector('#mine').innerHTML = tx.length
      ? tx.map((t) => `<div style="justify-content:space-between"><span>${esc(t.item_name)} · ${esc(t.area_short)}<br><span class="muted" style="font-size:12px">${fmtDate(t.created_at)}</span></span><strong>${qtyText(t)}</strong></div>`).join('')
      : '<div class="muted">Belum ada transaksi.</div>';
  } catch { /* abaikan */ }
}

// ---------- Scan masuk / keluar ----------
function renderTx(el) {
  const isIn = S.mode === 'IN';
  const it = S.item;
  if (!it) {
    el.innerHTML = `
      <div style="display:flex;gap:8px">
        <button class="chip ${isIn ? 'active' : ''}" data-mode="IN" style="flex:1;min-height:44px">Masuk</button>
        <button class="chip ${!isIn ? 'active' : ''}" data-mode="OUT" style="flex:1;min-height:44px">Keluar</button>
      </div>
      <button class="m-scan-btn" id="scan">${ic('scan', 48)}Tap untuk scan barcode</button>
      <form id="manual" style="display:flex;gap:8px;align-items:flex-end">
        <label style="flex:1"><span class="lbl">Atau ketik kode barang</span><input class="inp mono" name="code" placeholder="cth. IPI-0005" autocomplete="off"></label>
        <button class="btn btn-dark">Cari</button>
      </form>
      <div id="msg"></div>`;
    el.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => go('tx', { mode: b.dataset.mode, item: null }));
    const find = async (code) => {
      if (!code) return;
      try { go('tx', { item: await api('/items/code/' + encodeURIComponent(code)) }); }
      catch (e) {
        el.querySelector('#msg').innerHTML = `<div class="found warn"><div><strong>${esc(e.message)}</strong><br><button class="btn-link" id="reg">+ Registrasi sebagai barang baru</button></div></div>`;
        el.querySelector('#reg').onclick = () => go('reg', { prefillCode: code });
      }
    };
    el.querySelector('#scan').onclick = async () => find(await scanBarcode());
    el.querySelector('#manual').onsubmit = (e) => { e.preventDefault(); find(e.target.code.value.trim()); };
    return;
  }

  const areaWithStock = Object.entries(it.stock_by_area).find(([, q]) => q > 0)?.[0];
  const defaultArea = !isIn && !(it.stock_by_area[it.default_area_id] > 0) && areaWithStock ? areaWithStock : it.default_area_id;
  el.innerHTML = `
    <div class="found ${it.status_rank <= 1 ? 'warn' : ''}" style="background:#fff">
      <span class="mono" style="background:var(--bg);border-radius:6px;padding:4px 8px">${esc(it.code)}</span>
      <div><strong style="font-size:15px">${esc(it.name)}</strong><div class="muted" style="font-size:12px">Stok ${fmtNum(it.total_stock)} ${esc(it.unit)} · min ${fmtNum(it.min_stock)} · ${statusPill(it.status, it.status_label)}</div></div>
    </div>
    ${mDocs(it)}
    <form id="tx" style="display:flex;flex-direction:column;gap:14px">
      <div><span class="lbl">Jumlah ${isIn ? 'masuk' : 'keluar'} (${esc(it.unit)})</span>
        <div class="stepper"><button type="button" data-step="-1" aria-label="Kurangi">−</button>
          <input name="qty" type="number" step="any" min="0" inputmode="decimal" value="1" aria-label="Jumlah">
          <button type="button" data-step="1" aria-label="Tambah">+</button></div></div>
      <label><span class="lbl">${isIn ? 'Disimpan di' : 'Diambil dari'}</span><select class="inp" name="area_id">${AREA_OPTIONS(S.areas, defaultArea)}</select></label>
      ${isIn
        ? `<div class="form-grid"><label><span class="lbl">No. batch</span><input class="inp" name="batch"></label>
           <label><span class="lbl">Kedaluwarsa</span><input class="inp" type="date" name="expiry"></label></div>`
        : `<label><span class="lbl">Keperluan / metode uji</span><input class="inp" name="purpose" placeholder="cth. ASTM D86"></label>`}
      <label><span class="lbl">Catatan</span><input class="inp" name="note" placeholder="opsional"></label>
      <button class="m-btn" style="background:var(--gold);color:var(--navy)" id="save">Simpan ${isIn ? 'masuk' : 'keluar'}</button>
      <button type="button" class="m-btn" style="background:#fff;color:var(--navy);border:1px solid var(--line-2)" id="rescan">Scan barang lain</button>
    </form>`;
  const qty = el.querySelector('[name=qty]');
  el.querySelectorAll('[data-step]').forEach((b) => b.onclick = () => { qty.value = Math.max(0, (Number(qty.value) || 0) + Number(b.dataset.step)); });
  el.querySelector('#rescan').onclick = () => go('tx', { item: null });
  el.querySelector('#tx').onsubmit = async (e) => {
    e.preventDefault();
    const btn = el.querySelector('#save');
    btn.disabled = true;
    try {
      const r = await api('/transactions', { method: 'POST', body: { ...formData(e.target), code: it.code, type: S.mode } });
      go('done', { last: { type: S.mode, item: r.item, tx: r.transaction } });
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  };
}

// ---------- Dokumen SDS / COA ----------
/** Tombol buka & unduh SDS/COA. compact = sembunyikan baris dokumen yang belum ada (dipakai di daftar stok). */
function mDocs(it, compact = false) {
  const has = DOC_KINDS.filter(([k]) => it[k + '_key']);
  if (compact && !has.length) return '<span class="muted" style="font-size:12px">SDS / COA belum diupload</span>';
  const rows = (compact ? has : DOC_KINDS).map(([k, l]) => it[k + '_key']
    ? `<span class="lbl-doc">${l}</span><a class="open" href="${docUrl(it, k)}" target="_blank" rel="noopener">Buka</a><a class="dl" href="${docUrl(it, k, true)}" download>Unduh</a>`
    : `<span class="lbl-doc">${l}</span><span class="none muted">Belum diupload</span>`).join('');
  return `<div class="m-docs"${compact ? ' style="margin-top:8px"' : ''}>${rows}</div>`;
}

// ---------- Registrasi ----------
function renderReg(el) {
  el.innerHTML = `<form id="reg" style="display:flex;flex-direction:column;gap:14px">
      ${itemFormHtml(S.areas, { code: S.prefillCode || '' })}
      <button class="m-btn" style="background:var(--gold);color:var(--navy)">Daftarkan barang</button></form>`;
  S.prefillCode = null;
  bindItemFormScan(el);
  el.querySelector('#reg').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const it = await api('/items', { method: 'POST', body: formData(e.target) });
      go('done', { last: { type: 'REG', item: it } });
    } catch (err) { toast(err.message, true); }
  };
}

// ---------- Cek stok ----------
async function renderStockLookup(el) {
  el.innerHTML = `
    <form id="search" style="display:flex;gap:8px;align-items:flex-end">
      <label style="flex:1"><span class="lbl">Cari barang</span><input class="inp" name="q" placeholder="nama / kode / kategori" value="${esc(S.q || '')}"></label>
      <button type="button" class="btn btn-dark" id="scan" aria-label="Scan">${ic('scan', 20)}</button>
    </form>
    <div class="m-list" id="list"><div class="muted">Memuat…</div></div>`;
  const load = async () => {
    const items = await api('/items?q=' + encodeURIComponent(S.q || ''));
    el.querySelector('#list').innerHTML = items.length ? items.map((i) => `
      <div style="justify-content:space-between;flex-wrap:wrap"><span><strong>${esc(i.name)}</strong><br><span class="mono muted" style="font-size:12px">${esc(i.code)} · ${esc(i.default_area_short || '')}</span></span>
      <span style="text-align:right"><strong>${fmtNum(i.total_stock)} ${esc(i.unit)}</strong><br>${statusPill(i.status, i.status_label)}</span>
      <div style="flex-basis:100%">${mDocs(i, true)}</div></div>`).join('') : '<div class="muted">Tidak ditemukan.</div>';
  };
  let t;
  el.querySelector('[name=q]').oninput = (e) => { S.q = e.target.value; clearTimeout(t); t = setTimeout(load, 250); };
  el.querySelector('#search').onsubmit = (e) => { e.preventDefault(); load(); };
  el.querySelector('#scan').onclick = async () => { const c = await scanBarcode(); if (c) { S.q = c; render(); } };
  load();
}

// ---------- Notifikasi ----------
function renderNotif(el) {
  const items = S.notif.items;
  el.innerHTML = `
    ${S.notif.unread ? '<button class="btn btn-light" id="read-all">Tandai semua dibaca</button>' : ''}
    <div class="m-list">${items.length ? items.map((n) => `
      <div style="${n.is_read ? 'opacity:.6' : ''}">${levelPill(n)}<span style="flex:1">${esc(n.message)}<br><span class="muted" style="font-size:12px">${fmtDate(n.created_at)}</span></span></div>`).join('') : '<div class="muted">Tidak ada notifikasi.</div>'}</div>`;
  el.querySelector('#read-all')?.addEventListener('click', async () => {
    await api('/notifications/read-all', { method: 'POST' });
    S.notif = await api('/notifications?limit=30');
    render();
  });
}

// ---------- Selesai ----------
function renderDone(el) {
  const l = S.last || {};
  const it = l.item || {};
  let text = '';
  if (l.type === 'REG') text = `${esc(it.name)} terdaftar dengan barcode <span class="mono">${esc(it.code)}</span>.`;
  else text = `${l.type === 'IN' ? 'Barang masuk' : 'Barang keluar'} tercatat. Stok ${esc(it.name)} sekarang <b>${fmtNum(it.total_stock)} ${esc(it.unit)}</b>.`;
  if (l.type !== 'REG' && it.status_rank <= 1) text += `<br><span style="color:var(--red);font-weight:600">Stok ${esc(it.status_label.toLowerCase())} — notifikasi dikirim ke supervisor.</span>`;
  el.innerHTML = `
    <div class="m-done">
      <div class="ok" style="color:var(--navy)">${ic('check', 38)}</div>
      <strong style="font-size:20px">Tersimpan</strong>
      <span class="muted" style="font-size:14px">${text}</span>
      ${l.type === 'REG' ? `<a class="m-btn" style="background:var(--navy);color:#fff;display:flex;align-items:center;justify-content:center;text-decoration:none" href="/label.html?codes=${encodeURIComponent(it.code)}" target="_blank">Cetak label barcode</a>` : ''}
      <button class="m-btn" style="background:var(--gold);color:var(--navy)" id="again">${l.type === 'REG' ? 'Registrasi barang lain' : 'Scan barang berikutnya'}</button>
      <button class="m-btn" style="background:#fff;color:var(--navy);border:1px solid var(--line-2)" id="home">Kembali ke beranda</button>
    </div>`;
  el.querySelector('#again').onclick = () => (l.type === 'REG' ? go('reg') : go('tx', { item: null }));
  el.querySelector('#home').onclick = () => go('home');
}
