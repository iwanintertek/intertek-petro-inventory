// Fungsi bersama untuk web admin dan versi HP.
const TOKEN_KEY = 'ipi_token';
const USER_KEY = 'ipi_user';

const App = {
  get token() { return localStorage.getItem(TOKEN_KEY); },
  get user() { try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; } },
  setSession(token, user) { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(USER_KEY, JSON.stringify(user)); },
  clearSession() { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); }
};

/** Panggil API. Melempar Error berisi pesan dari server. */
async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(App.token ? { Authorization: 'Bearer ' + App.token } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  if (res.status === 401 && path !== '/login') {
    App.clearSession();
    location.reload();
    throw new Error('Sesi berakhir');
  }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error(data?.error || 'Gagal menghubungi server');
  return data;
}

/** Unduh file (CSV) dengan token. */
function download(path) {
  const sep = path.includes('?') ? '&' : '?';
  window.location.href = '/api' + path + sep + 'token=' + encodeURIComponent(App.token);
}

/** Escape teks sebelum dimasukkan ke HTML. */
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
function fmtDate(s, withTime = true) {
  if (!s) return '—';
  const [d, t] = String(s).split(' ');
  const [y, m, dd] = d.split('-');
  return `${Number(dd)} ${BULAN[Number(m) - 1]}${withTime ? '' : ' ' + y}${withTime && t ? ' ' + t.slice(0, 5) : ''}`;
}
function fmtNum(n) { return Number(n ?? 0).toLocaleString('id-ID', { maximumFractionDigits: 2 }); }

function statusPill(key, label) { return `<span class="pill pill-${esc(key)}">${esc(label)}</span>`; }
const TYPE_LABEL = { IN: 'Masuk', OUT: 'Keluar', ADJ: 'Penyesuaian' };
function typePill(t) { return `<span class="pill pill-${t.toLowerCase()}">${TYPE_LABEL[t] || t}</span>`; }
function qtyText(tx) {
  const sign = tx.type === 'IN' ? '+' : tx.type === 'OUT' ? '−' : (tx.qty >= 0 ? '+' : '−');
  const cls = tx.type === 'IN' ? 'qty-in' : tx.type === 'OUT' ? 'qty-out' : '';
  return `<span class="${cls}">${sign}${fmtNum(Math.abs(tx.qty))} ${esc(tx.unit)}</span>`;
}
const LEVEL_LABEL = { critical: 'Kritis', warning: 'Peringatan', info: 'Info' };
const KIND_LABEL = { low_stock: 'Stok minimum', anomaly: 'Anomali', expiry: 'Kedaluwarsa' };
function levelPill(n) { return `<span class="pill pill-${n.level}">${esc(KIND_LABEL[n.kind] || LEVEL_LABEL[n.level])}</span>`; }

let toastTimer;
function toast(msg, isError = false) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg;
  el.className = isError ? 'error' : '';
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3500);
}

/** Tampilkan modal; kembalikan elemen modal. Tutup dengan closeModal(). */
function openModal(html, id = 'modal-back') {
  closeModal(id);
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.id = id;
  if (id !== 'modal-back') back.style.zIndex = 60;
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  back.addEventListener('click', (e) => { if (e.target === back) closeModal(id); });
  document.body.appendChild(back);
  return back.querySelector('.modal');
}
function closeModal(id = 'modal-back') {
  if (id === 'scan-back' && window.__scanner) {
    const s = window.__scanner;
    window.__scanner = null;
    s.stop().catch(() => {}).finally(() => { try { s.clear(); } catch { /* */ } });
  }
  document.getElementById(id)?.remove();
}

/**
 * Buka kamera untuk scan barcode / QR. Mengembalikan Promise berisi teks barcode (atau null jika batal).
 * Scanner USB tidak perlu ini: scanner USB bekerja seperti keyboard, cukup arahkan kursor ke kolom barcode.
 */
function scanBarcode() {
  return new Promise((resolve) => {
    let done = false;
    const finish = (code) => { if (done) return; done = true; closeModal('scan-back'); resolve(code); };
    const m = openModal(`
      <div class="modal-head"><h2 style="font-size:18px">Scan barcode</h2>
        <button class="btn btn-light" data-close aria-label="Tutup">Tutup</button></div>
      <div id="scan-region" class="scan-box"></div>
      <p class="muted" style="margin:0;font-size:13px">Arahkan kamera ke barcode/QR pada kemasan. Kamera butuh koneksi HTTPS (atau localhost).</p>
      <form id="manual-form" style="display:flex;gap:8px">
        <label style="flex:1"><span class="lbl">Atau ketik kode manual</span><input class="inp" name="code" placeholder="cth. IPI-0005" autocomplete="off"></label>
        <button class="btn btn-dark" style="align-self:flex-end">OK</button>
      </form>`, 'scan-back');
    m.querySelector('[data-close]').onclick = () => finish(null);
    m.querySelector('#manual-form').onsubmit = (e) => { e.preventDefault(); const v = e.target.code.value.trim(); if (v) finish(v); };
    if (typeof Html5Qrcode === 'undefined') {
      m.querySelector('#scan-region').innerHTML = '<p class="empty" style="color:#fff">Library scanner tidak termuat (cek koneksi internet).</p>';
      return;
    }
    const scanner = new Html5Qrcode('scan-region', { verbose: false, experimentalFeatures: { useBarCodeDetectorIfSupported: true } });
    window.__scanner = scanner;
    scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 260, height: 140 } },
      (text) => { if (navigator.vibrate) navigator.vibrate(80); finish(text.trim()); }, () => {})
      .catch((err) => {
        m.querySelector('#scan-region').innerHTML = `<p class="empty" style="color:#fff">Kamera tidak bisa dibuka: ${esc(err?.message || err)}.<br>Gunakan input manual atau scanner USB.</p>`;
      });
  });
}

/** Cek notifikasi baru secara berkala + tampilkan notifikasi browser bila diizinkan. */
function startNotificationPolling(onUpdate, intervalMs = 60000) {
  let lastMaxId = Number(localStorage.getItem('ipi_last_notif') || 0);
  const tick = async () => {
    try {
      const data = await api('/notifications?limit=30');
      onUpdate(data);
      const fresh = data.items.filter((n) => !n.is_read && n.id > lastMaxId);
      if (fresh.length && lastMaxId > 0 && 'Notification' in window && Notification.permission === 'granted') {
        for (const n of fresh.slice(0, 3)) new Notification('Intertek Petro Inventory', { body: n.message, icon: '/icon.svg' });
      }
      const max = Math.max(lastMaxId, ...data.items.map((n) => n.id));
      if (max > lastMaxId) { lastMaxId = max; localStorage.setItem('ipi_last_notif', String(max)); }
    } catch { /* abaikan, coba lagi nanti */ }
  };
  tick();
  return setInterval(tick, intervalMs);
}
function askNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
}

/** Form login bersama. onSuccess dipanggil setelah berhasil. */
function renderLogin(root, onSuccess, subtitle = 'Inventory Laboratorium') {
  root.innerHTML = `
    <div class="login-wrap">
      <form class="login-card" id="login-form">
        <div style="display:flex;align-items:center;gap:12px">
          <div class="logo">IPI</div>
          <div><b style="font-size:17px">Intertek Petro Inventory</b><div class="muted" style="font-size:13px">${esc(subtitle)}</div></div>
        </div>
        <label><span class="lbl">Username</span><input class="inp" name="username" autocomplete="username" required></label>
        <label><span class="lbl">Password</span><input class="inp" type="password" name="password" autocomplete="current-password" required></label>
        <div class="err" id="login-err" role="alert"></div>
        <button class="btn btn-primary">Masuk</button>
      </form>
    </div>`;
  root.querySelector('#login-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const r = await api('/login', { method: 'POST', body: { username: f.username.value, password: f.password.value } });
      App.setSession(r.token, r.user);
      onSuccess();
    } catch (err) { root.querySelector('#login-err').textContent = err.message; }
  };
}

async function logout() {
  try { await api('/logout', { method: 'POST' }); } catch { /* tetap keluar */ }
  App.clearSession();
  location.reload();
}

const AREA_OPTIONS = (areas, selected) =>
  areas.map((a) => `<option value="${a.id}" ${Number(selected) === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('');

const CATEGORIES = ['Pelarut', 'Asam', 'Basa', 'Reagen', 'Larutan standar', 'CRM / Standar', 'Logam berat', 'Consumable', 'APD', 'Alat ukur', 'Lainnya'];
const UNITS = ['L', 'mL', 'kg', 'g', 'Btl', 'Pcs', 'Box', 'Pak', 'Set'];
const HAZARDS = ['', 'Mudah terbakar', 'Korosif', 'Toksik', 'Oksidator', 'Mengandung Hg', 'Iritan', 'Berbahaya bagi lingkungan'];
const opts = (list, sel) => list.map((v) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(v || '—')}</option>`).join('');

/** HTML form registrasi/edit barang (dipakai di web dan HP). */
function itemFormHtml(areas, it = {}) {
  return `
    <div class="form-grid">
      <label class="full"><span class="lbl">Barcode / kode barang</span>
        <div style="display:flex;gap:8px"><input class="inp mono" name="code" value="${esc(it.code || '')}" placeholder="Kosongkan untuk dibuat otomatis (IPI-xxxx)" autocomplete="off">
        <button type="button" class="btn btn-dark" data-scan-code aria-label="Scan barcode">Scan</button></div></label>
      <label class="full"><span class="lbl">Nama barang *</span><input class="inp" name="name" required value="${esc(it.name || '')}" placeholder="cth. Petroleum ether 40–60"></label>
      <label><span class="lbl">Kategori</span><select class="inp" name="category">${opts(CATEGORIES, it.category || 'Pelarut')}</select></label>
      <label><span class="lbl">Satuan</span><select class="inp" name="unit">${opts(UNITS, it.unit || 'L')}</select></label>
      <label><span class="lbl">No. CAS</span><input class="inp" name="cas" value="${esc(it.cas || '')}" placeholder="opsional"></label>
      <label><span class="lbl">Kelas bahaya</span><select class="inp" name="hazard">${opts(HAZARDS, it.hazard || '')}</select></label>
      <label><span class="lbl">Lokasi default</span><select class="inp" name="default_area_id">${AREA_OPTIONS(areas, it.default_area_id)}</select></label>
      <label><span class="lbl">Stok minimum (buffer)</span><input class="inp" type="number" step="any" min="0" name="min_stock" value="${esc(it.min_stock ?? '')}" placeholder="cth. 5"></label>
      ${it.id ? '' : `
      <label><span class="lbl">Stok awal (opsional)</span><input class="inp" type="number" step="any" min="0" name="initial_qty" placeholder="0"></label>
      <label><span class="lbl">Tanggal kedaluwarsa stok awal</span><input class="inp" type="date" name="expiry"></label>`}
      <label class="full"><span class="lbl">Catatan</span><input class="inp" name="notes" value="${esc(it.notes || '')}" placeholder="opsional"></label>
    </div>`;
}
function bindItemFormScan(container) {
  const btn = container.querySelector('[data-scan-code]');
  if (!btn) return;
  btn.onclick = async () => {
    const code = await scanBarcode();
    if (code) container.querySelector('[name=code]').value = code;
  };
}
function formData(form) {
  const o = {};
  for (const el of form.elements) if (el.name) o[el.name] = el.value;
  return o;
}
