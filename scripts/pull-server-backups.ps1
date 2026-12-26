<#
.SYNOPSIS
  Downloads the database backups from your server to THIS computer, then checks that every copy is complete and readable.

.DESCRIPTION
  The database lives on the server; its backups (a nightly one, plus the full backup of Atlas taken before the move) are files in
  /var/backups/7heaven and /var/backups/7heaven-atlas-final. This copies them here, so that even if the server were lost you still
  hold all of your data. Run it whenever you like - for example once a week. Files already downloaded are simply refreshed.
  The backups contain customer data and password hashes: keep the folder private and do not share it.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\pull-server-backups.ps1 -Server root@187.126.116.71

.PARAMETER Server
  Where to connect, as user@address (the address is on the Hostinger VPS overview page). You will be asked for the server password.
.PARAMETER Dest
  Where to keep the copies on this computer (default: 7heaven-db-backups in your user folder).
#>
param(
  [Parameter(Mandatory = $true)][string]$Server,
  [string]$Dest = (Join-Path $HOME '7heaven-db-backups')
)
$ErrorActionPreference = 'Stop'

if (-not (Get-Command scp -ErrorAction SilentlyContinue)) {
  throw "The 'scp' program is missing. Turn on 'OpenSSH Client' in Windows (Settings > Apps > Optional features), then run this again."
}

$daily = Join-Path $Dest 'daily'
$final = Join-Path $Dest 'atlas-final'
New-Item -ItemType Directory -Force -Path $daily, $final | Out-Null

Write-Host "`nDownloading the nightly backups from $Server ..."
scp -r "${Server}:/var/backups/7heaven/." $daily
if ($LASTEXITCODE -ne 0) { throw "Could not download /var/backups/7heaven (is the address right, and is SSH allowed from this computer?)." }

Write-Host "`nDownloading the full backup taken before the move (if there is one) ..."
scp -r "${Server}:/var/backups/7heaven-atlas-final/." $final
if ($LASTEXITCODE -ne 0) { Write-Warning "No /var/backups/7heaven-atlas-final yet - that is normal until the move to the server has been done." }

Write-Host "`nChecking every copy ..."
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$checker = Join-Path $here 'check-backup.mjs'
if (Get-Command node -ErrorAction SilentlyContinue) {
  $bad = 0
  foreach ($dir in @($daily, $final)) {
    if (Get-ChildItem -Path $dir -Directory -ErrorAction SilentlyContinue) {
      node $checker $dir
      if ($LASTEXITCODE -ne 0) { $bad++ }
    }
  }
  if ($bad -gt 0) { throw "Some copies are NOT complete - download again, and do not rely on those until they pass." }
  Write-Host "`nDone. All copies are complete and readable. They are in: $Dest" -ForegroundColor Green
} else {
  Write-Warning "Node.js is not installed here, so the copies could not be checked automatically (they are in $Dest)."
}
