// Buat PDF contoh dari teks faktur Zahir di folder tes (untuk diunggah di halaman Faktur baru).
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync } from 'node:fs';

const FIX = 'C:/KERJA/ASHIRATECH/sparepart/tests-js/fixtures';
const OUT = new URL('./pdf/', import.meta.url);
mkdirSync(OUT, { recursive: true });
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();
for (const [src, out, size] of [['faktur-00066365.txt', 'faktur-00066365.pdf', '9pt'], ['penjualan-rincian-hsf.txt', 'penjualan-rincian.pdf', '7.5pt']]) {
  const text = readFileSync(`${FIX}/${src}`, 'utf8');
  await page.setContent(`<pre style="font:${size}/1.35 Consolas,monospace;white-space:pre">${esc(text)}</pre>`);
  await page.pdf({ path: new URL(out, OUT).pathname.slice(1), format: 'A4', landscape: true, margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' } });
  console.log('dibuat', out);
}
await browser.close();
