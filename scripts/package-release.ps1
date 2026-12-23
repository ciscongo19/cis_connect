<#
.SYNOPSIS
  Prépare l'archive à envoyer sur le VPS : le code, sans secrets ni données.

.DESCRIPTION
  Sont exclus : .env (secrets locaux), node_modules et les builds (refaits sur le serveur),
  storage et backups (données), .git.

.EXAMPLE
  .\scripts\package-release.ps1
  scp ..\cis-connect-release.tar.gz root@IP_DU_VPS:/root/
#>
param(
  [string]$Output = (Join-Path (Split-Path $PSScriptRoot -Parent) "..\cis-connect-release.tar.gz")
)
$ErrorActionPreference = "Stop"

$root = Split-Path $PSScriptRoot -Parent
$target = [System.IO.Path]::GetFullPath($Output)
Set-Location $root

# Le tar de Windows : celui de Git for Windows, parfois prioritaire, prend « C: » pour un serveur distant.
$tar = Join-Path $env:SystemRoot "System32\tar.exe"

# Sous Linux, une fin de ligne Windows empêche un script shell de démarrer.
$windowsEndings = Get-ChildItem deploy -File | Where-Object { $_.Extension -ne ".md" -and [System.IO.File]::ReadAllText($_.FullName).Contains("`r") }
if ($windowsEndings) { throw "Fins de ligne Windows dans : $($windowsEndings.Name -join ', ')" }

& $tar -czf $target `
  --exclude=./.git `
  --exclude=./node_modules `
  --exclude="./.next*" `
  --exclude="./.env" `
  --exclude="./.env.local" `
  --exclude="./.env.*.local" `
  --exclude=./storage `
  --exclude=./backups `
  --exclude=./src/generated `
  --exclude="./*.log" `
  --exclude=./tsconfig.tsbuildinfo `
  .
if ($LASTEXITCODE -ne 0) { throw "tar a échoué ($LASTEXITCODE)" }

$sensitive = & $tar -tzf $target | Where-Object { $_ -match '(^|/)\.env($|\.local$)' -or $_ -match '^\./storage/' -or $_ -match '^\./node_modules/' }
if ($sensitive) {
  Remove-Item $target -Force
  throw "Archive annulée, elle contenait : $($sensitive -join ', ')"
}

"{0} ({1:N1} Mo)" -f $target, ((Get-Item $target).Length / 1MB)
"Envoi : scp `"$target`" root@IP_DU_VPS:/root/"
