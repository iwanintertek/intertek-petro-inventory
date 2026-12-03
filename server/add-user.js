// Tambah pengguna dari terminal.
// Contoh: npm run add-user -- rina "Rina Analis" rahasia123 staff
require('dotenv').config({ quiet: true });
require('./db');
const { createUser } = require('./auth');

const [username, name, password, role = 'staff'] = process.argv.slice(2);
if (!username || !name || !password) {
  console.log('Pemakaian: npm run add-user -- <username> "<nama lengkap>" <password> [admin|staff]');
  process.exit(1);
}
try {
  const u = createUser({ username, name, password, role });
  console.log(`Pengguna dibuat: ${u.username} (${u.role})`);
} catch (e) {
  console.error('Gagal:', e.message);
  process.exit(1);
}
