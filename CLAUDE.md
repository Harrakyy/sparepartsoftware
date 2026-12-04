# Installer Verifikasi Faktur — petunjuk untuk AI

Dokumen utama ada di repo aplikasi: **`C:\KERJA\ASHIRATECH\sparepart\docs\SERAH-TERIMA-AI.md`** (apa aplikasinya,
cara terpasang di klien PT MGI, riwayat update, pekerjaan berikutnya, aturan). Baca itu dulu.

Repo ini: PowerShell 5.1 + Inno Setup 6.
- `build.ps1 -AppRef <ref>` → `dist\Verifikasi-Faktur-Setup-1.0.0.exe` (menolak bila `composer audit` tidak bersih).
- `scripts\` = logika pasang/update/copot (diuji Pester di `tests\`), `templates\` = httpd.conf & php.ini.
- `tests\e2e\` = uji ujung-ke-ujung di server mirip komputer master (Apache + PHP dari stage, tanpa Laragon).
- Update klien hanya mengganti `C:\VerifikasiFaktur\app`; `data\` (database, lisensi) tidak pernah disentuh.
