# Server mirip komputer master MGI: app dari stage installer, Apache + PHP stage, PATH Windows bawaan (tanpa Laragon).
# Membuat salinan bersih di folder ini, migrasi, lalu menjalankan Apache di port 8793 (dibiarkan jalan; pid di apache.pid).
$ErrorActionPreference = 'Stop'
$port = 8793
$stage = 'C:\KERJA\ASHIRATECH\sparepartsoftware\stage'
$work = Join-Path $PSScriptRoot 'run'
$slash = { param($p) $p.TrimEnd('\') -replace '\\', '/' }

if (Test-Path "$PSScriptRoot\apache.pid") { $old = Get-Content "$PSScriptRoot\apache.pid"; Get-Process -Id $old -ErrorAction SilentlyContinue | Stop-Process -Force }
if (Test-Path $work) { cmd /c rmdir /s /q "$work" }
New-Item -ItemType Directory "$work\logs", "$work\backup" | Out-Null
robocopy "$stage\app" "$work\app" /E /NFL /NDL /NJH /NJS /NP | Out-Null
robocopy "$stage\storage-template" "$work\app\storage" /E /NFL /NDL /NJH /NJS /NP | Out-Null
$db = "$work\db.sqlite"; New-Item -ItemType File $db | Out-Null
$key = 'base64:' + [Convert]::ToBase64String((1..32 | ForEach-Object { [byte](Get-Random -Max 256) }))
@"
APP_NAME="Verifikasi Faktur"
APP_ENV=production
APP_KEY=$key
APP_DEBUG=false
APP_URL=http://127.0.0.1:$port
APP_EDITION=offline
APP_PAIRING_CODE=UJIE2E23
LOG_CHANNEL=single
LOG_LEVEL=warning
DB_CONNECTION=sqlite
DB_DATABASE='$db'
BACKUP_DIR='$work\backup'
SESSION_DRIVER=file
CACHE_STORE=file
QUEUE_CONNECTION=sync
"@ | Set-Content "$work\app\.env" -Encoding ascii

$php = "$stage\php"
[IO.File]::WriteAllText("$work\php.ini", ([IO.File]::ReadAllText('C:\KERJA\ASHIRATECH\sparepartsoftware\templates\php.ini')).Replace('__PHP_DIR__', $php))
$clean = "$env:SystemRoot\System32;$env:SystemRoot;$env:SystemRoot\System32\Wbem;$env:SystemRoot\System32\WindowsPowerShell\v1.0"
Set-Content "$PSScriptRoot\env.json" (@{ php = "$php\php.exe"; ini = "$work\php.ini"; artisan = "$work\app\artisan"; path = $clean; log = "$work\app\storage\logs\laravel.log"; base = "http://127.0.0.1:$port" } | ConvertTo-Json)

$psi = New-Object Diagnostics.ProcessStartInfo "$php\php.exe", "-c `"$work\php.ini`" `"$work\app\artisan`" migrate --force"
$psi.UseShellExecute = $false; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.EnvironmentVariables['PATH'] = $clean
$m = [Diagnostics.Process]::Start($psi); $out = $m.StandardOutput.ReadToEnd() + $m.StandardError.ReadToEnd(); $m.WaitForExit()
"migrate exit $($m.ExitCode)"; if ($m.ExitCode -ne 0) { $out; exit 1 }

$server = "$stage\apache\Apache24"
$conf = ([IO.File]::ReadAllText('C:\KERJA\ASHIRATECH\sparepartsoftware\templates\httpd.conf')).
    Replace('__SERVER_ROOT__', (& $slash $server)).Replace('__APP_PUBLIC__', (& $slash "$work\app\public")).
    Replace('__PHP_DIR__', (& $slash $php)).Replace('__PORT__', [string]$port).
    Replace('"logs/error.log"', '"' + (& $slash "$work\logs\error.log") + '"').
    Replace('"logs/access.log"', '"' + (& $slash "$work\logs\access.log") + '"')
[IO.File]::WriteAllText("$work\httpd.conf", $conf.Replace('PHPIniDir "' + (& $slash $php) + '"', 'PHPIniDir "' + (& $slash $work) + '"'))
# Tanpa -X: Apache Windows memakai proses anak multi-thread, seperti layanan di MGI (beberapa komputer scan sekaligus).
$psi = New-Object Diagnostics.ProcessStartInfo "$server\bin\httpd.exe", "-f `"$work\httpd.conf`""
$psi.UseShellExecute = $false; $psi.EnvironmentVariables['PATH'] = $clean
$proc = [Diagnostics.Process]::Start($psi)
Set-Content "$PSScriptRoot\apache.pid" $proc.Id
Start-Sleep 3
"apache pid $($proc.Id); up " + (Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:$port/up" -TimeoutSec 30).StatusCode
