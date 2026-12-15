# WebIDE Local SSH Companion Bootstrapper (Windows PowerShell)
# Prefers standalone Windows native SSH bridge (with native ConPTY terminal support),
# falling back to lightweight Node.js companion.mjs (>= 18) if download fails.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$Origin = '%ORIGIN%'
$Mode = '%COMP_MODE%'
$Tool = '%COMP_TOOL%'
if ($Mode -notin @('ssh', 'sys')) { $Mode = 'ssh' }
if ($Tool -notmatch '^[a-z0-9-]+$') { $Tool = 'ssh' }
$BinBase = if ($env:WEBCODER_BIN_BASE) { $env:WEBCODER_BIN_BASE } else { 'https://github.com/joinnymike-gif/webCoder/releases/latest/download' }
$Dir = Join-Path $env:USERPROFILE '.webcoder'
New-Item -ItemType Directory -Force -Path $Dir | Out-Null

$UseNative = $true
$BinDst = Join-Path $Dir 'webide-ssh-bridge.exe'
try {
  Write-Host '[WebIDE] Downloading standalone Windows SSH bridge (ConPTY)...'
  Invoke-WebRequest -Uri "$BinBase/webide-ssh-bridge-windows-amd64.exe" -OutFile $BinDst
} catch {
  $UseNative = $false
}

if ($UseNative -and (Test-Path $BinDst)) {
  if ($Mode -eq 'sys') {
    & $BinDst --enable-sys-tools --tool $Tool --origins $Origin --webide $Origin --open
  } else {
    & $BinDst --origins $Origin --webide $Origin --open
  }
  exit $LASTEXITCODE
}

$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
$UseNode = $false
if ($NodeCmd) {
  try {
    $Maj = [int](& node -p "process.versions.node.split('.')[0]")
    if ($Maj -ge 18) { $UseNode = $true }
  } catch {}
}

if ($UseNode) {
  Write-Host '[WebIDE] Falling back to lightweight Node companion.mjs (~28 KB)...'
  $Dst = Join-Path $Dir 'companion.mjs'
  Invoke-WebRequest -Uri "$Origin/companion/companion.mjs" -OutFile $Dst
  if ($Mode -eq 'sys') {
    & node $Dst --enable-sys-tools --tool $Tool --origins $Origin --webide $Origin --open
  } else {
    & node $Dst --enable-ssh --origins $Origin --webide $Origin --open
  }
} else {
  Write-Error 'Failed to download Windows SSH bridge and Node.js >= 18 was not found.'
}
