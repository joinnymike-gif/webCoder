# WebIDE Local SSH Companion Bootstrapper (Windows PowerShell)
# Auto-detects Node.js >= 18: downloads ~28 KB companion.mjs when available,
# otherwise downloads the standalone zero-dependency Windows native executable.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$Origin = '%ORIGIN%'
$BinBase = if ($env:WEBCODER_BIN_BASE) { $env:WEBCODER_BIN_BASE } else { 'https://github.com/joinnymike-gif/webCoder/releases/latest/download' }
$Dir = Join-Path $env:USERPROFILE '.webcoder'
New-Item -ItemType Directory -Force -Path $Dir | Out-Null

$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
$UseNode = $false
if ($NodeCmd) {
  try {
    $Maj = [int](& node -p "process.versions.node.split('.')[0]")
    if ($Maj -ge 18) { $UseNode = $true }
  } catch {}
}

if ($UseNode) {
  Write-Host '[WebIDE] Node.js >= 18 detected — downloading lightweight companion.mjs (~28 KB)...'
  $Dst = Join-Path $Dir 'companion.mjs'
  Invoke-WebRequest -Uri "$Origin/companion/companion.mjs" -OutFile $Dst
  & node $Dst --enable-ssh --origins $Origin --webide $Origin --open
} else {
  Write-Host '[WebIDE] Node.js not found — downloading standalone webide-ssh-bridge-windows-amd64.exe...'
  $Dst = Join-Path $Dir 'webide-ssh-bridge.exe'
  Invoke-WebRequest -Uri "$BinBase/webide-ssh-bridge-windows-amd64.exe" -OutFile $Dst
  & $Dst --origins $Origin --webide $Origin --open
}
