// PDF faktur contoh berisi kode bertitik (seperti faktur 00069635 MGI) untuk uji E2E.
import { chromium } from 'playwright-core';
const OUT = new URL('./pdf/faktur-kode-bertitik.pdf', import.meta.url).pathname.slice(1);
const text = [
  'FAKTUR PENJUALAN PT MITRA GHANIM INDOSARANA',
  'Alamat : Jl. Cempaka No. 1, Tanah Sareal, Bogor',
  'No Faktur : 00069635 Tanggal : Friday, December 04, 2026',
  'Kepada : JATI RAYA MOTOR_SK BUMI HSF Up. : MR. A PAO',
  'Alamat : JL. RAYA KOSASIH 59 SUKABUMI Term : 30 Hari',
  'Nama Barang / Pesanan Jumlah Satuan Harga Satuan Disc. Sub Total',
  'F-TFB-FM31.5 ESPASS 1.6 (AC) 1 Pcs 26,000.00 20.00 20,800.00',
  'F-TFB-FM31 ESPASS 1.3/1.6 (AC) / GRAND CIVIC 88-91 (PS) / HIJET 1.0 (PS) / 1 Pcs 26,000.00 20.00 20,800.00',
  'JIMNY 83-91 (ALT) / KATANA (ALT) / ESPASS 1.6 S89/S91/S92 (ALT) /',
  'VANTREN / BABY BOOMER (ALT)',
  'Empat Puluh Satu Ribu Enam Ratus PENERIMA Dasar Pengenaan Pajak : 37,477.48',
  'Total : Rp 41,600.00',
].join('\n');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();
await page.setContent(`<pre style="font:9pt/1.35 Consolas,monospace">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`);
await page.pdf({ path: OUT, format: 'A4', landscape: true, margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' } });
await browser.close();
console.log('dibuat', OUT);
