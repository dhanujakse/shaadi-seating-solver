# Starts the whole website on this computer.
#   .\start.ps1          open it here
#   .\start.ps1 -Phone   also let phones on the same Wi-Fi open it, so you can scan the QR code
param([switch]$Phone)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

foreach ($tool in 'python', 'npm') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "Please install $tool first (Python 3.11 or newer, and Node.js 20 or newer)." }
}
foreach ($port in 8000, 5173) {
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) { throw "Port $port is already in use. Is the website already running in another window?" }
}

$python = '.venv\Scripts\python.exe'
if (-not (Test-Path $python)) {
    Write-Host 'First start: preparing Python. This takes a few minutes, once.'
    python -m venv .venv
}
& $python -c "import sys; from importlib.util import find_spec as f; sys.exit(any(f(m) is None for m in ('fastapi', 'uvicorn', 'ortools', 'mangum', 'openpyxl', 'defusedxml')))"
if ($LASTEXITCODE -ne 0) {
    & $python -m pip install -q -r backend\requirements-dev.txt
    if ($LASTEXITCODE -ne 0) { throw 'The Python packages could not be installed.' }
}
if (-not (Test-Path 'frontend\node_modules\framer-motion') -or -not (Test-Path 'frontend\node_modules\qrcode.react')) {
    Write-Host 'Preparing the website.'
    npm --prefix frontend ci
    if ($LASTEXITCODE -ne 0) { throw 'The website packages could not be installed.' }
}

$server = Start-Process $python -ArgumentList '-m', 'uvicorn', 'app.main:app', '--port', '8000' -WorkingDirectory backend -NoNewWindow -PassThru
try {
    Write-Host ''
    Write-Host '  Open http://localhost:5173 in your browser. Press Ctrl+C here to stop.' -ForegroundColor Green
    if ($Phone) { Write-Host '  Phones on your Wi-Fi can scan the QR code. If Windows asks, allow access on private networks.' -ForegroundColor Green }
    Write-Host ''
    npm --prefix frontend run $(if ($Phone) { 'phone' } else { 'dev' })
}
finally {
    if (-not $server.HasExited) { taskkill /PID $server.Id /T /F | Out-Null }
}
