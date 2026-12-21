// Penyimpanan file (SDS, COA). Memakai S3/RustFS bila S3_ENDPOINT diisi, jika tidak disimpan di disk (folder data/files).
// Klien S3 minimal (AWS Signature V4, path-style) agar tidak perlu dependensi tambahan.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const S3 = process.env.S3_ENDPOINT ? {
  endpoint: process.env.S3_ENDPOINT.replace(/\/+$/, ''),
  bucket: process.env.S3_BUCKET || 'inventory-media',
  accessKey: process.env.S3_ACCESS_KEY || '',
  secretKey: process.env.S3_SECRET_KEY || '',
  region: process.env.S3_REGION || 'us-east-1'
} : null;

const LOCAL_DIR = process.env.FILES_DIR
  ? path.resolve(process.env.FILES_DIR)
  : path.join(path.dirname(process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(__dirname, '..', 'data', 'x')), 'files');

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

/** Kunci file hanya boleh berisi karakter aman (dibuat oleh server sendiri). */
function checkKey(key) {
  if (!/^[A-Za-z0-9._\/-]+$/.test(key) || key.includes('..')) throw new Error('Kunci file tidak valid: ' + key);
}

async function s3Request(method, key, body, contentType) {
  const url = new URL(`${S3.endpoint}/${S3.bucket}/${key}`);
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const payloadHash = sha256(body || '');
  const headers = { host: url.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
  if (contentType) headers['content-type'] = contentType;
  const names = Object.keys(headers).sort();
  const canonical = [method, url.pathname, '', names.map((n) => `${n}:${headers[n]}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const scope = `${date}/${S3.region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  let k = hmac('AWS4' + S3.secretKey, date);
  for (const part of [S3.region, 's3', 'aws4_request']) k = hmac(k, part);
  const signature = crypto.createHmac('sha256', k).update(toSign).digest('hex');
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${S3.accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`;
  delete headers.host;
  const res = await fetch(url, { method, headers, body: body || undefined });
  if (!res.ok && !(method === 'DELETE' && res.status === 404)) {
    const text = await res.text().catch(() => '');
    throw new Error(`S3 ${method} ${key} gagal: ${res.status} ${text.slice(0, 200)}`);
  }
  return res;
}

async function put(key, buffer, contentType) {
  checkKey(key);
  if (S3) return void (await s3Request('PUT', key, buffer, contentType || 'application/octet-stream'));
  const file = path.join(LOCAL_DIR, key);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buffer);
}

/** Ambil isi file sebagai Buffer (null bila tidak ada). */
async function get(key) {
  checkKey(key);
  if (S3) {
    try {
      const res = await s3Request('GET', key);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (/ 404 /.test(e.message)) return null;
      throw e;
    }
  }
  const file = path.join(LOCAL_DIR, key);
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}

async function remove(key) {
  if (!key) return;
  checkKey(key);
  if (S3) return void (await s3Request('DELETE', key));
  fs.rmSync(path.join(LOCAL_DIR, key), { force: true });
}

module.exports = { put, get, remove, backend: S3 ? 's3' : 'local' };
