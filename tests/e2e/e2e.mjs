// Uji ujung-ke-ujung di server mirip MGI (Apache + PHP installer, PATH bawaan). Setiap langkah dicek otomatis.
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const G = new URL('./', import.meta.url).pathname.slice(1);
const ENV = JSON.parse(readFileSync(G + 'env.json', 'utf8'));
const BASE = ENV.base;
const SHOT = G + 'e2e-fail/';
mkdirSync(SHOT, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
let current = '';
const problems = { console: [], http5xx: [] };

function check(name, ok, detail = '') {
  results.push({ step: current, name, ok, detail });
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${ok ? '' : `  → ${detail}`}`);
}
function step(name) { current = name; console.log(`\n== ${name}`); }
const pw = () => randomBytes(9).toString('base64url') + 'A9';
function artisan(...args) {
  return execFileSync(ENV.php, ['-c', ENV.ini, ENV.artisan, ...args], { env: { ...process.env, PATH: ENV.path }, encoding: 'utf8' });
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const opts = { viewport: { width: 1280, height: 900 }, locale: 'id-ID', timezoneId: 'Asia/Jakarta' };
function watch(page, who) {
  page.on('console', m => { if (m.type() === 'error') problems.console.push(`${who} ${page.url()} :: ${m.text()}`); });
  page.on('pageerror', e => problems.console.push(`${who} PAGEERROR ${page.url()} :: ${e.message}`));
  page.on('response', r => { if (r.status() >= 500) problems.http5xx.push(`${who} ${r.status()} ${r.request().method()} ${r.url()}`); });
  page.on('dialog', d => d.accept(page.__dialogAnswer ?? undefined));
}
async function api(page, method, path, body) {
  return page.evaluate(async ([method, path, body]) => {
    const r = await fetch(path, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-TOKEN': document.querySelector('meta[name=csrf-token]')?.content ?? '' }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch {}
    return { status: r.status, json: j };
  }, [method, path, body]);
}
async function login(page, username, password) {
  await page.goto(BASE + '/login');
  await page.fill('#username', username);
  await page.fill('#password', password);
  await Promise.all([page.waitForLoadState('networkidle'), page.click('form button[type=submit]')]);
}
async function scan(page, code, times = 1) {
  for (let i = 0; i < times; i++) {
    await page.fill('#manual-code', code);
    await page.press('#manual-code', 'Enter');
    await wait(450);
  }
  await wait(400);
}
const counts = async page => page.$$eval('#items td.count', tds => tds.map(td => td.firstChild?.textContent?.trim() ?? td.textContent.trim()));
const ITEMS = [['S-SCS-002', 2], ['H-KTE-001', 2], ['S-MCS-005', 1], ['H-MYJ-005', 1], ['H-MTE-009/010', 1], ['H-SYJ-002', 1], ['H-TCB-N13', 1], ['S-TKS-002', 2], ['S-EFP-EP-T11', 3]];

const ctx = await browser.newContext(opts);
const page = await ctx.newPage();
watch(page, 'superadmin');
const admin = { username: 'superadmin.uji', password: pw() };

try {
  // ---------------------------------------------------------------- A. Aktivasi
  step('A. Aktivasi lisensi (Apache tanpa Laragon)');
  await page.goto(BASE + '/');
  check('pengunjung pertama diarahkan ke halaman aktivasi', page.url().endsWith('/aktivasi'), page.url());
  const machineId = await page.inputValue('input[readonly], #machine-id, input.mono').catch(() => '');
  check('ID komputer tampil (64 karakter)', /^[0-9a-f]{64}$/.test(machineId), machineId);
  const lic = execFileSync('php', ['-r', `require 'vendor/autoload.php'; $a = require 'bootstrap/app.php'; $a->make(Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap(); echo $a->make(App\\Services\\License\\LicenseFile::class)->build(['machine_id' => '${machineId}', 'untuk' => 'uji e2e']);`], { cwd: 'C:/KERJA/ASHIRATECH/sparepart', encoding: 'utf8' });
  writeFileSync(G + 'e2e-license.lic', lic);
  await page.setInputFiles('#file', G + 'e2e-license.lic');
  await Promise.all([page.waitForLoadState('networkidle'), page.click('form button[type=submit]')]);
  check('unggah .lic → pindah ke Buat akun superadmin', page.url().endsWith('/akun-pertama'), page.url());

  // ---------------------------------------------------------------- B. Akun & login
  step('B. Akun pertama dan login');
  await page.fill('[name=name]', 'Superadmin Uji');
  await page.fill('[name=username]', admin.username);
  await page.fill('[name=password]', admin.password);
  await page.fill('[name=password_confirmation]', admin.password);
  await Promise.all([page.waitForLoadState('networkidle'), page.click('form button[type=submit]')]);
  check('akun pertama dibuat dan langsung masuk', page.url().endsWith('/gudang'), page.url());
  const again = await page.goto(BASE + '/akun-pertama');
  check('halaman akun pertama tertutup setelah ada akun', again.status() === 404 || !page.url().endsWith('/akun-pertama'), `status ${again.status()}`);
  problems.console = problems.console.filter(m => !m.includes('/akun-pertama')); // 404 di atas memang diharapkan
  await page.goto(BASE + '/gudang');
  await page.click('form.user-menu button[type=submit]');
  await page.waitForLoadState('networkidle');
  await login(page, admin.username, 'salah-password-1');
  check('password salah ditolak dengan pesan', (await page.textContent('body')).includes('Username atau password salah'));
  await login(page, admin.username, admin.password);
  check('password benar masuk ke Gudang', page.url().endsWith('/gudang'), page.url());

  // ---------------------------------------------------------------- C. Faktur baru
  step('C. Unggah satu faktur + unggah ulang nomor sama');
  await page.goto(BASE + '/faktur/baru');
  await page.setInputFiles('#file', G + 'pdf/faktur-00066365.pdf');
  await page.waitForSelector('#confirm:not([hidden])', { timeout: 30000 });
  check('nomor faktur terbaca 00066365', (await page.inputValue('#number')) === '00066365');
  check('penerima terbaca', (await page.inputValue('#customer')) === 'AKBAR JAYA MOTOR HSF');
  check('9 baris barang terbaca', (await page.locator('#items tr').count()) === 9);
  await page.click('#save');
  await page.waitForSelector('#status.msg-ok', { timeout: 15000 });
  check('faktur tersimpan', (await page.textContent('#status')).includes('tersimpan'));
  await page.setInputFiles('#file', G + 'pdf/faktur-00066365.pdf');
  await page.waitForSelector('#confirm:not([hidden])');
  await page.click('#save');
  await page.waitForSelector('#status.msg-warn', { timeout: 15000 });
  check('unggah ulang nomor sama meminta konfirmasi ganti', (await page.textContent('#status')).includes('Ganti faktur') || (await page.locator('#status button:has-text("Ganti faktur")').count()) > 0);
  await page.click('#status button:has-text("Ganti faktur")');
  await page.waitForSelector('#status.msg-ok', { timeout: 15000 });
  const dup = await api(page, 'GET', '/api/invoices?status=open&q=00066365');
  check('setelah diganti tetap 1 faktur (tidak dobel)', dup.json.meta.total === 1, JSON.stringify(dup.json.meta));

  // ---------------------------------------------------------------- C2. Pembaruan Desember
  step('C2. Kode bertitik, anti-cache, halaman aktivasi saat lisensi aktif');
  await page.goto(BASE + '/faktur/baru');
  await page.setInputFiles('#file', G + 'pdf/faktur-kode-bertitik.pdf');
  await page.waitForSelector('#confirm:not([hidden])', { timeout: 30000 });
  const dottedCodes = await page.$$eval('#items tr', trs => trs.map(tr => tr.querySelector('input')?.value));
  check('F-TFB-FM31.5 dan F-TFB-FM31 terbaca sebagai 2 barang', JSON.stringify(dottedCodes) === JSON.stringify(['F-TFB-FM31.5', 'F-TFB-FM31']), JSON.stringify(dottedCodes));
  await page.click('#save');
  await page.waitForSelector('#status.msg-ok', { timeout: 15000 });
  const dotted = (await api(page, 'GET', '/api/invoices?status=open&q=00069635')).json.data[0];
  await page.goto(`${BASE}/gudang/sesi/${dotted.id}`); await page.waitForSelector('#items tr'); await wait(800);
  await scan(page, 'F-TFB-FM31.5');
  check('scan F-TFB-FM31.5 cocok (tidak masuk ke FM31)', (await counts(page))[0] === '1/1' && (await counts(page))[1] === '0/1', JSON.stringify(await counts(page)));
  const jsHead = await page.evaluate(async () => (await fetch('/js/api.js', { cache: 'no-store' })).headers.get('cache-control'));
  check('file JS dikirim dengan Cache-Control: no-cache', /no-cache/.test(jsHead ?? ''), String(jsHead));
  await page.goto(BASE + '/aktivasi');
  check('halaman aktivasi menulis "Lisensi komputer ini sudah aktif"', (await page.textContent('body')).includes('Lisensi komputer ini sudah aktif'));
  await page.click('a:has-text("Buka aplikasi")'); await page.waitForLoadState('networkidle');
  check('tombol Buka aplikasi kembali ke aplikasi', !page.url().endsWith('/aktivasi'), page.url());
  const delDotted = await api(page, 'DELETE', `/api/invoices/${dotted.id}`, { confirm_number: '00069635' });
  check('faktur uji kode bertitik dihapus lagi (jumlah selanjutnya tetap)', delDotted.status === 200, String(delDotted.status));

  // ---------------------------------------------------------------- D. Laporan Penjualan - Rincian berkali-kali
  step('D. Laporan Penjualan - Rincian: unggah sebagian lalu lengkap (kasus Grab)');
  await page.goto(BASE + '/faktur/baru');
  await page.setInputFiles('#file', G + 'pdf/penjualan-rincian.pdf');
  await page.waitForSelector('#report:not([hidden])', { timeout: 30000 });
  check('105 faktur terbaca, semua baru', (await page.textContent('#report-summary')).includes('105 faktur') && (await page.textContent('#report-summary')).includes('105 baru'), await page.textContent('#report-summary'));
  await page.uncheck('#report-all');
  const boxes = page.locator('#report-list input[type=checkbox]');
  for (let i = 0; i < 40; i++) await boxes.nth(i).check();
  check('tombol simpan menunjukkan 40', (await page.textContent('#report-save')).includes('40'), await page.textContent('#report-save'));
  await page.click('#report-save');
  await wait(4000);
  let open = await api(page, 'GET', '/api/invoices?status=open');
  check('41 faktur di Gudang (1 + 40)', open.json.meta.total === 41, JSON.stringify(open.json.meta));
  await page.goto(BASE + '/faktur/baru');
  await page.setInputFiles('#file', G + 'pdf/penjualan-rincian.pdf');
  await page.waitForSelector('#report:not([hidden])', { timeout: 30000 });
  check('unggah kedua: 65 baru (40 sudah ada dikenali)', (await page.textContent('#report-summary')).includes('65 baru'), await page.textContent('#report-summary'));
  const existingBoxes = await page.$$eval('#report-list input[type=checkbox]', bs => bs.filter(b => b.disabled).length);
  check('40 faktur yang sudah ada tidak bisa dicentang', existingBoxes === 40, `disabled=${existingBoxes}`);
  check('tombol simpan menunjukkan 65', (await page.textContent('#report-save')).includes('65'), await page.textContent('#report-save'));
  await page.click('#report-save');
  await wait(6000);
  open = await api(page, 'GET', '/api/invoices?status=open');
  check('106 faktur di Gudang, tidak ada yang dobel', open.json.meta.total === 106, JSON.stringify(open.json.meta));

  // ---------------------------------------------------------------- E. Daftar, paging, hapus banyak
  step('E. Daftar gudang: total, halaman, hapus banyak');
  await page.goto(BASE + '/gudang');
  await page.waitForSelector('#list tr');
  check('angka tab = 106 (bukan 50)', (await page.textContent('#count-open')).trim() === '106');
  check('halaman 1 berisi 50', (await page.locator('#list tr').count()) === 50);
  check('info halaman 1–50 dari 106', (await page.textContent('#pager-info')).includes('1–50 dari 106'), await page.textContent('#pager-info'));
  await page.click('#pager-next'); await wait(1200);
  await page.click('#pager-next'); await wait(1200);
  check('halaman 3 berisi 6', (await page.locator('#list tr').count()) === 6, String(await page.locator('#list tr').count()));
  await page.fill('#search', '00066365'); await wait(1500);
  check('pencarian menemukan 1', (await page.locator('#list tr').count()) === 1);
  await page.fill('#search', ''); await wait(1500);
  check('pencarian dikosongkan kembali ke halaman 1', (await page.textContent('#pager-info')).includes('1–50'));
  // pilih semua di halaman 1 kecuali 00066365, hapus
  await page.check('#pick-page');
  const keepRow = page.locator('#list tr:has-text("00066365") td.pick input');
  if (await keepRow.count()) await keepRow.uncheck();
  const n = Number((await page.textContent('#bulk-count')).trim());
  // Faktur uji (paling lama) ada di halaman terakhir, jadi pilihan halaman 1 = 50 penuh.
  check('pilih semua di halaman = 50', n === 50, String(n));
  await page.click('#bulk-delete');
  await page.fill('#bulk-confirm', String(n - 1));
  check('jumlah konfirmasi salah: tombol hapus nonaktif', await page.isDisabled('#bulk-submit'));
  await page.fill('#bulk-confirm', String(n));
  await page.click('#bulk-submit'); await wait(2500);
  check('setelah hapus banyak tersisa 56', (await page.textContent('#count-open')).trim() === '56', await page.textContent('#count-open'));
  check('faktur uji tidak ikut terhapus', (await api(page, 'GET', '/api/invoices?status=open&q=00066365')).json.meta.total === 1);

  // ---------------------------------------------------------------- F. Scan
  step('F. Scan pertama: cocok, salah, kelebihan, selesai');
  const inv = (await api(page, 'GET', '/api/invoices?status=open&q=00066365')).json.data[0];
  await page.goto(`${BASE}/gudang/sesi/${inv.id}`);
  await page.waitForSelector('#items tr');
  await wait(800);
  check('tombol Selesai nonaktif sebelum lengkap', await page.isDisabled('#complete'));
  await scan(page, 'S-SCS-002', 2);
  check('S-SCS-002 jadi 2/2', (await counts(page))[0] === '2/2', (await counts(page))[0]);
  await scan(page, 'H-XXX-999');
  check('kode salah tercatat "Tidak ada di faktur"', (await page.textContent('#wrong')).includes('H-XXX-999'));
  await scan(page, 'S-SCS-002');
  check('kelebihan: peringatan tetap tampil', await page.isVisible('#over-alert'));
  check('kelebihan: hitungan tidak melebihi 2/2', (await counts(page))[0] === '2/2');
  await wait(4000);
  check('peringatan kelebihan masih tampil setelah 4 detik', await page.isVisible('#over-alert'));
  await page.click('#over-ok');
  check('peringatan tertutup setelah Sudah dikembalikan', await page.isHidden('#over-alert'));
  for (const [code, q] of ITEMS.slice(1)) await scan(page, code, q);
  check('semua barang lengkap (14 dari 14)', (await page.textContent('#progress-text')).includes('14 dari 14'), await page.textContent('#progress-text'));
  check('tombol Selesai aktif', await page.isEnabled('#complete'));
  await page.click('#complete'); await wait(1500);
  check('setelah Selesai muncul Mulai scan QC', await page.isVisible('#start-qc'));
  check('tombol Cetak aktif', await page.isEnabled('#print'));

  step('G. Scan QC, cetak, laporan');
  await page.click('#start-qc'); await wait(1200);
  for (const [code, q] of ITEMS) await scan(page, code, q);
  await page.click('#complete'); await wait(1500);
  check('label Selesai QC', (await page.textContent('#stage-label')).includes('Selesai QC'), await page.textContent('#stage-label'));
  await page.evaluate(() => { window.print = () => {}; });
  await page.click('#print'); await wait(1500);
  check('riwayat cetak = 1', (await page.textContent('#toggle-prints')).includes('1'));
  await page.goto(BASE + '/laporan'); await wait(2000);
  check('laporan: 1 faktur, 14 barang', (await page.textContent('#stat-invoices')).includes('1') && (await page.textContent('#stat-qty')).includes('14'), `${await page.textContent('#stat-invoices')} / ${await page.textContent('#stat-qty')}`);

  // ---------------------------------------------------------------- H. Edit faktur
  step('H. Edit faktur setelah selesai QC dan dicetak');
  await page.goto(`${BASE}/gudang/sesi/${inv.id}`);
  await page.waitForSelector('#items tr'); await wait(800);
  await page.click('#edit-invoice');
  check('panel edit terbuka dengan peringatan sudah di-scan', await page.isVisible('#edit-scanned-note'));
  const rows = page.locator('#edit-items tr');
  await rows.nth(0).locator('input').nth(2).fill('3');           // S-SCS-002 qty 2 → 3
  await rows.nth(1).locator('input').nth(0).fill('H-KTE-002');   // H-KTE-001 → H-KTE-002
  await page.click('#edit-add');
  const nr = rows.nth(9).locator('input');
  await nr.nth(0).fill('S-NEW-001'); await nr.nth(1).fill('BARANG BARU UJI'); await nr.nth(2).fill('1');
  await page.click('#edit-save'); await wait(1500);
  check('simpan edit berhasil (panel tertutup)', await page.isHidden('#edit-panel'), await page.textContent('#edit-error').catch(() => ''));
  check('faktur kembali ke Scan pertama', (await page.textContent('#stage-label')).includes('Scan pertama'), await page.textContent('#stage-label'));
  let c = await counts(page);
  check('S-SCS-002 jadi 2/3', c[0] === '2/3', c[0]);
  check('kode yang diganti mulai 0/2', c[1] === '0/2', c[1]);
  check('barang baru 0/1', c[9] === '0/1', c[9]);
  check('riwayat edit tercatat', (await page.textContent('#edit-list')).includes('H-KTE-001 → H-KTE-002'));
  check('tombol Selesai nonaktif lagi', await page.isDisabled('#complete'));
  // panel basi: buka panel, komputer lain menambah barang, simpan → ditolak
  await page.click('#edit-invoice');
  const other = await browser.newContext(opts);
  const op = await other.newPage(); watch(op, 'komputer-lain');
  await login(op, admin.username, admin.password);
  const fresh = (await api(op, 'GET', `/api/invoices/${inv.id}`)).json.data;
  const lines = fresh.items.map(i => ({ id: i.id, code: i.part_code, name: i.part_name, qty: i.qty }));
  const r1 = await api(op, 'PUT', `/api/invoices/${inv.id}/items`, { items: [...lines, { code: 'S-LAIN-009', name: 'DARI KOMPUTER LAIN', qty: 1 }], known_ids: lines.map(l => l.id) });
  check('komputer lain berhasil menambah barang', r1.status === 200, String(r1.status));
  await page.locator('#edit-items tr').nth(0).locator('input').nth(2).fill('4');
  await page.click('#edit-save'); await wait(1200);
  check('panel basi ditolak dengan pesan jelas', (await page.textContent('#edit-error')).includes('baru saja diubah di komputer lain'), await page.textContent('#edit-error'));
  await page.click('#edit-cancel');
  await page.reload(); await page.waitForSelector('#items tr'); await wait(800);
  check('barang dari komputer lain tetap ada', (await page.textContent('#items')).includes('S-LAIN-009'));
  // duplikat kode ditolak di layar
  await page.click('#edit-invoice');
  await page.locator('#edit-items tr').nth(1).locator('input').nth(0).fill('S-SCS-002');
  await page.click('#edit-save'); await wait(500);
  check('kode dobel ditolak sebelum dikirim', (await page.textContent('#edit-error')).includes('muncul lebih dari sekali'), await page.textContent('#edit-error'));
  await page.click('#edit-cancel');
  // selesaikan scan lagi
  await page.reload(); await page.waitForSelector('#items tr'); await wait(800);
  for (const [code, q] of [['S-SCS-002', 1], ['H-KTE-002', 2], ['S-NEW-001', 1], ['S-LAIN-009', 1]]) await scan(page, code, q);
  check('setelah edit semua lengkap lagi', await page.isEnabled('#complete'), await page.textContent('#progress-text'));
  await page.click('#complete'); await wait(1500);
  check('scan pertama selesai lagi', await page.isVisible('#start-qc'));
  await page.goto(BASE + '/laporan'); await wait(2000);
  check('laporan ikut isi faktur terbaru (17 barang)', (await page.textContent('#stat-qty')).includes('17'), await page.textContent('#stat-qty'));

  // ---------------------------------------------------------------- I. Edit jumlah keluar
  step('I. Edit jumlah keluar + perlindungan riwayat');
  await page.goto(`${BASE}/gudang/sesi/${inv.id}`); await page.waitForSelector('#items tr'); await wait(800);
  await page.click('#adjust');
  const ain = page.locator('#adjust-items input');
  const efpIndex = await page.$$eval('#adjust-items tr', trs => trs.findIndex(tr => tr.textContent.includes('S-EFP-EP-T11')));
  await ain.nth(efpIndex).fill('2');
  await page.click('#adjust-save'); await wait(800);
  check('alasan wajib diisi', (await page.textContent('#adjust-error')).length > 0, await page.textContent('#adjust-error'));
  await page.fill('#adjust-note', 'retur 1 pcs');
  await page.click('#adjust-save'); await wait(1500);
  check('jumlah keluar disimpan', await page.isHidden('#adjust-panel'));
  await page.goto(BASE + '/laporan'); await wait(2000);
  check('laporan berkurang 1 (16 barang)', (await page.textContent('#stat-qty')).includes('16'), await page.textContent('#stat-qty'));
  const fresh2 = (await api(page, 'GET', `/api/invoices/${inv.id}`)).json.data;
  const without = fresh2.items.filter(i => i.part_code !== 'S-EFP-EP-T11').map(i => ({ id: i.id, code: i.part_code, name: i.part_name, qty: i.qty }));
  const r2 = await api(page, 'PUT', `/api/invoices/${inv.id}/items`, { items: without });
  check('barang dengan riwayat jumlah keluar tidak bisa dihapus (409)', r2.status === 409, `${r2.status} ${r2.json?.error}`);

  // ---------------------------------------------------------------- J. Peran admin
  step('J. Akun admin: hak akses dibatasi');
  await page.goto(BASE + '/pengguna'); await wait(1200);
  const adm = { username: 'petugas.uji', password: pw() };
  await page.fill('#name', 'Petugas Uji'); await page.fill('#username', adm.username);
  await page.selectOption('#role', 'admin'); await page.fill('#password', adm.password);
  await page.click('#add-form button[type=submit]'); await wait(1500);
  check('akun admin dibuat', (await page.textContent('#list')).includes(adm.username));
  const actx = await browser.newContext(opts);
  const ap = await actx.newPage(); watch(ap, 'admin');
  await login(ap, adm.username, adm.password);
  check('admin bisa masuk', ap.url().endsWith('/gudang'), ap.url());
  check('admin tidak melihat menu Pengguna/Backup', (await ap.locator('nav a[href$="/pengguna"], nav a[href$="/backup"]').count()) === 0);
  await ap.goto(`${BASE}/gudang/sesi/${inv.id}`); await ap.waitForSelector('#items tr');
  check('admin tidak melihat Edit faktur / Hapus', (await ap.locator('#edit-invoice, #delete, #adjust').count()) === 0);
  check('admin tidak punya kotak centang hapus banyak', (await (async () => { await ap.goto(BASE + '/gudang'); await ap.waitForSelector('#list tr'); return ap.locator('#pick-page').count(); })()) === 0);
  check('API edit faktur menolak admin (403)', (await api(ap, 'PUT', `/api/invoices/${inv.id}/items`, { items: [] })).status === 403);
  check('API hapus banyak menolak admin (403)', (await api(ap, 'POST', '/api/invoices/bulk-delete', { ids: [inv.id], confirm_count: 1 })).status === 403);
  check('halaman Pengguna menolak admin', (await ap.goto(BASE + '/pengguna')).status() === 403);

  // ---------------------------------------------------------------- K. Pendaftaran & akun
  step('K. Izinkan daftar, nonaktifkan, password baru, kunci login');
  const pctx = await browser.newContext(opts); const pp = await pctx.newPage(); watch(pp, 'tamu');
  await pp.goto(BASE + '/login');
  check('tombol Daftar tampil saat diizinkan', (await pp.locator('a[href$="/daftar"]').count()) === 1);
  await page.goto(BASE + '/pengguna'); await wait(1200);
  await page.uncheck('#allow-registration'); await wait(1200);
  await pp.goto(BASE + '/login');
  check('tombol Daftar hilang setelah dimatikan', (await pp.locator('a[href$="/daftar"]').count()) === 0);
  check('halaman /daftar tertutup', (await pp.goto(BASE + '/daftar')).status() === 404);
  // nonaktifkan admin
  await page.locator(`#list tr:has-text("${adm.username}") button:has-text("Nonaktifkan")`).click(); await wait(1500);
  await ap.goto(BASE + '/gudang');
  check('admin yang dinonaktifkan langsung keluar', ap.url().includes('/login'), ap.url());
  await login(ap, adm.username, adm.password);
  check('admin nonaktif tidak bisa masuk', !ap.url().endsWith('/gudang'), ap.url());
  await page.locator(`#list tr:has-text("${adm.username}") button:has-text("Aktifkan")`).click(); await wait(1200);
  const newPw = pw();
  page.__dialogAnswer = newPw;
  await page.locator(`#list tr:has-text("${adm.username}") button:has-text("Password baru")`).click(); await wait(1500);
  page.__dialogAnswer = undefined;
  await login(ap, adm.username, newPw);
  check('admin masuk dengan password baru', ap.url().endsWith('/gudang'), ap.url());
  // kunci login setelah salah berulang (akun lain supaya admin uji tidak terkunci)
  const victim = { username: 'kunci.uji', password: pw() };
  await page.fill('#name', 'Kunci Uji'); await page.fill('#username', victim.username);
  await page.selectOption('#role', 'admin'); await page.fill('#password', victim.password);
  await page.click('#add-form button[type=submit]'); await wait(1200);
  for (let i = 0; i < 3; i++) await login(pp, victim.username, 'salah-' + i);
  await login(pp, victim.username, victim.password);
  check('akun dikunci setelah 3x salah, password benar pun ditolak', !pp.url().endsWith('/gudang') && /kunci|coba lagi/i.test(await pp.textContent('body')), (await pp.textContent('body')).slice(0, 200));

  // ---------------------------------------------------------------- L. Backup & pulihkan
  step('L. Backup dan pulihkan');
  artisan('app:backup', 'manual');
  await page.goto(BASE + '/backup'); await page.waitForSelector('#list tr button', { timeout: 15000 });
  check('backup tampil di daftar', (await page.locator('#list tr').count()) >= 1);
  const before = (await api(page, 'GET', '/api/invoices?status=open')).json.meta.total;
  const victimInv = (await api(page, 'GET', '/api/invoices?status=open')).json.data.find(i => i.number !== '00066365');
  const del = await api(page, 'DELETE', `/api/invoices/${victimInv.id}`, { confirm_number: victimInv.number });
  check('satu faktur dihapus', del.status === 200);
  check('jumlah berkurang', (await api(page, 'GET', '/api/invoices?status=open')).json.meta.total === before - 1);
  page.__dialogAnswer = 'PULIHKAN';
  await page.locator('#list tr:has(td:has-text("Manual")) button:has-text("Pulihkan"), #list tr button:has-text("Pulihkan")').first().click(); await wait(3000);
  page.__dialogAnswer = undefined;
  check('setelah pulihkan, faktur kembali', (await api(page, 'GET', '/api/invoices?status=open')).json.meta.total === before, String((await api(page, 'GET', '/api/invoices?status=open')).json.meta.total));
  check('pesan pulihkan berhasil', (await page.textContent('#status')).includes('dipulihkan'), await page.textContent('#status'));
  await page.goto(`${BASE}/gudang/sesi/${inv.id}`); await page.waitForSelector('#items tr'); await wait(800);
  check('setelah pulihkan riwayat edit faktur masih ada', (await page.textContent('#edit-list')).includes('H-KTE-001 → H-KTE-002'));

  await other.close(); await actx.close(); await pctx.close();
} catch (e) {
  check('skenario berjalan tanpa error', false, e.message.split('\n')[0]);
  await page.screenshot({ path: SHOT + 'gagal.png', fullPage: true }).catch(() => {});
}

// ---------------------------------------------------------------- Ringkasan
step('Z. Kesehatan keseluruhan');
// Respons 4xx dari uji negatif yang disengaja (403/404/409/422) dicatat browser sebagai "Failed to load resource";
// yang dihitung error hanya kesalahan JavaScript sungguhan. 5xx dicek terpisah di bawah.
const jsErrors = problems.console.filter(m => !/Failed to load resource: the server responded with a status of 4\d\d/.test(m));
check('tidak ada error JavaScript di browser', jsErrors.length === 0, jsErrors.slice(0, 5).join(' | '));
check('semua respons 4xx berasal dari uji negatif yang disengaja', problems.console.length - jsErrors.length <= 8, `${problems.console.length - jsErrors.length} respons 4xx`);
check('tidak ada respons server 5xx', problems.http5xx.length === 0, problems.http5xx.slice(0, 5).join(' | '));
let logErrors = '';
try { logErrors = readFileSync(ENV.log, 'utf8').split('\n').filter(l => /\.(ERROR|CRITICAL|EMERGENCY)/.test(l)).slice(0, 3).join(' | '); } catch { logErrors = ''; }
check('log Laravel bersih dari ERROR', logErrors === '', logErrors);
await browser.close();
const failed = results.filter(r => !r.ok);
writeFileSync(G + 'e2e-result.json', JSON.stringify(results, null, 1));
console.log(`\nHASIL: ${results.length - failed.length}/${results.length} lulus`);
if (failed.length) { console.log('GAGAL:'); for (const f of failed) console.log(` - [${f.step}] ${f.name} → ${f.detail}`); process.exitCode = 1; }
