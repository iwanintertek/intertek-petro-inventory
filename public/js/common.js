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

// ---------- Dokumen SDS / COA ----------
const DOC_KINDS = [['sds', 'SDS'], ['coa', 'COA']];
const DOC_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,application/pdf,image/*';
/** URL untuk membuka (inline) atau mengunduh dokumen barang. */
function docUrl(item, kind, dl = false) {
  return `/api/items/${item.id}/docs/${kind}?token=${encodeURIComponent(App.token)}${dl ? '&download=1' : ''}`;
}
/** Pilih file lalu upload sebagai SDS/COA. Mengembalikan barang terbaru, atau null bila batal. */
function pickAndUploadDoc(item, kind) {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = DOC_ACCEPT;
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return resolve(null);
      if (file.size > 20 * 1024 * 1024) return reject(new Error('Ukuran file maksimal 20 MB.'));
      const EXT = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', doc: 'application/msword',
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
      const type = file.type || EXT[file.name.split('.').pop().toLowerCase()] || 'application/octet-stream';
      try {
        const res = await fetch(`/api/items/${item.id}/docs/${kind}`, {
          method: 'PUT',
          headers: { 'Content-Type': type, 'X-Filename': encodeURIComponent(file.name), Authorization: 'Bearer ' + App.token },
          body: file
        });
        const data = res.headers.get('content-type')?.includes('json') ? await res.json() : {};
        if (!res.ok) throw new Error(data.error || 'Upload gagal.');
        resolve(data);
      } catch (e) { reject(e); }
    };
    input.click();
  });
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
    s.stop().catch((e) => console.warn('[scan] stop gagal:', e)).finally(() => { try { s.clear(); } catch { /* */ } });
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
    const showError = (err) => {
      console.error('[scan] gagal:', err);
      m.querySelector('#scan-region').innerHTML = `<p class="empty" style="color:#fff">Kamera tidak bisa dibuka: ${esc(err?.message || err)}.<br>Gunakan input manual atau scanner USB.</p>`;
    };
    if (typeof Html5Qrcode === 'undefined') {
      console.error('[scan] Html5Qrcode tidak termuat (cek /vendor/html5-qrcode.min.js)');
      m.querySelector('#scan-region').innerHTML = '<p class="empty" style="color:#fff">Library scanner tidak termuat (cek koneksi internet).</p>';
      return;
    }
    startScanner(m, finish).catch(showError);
  });
}

// iPhone/iPad (termasuk iPad yang mengaku "Macintosh").
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/**
 * BarcodeDetector bawaan hanya dipakai bila browser benar-benar bisa membaca barcode 1D (CODE128 di label kita).
 * html5-qrcode hanya mengecek `'BarcodeDetector' in window`; di Safari iOS dengan flag "Shape Detection API"
 * objeknya ada tapi tidak mendukung format 1D, jadi separuh frame terbuang / konstruktornya bisa melempar error.
 * Di Chrome Android hasilnya tetap true → perilaku tidak berubah.
 */
async function nativeDetectorUsable() {
  try {
    if (!('BarcodeDetector' in window) || typeof BarcodeDetector.getSupportedFormats !== 'function') return false;
    const formats = await BarcodeDetector.getSupportedFormats();
    console.log('[scan] BarcodeDetector formats:', formats);
    return formats.includes('code_128') && formats.includes('qr_code');
  } catch (e) {
    console.warn('[scan] cek BarcodeDetector gagal:', e);
    return false;
  }
}

async function startScanner(m, finish) {
  const useNative = await nativeDetectorUsable();
  console.log(`[scan] mulai · iOS=${IS_IOS} · decoder=${useNative ? 'BarcodeDetector + ZXing' : 'ZXing (JS)'}`);
  const scanner = new Html5Qrcode('scan-region', { verbose: false, experimentalFeatures: { useBarCodeDetectorIfSupported: useNative } });
  window.__scanner = scanner;

  const config = { fps: 10, qrbox: { width: 260, height: 140 } };
  // iOS default-nya 640x480 → garis CODE128 terlalu kabur. Minta 1080p supaya barcode tetap tajam saat HP
  // dipegang agak jauh (iPhone Pro tidak bisa fokus < ~15 cm). Android tidak diubah.
  if (IS_IOS) config.videoConstraints = { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } };

  // Callback ini dipanggil tiap frame yang gagal di-decode (normal saat barcode belum terlihat) → log dibatasi.
  let attempts = 0, lastLog = 0;
  const onFrameError = (msg) => {
    attempts++;
    const now = Date.now();
    if (now - lastLog < 2000) return;
    lastLog = now;
    const v = document.querySelector('#scan-region video');
    console.log(`[scan] decoder dipanggil ${attempts}x · frame ${v?.videoWidth}x${v?.videoHeight} · terakhir: ${msg}`);
  };
  const onSuccess = (text, result) => {
    console.log('[scan] TERBACA:', text, '· format:', result?.result?.format?.formatName, '· setelah', attempts, 'percobaan');
    if (navigator.vibrate) navigator.vibrate(80);
    finish(text.trim());
  };

  await scanner.start({ facingMode: 'environment' }, config, onSuccess, onFrameError);
  const v = document.querySelector('#scan-region video');
  let settings = {};
  try { settings = scanner.getRunningTrackSettings(); } catch (e) { console.warn('[scan] getRunningTrackSettings gagal:', e); }
  console.log(`[scan] kamera aktif · track ${settings.width}x${settings.height} facing=${settings.facingMode} · video ${v?.videoWidth}x${v?.videoHeight} · readyState=${v?.readyState}`);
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
