param(
  [Parameter(Mandatory = $true)][string]$Workspace,
  [string]$Dsh = 'dsh',
  [string]$Codex = 'codex',
  [string]$Antigravity = 'agy',
  [ValidateRange(1024,65535)][int]$Port = 3187
)
$ErrorActionPreference = 'Stop'
$folder = Get-Item -LiteralPath $Workspace
if (-not $folder.PSIsContainer) { throw 'Workspace must be a scratch folder.' }
$null = Get-Command $Dsh -ErrorAction Stop
$keys = @('DSH_HOME','RELAY_WORKSPACE','RELAY_CODEX_BIN','RELAY_AGY_BIN','RELAY_PORT')
$previous = @{}
foreach ($entry in $keys) { $previous[$entry] = [Environment]::GetEnvironmentVariable($entry, 'Process') }
try {
  $env:DSH_HOME = Join-Path $HOME '.relay-dsh'
  $env:RELAY_WORKSPACE = $folder.FullName
  $env:RELAY_CODEX_BIN = $Codex
  $env:RELAY_AGY_BIN = $Antigravity
  $env:RELAY_PORT = [string]$Port
  $profileDir = Join-Path $env:DSH_HOME 'profiles/web'
  $manifest = Join-Path $profileDir 'package.json'
  if (-not (Test-Path -LiteralPath $manifest)) {
    & $Dsh --profile web --dump-config | Out-Null
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $manifest)) { throw 'DSH test profile creation failed.' }
  }
  $install = Join-Path $profileDir 'node_modules/@relay-lab/dsh-dual-agent'
  New-Item -ItemType Directory -Path $install -Force | Out-Null
  foreach ($file in @('package.json','index.js','client.js','routing.js','transport.js','cordis.patch.yml','branding.js','realdo.svg')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $install $file) -Force
  }
  $profile = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
  if ($null -eq $profile.dependencies) { $profile | Add-Member -NotePropertyName dependencies -NotePropertyValue ([pscustomobject]@{}) -Force }
  $profile.dependencies | Add-Member -NotePropertyName '@relay-lab/dsh-dual-agent' -NotePropertyValue '0.4.0' -Force
  $json = $profile | ConvertTo-Json -Depth 16
  [System.IO.File]::WriteAllText($manifest, $json, [System.Text.UTF8Encoding]::new($false))
  $patch = Join-Path $install 'cordis.patch.yml'
  & $Dsh --profile web --patch $patch --host 127.0.0.1 --port $Port
} finally {
  foreach ($entry in $keys) { [Environment]::SetEnvironmentVariable($entry, $previous[$entry], 'Process') }
}
