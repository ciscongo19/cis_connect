<#
.SYNOPSIS
  Restauration d'une sauvegarde chiffrée produite par backup.ps1.

.DESCRIPTION
  Vérifie l'HMAC (intégrité + bonne phrase secrète), déchiffre, restaure la base puis les fichiers.
  Par défaut la restauration se fait dans une base de TEST (cis_connect_restore) afin de valider
  la procédure sans toucher à la production. Utilisez -Database cis_connect pour une vraie reprise.

.EXAMPLE
  $env:BACKUP_PASSPHRASE = "phrase-secrete-longue"
  .\scripts\restore.ps1 -File .\backups\cis-connect-20261029-020000.bak
#>
param(
  [Parameter(Mandatory = $true)][string]$File,
  [string]$MysqlBin = "C:\wamp\bin\mysql\mysql5.7.40\bin",
  [string]$Database = "cis_connect_restore",
  [string]$User = "root",
  [string]$Password = "",
  [switch]$RestoreFiles
)
$ErrorActionPreference = "Stop"
if (-not $env:BACKUP_PASSPHRASE) { throw "Définissez la variable d'environnement BACKUP_PASSPHRASE." }

$data = [System.IO.File]::ReadAllBytes((Resolve-Path $File))
$salt = $data[0..15]; $iv = $data[16..31]
$body = $data[0..($data.Length - 33)]; $mac = $data[($data.Length - 32)..($data.Length - 1)]
$kdf = New-Object System.Security.Cryptography.Rfc2898DeriveBytes($env:BACKUP_PASSPHRASE, [byte[]]$salt, 200000, [System.Security.Cryptography.HashAlgorithmName]::SHA256)
$keys = $kdf.GetBytes(64)
$hmac = New-Object System.Security.Cryptography.HMACSHA256(, [byte[]]$keys[32..63])
if ([Convert]::ToBase64String($hmac.ComputeHash([byte[]]$body)) -ne [Convert]::ToBase64String([byte[]]$mac)) {
  throw "Intégrité invalide : fichier altéré ou phrase secrète incorrecte."
}
$aes = [System.Security.Cryptography.Aes]::Create()
$aes.Key = $keys[0..31]; $aes.IV = [byte[]]$iv; $aes.Mode = "CBC"; $aes.Padding = "PKCS7"
$cipher = [byte[]]$data[32..($data.Length - 33)]
$plain = $aes.CreateDecryptor().TransformFinalBlock($cipher, 0, $cipher.Length)

$work = Join-Path $env:TEMP "cis-restore-$(Get-Date -Format yyyyMMddHHmmss)"
New-Item -ItemType Directory -Force $work | Out-Null
try {
  $zip = "$work.zip"
  [System.IO.File]::WriteAllBytes($zip, $plain)
  Expand-Archive $zip -DestinationPath $work

  $auth = @("--user=$User"); if ($Password) { $auth += "--password=$Password" }
  & "$MysqlBin\mysql.exe" @auth -e "CREATE DATABASE IF NOT EXISTS ``$Database`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
  Get-Content (Join-Path $work "cis_connect.sql") -Raw -Encoding UTF8 | & "$MysqlBin\mysql.exe" @auth --default-character-set=utf8mb4 $Database
  if ($LASTEXITCODE -ne 0) { throw "Import MySQL échoué ($LASTEXITCODE)" }
  Write-Host "✔ Base restaurée dans '$Database'"

  foreach ($folder in "uploads", "avatars") {
    if (-not ($RestoreFiles -and (Test-Path "$work\$folder"))) { continue }
    $target = Join-Path (Resolve-Path "$PSScriptRoot\..") "storage\$folder"
    New-Item -ItemType Directory -Force $target | Out-Null
    Copy-Item "$work\$folder\*" $target -Recurse -Force
    Write-Host "✔ Fichiers restaurés dans $target"
  }
}
finally {
  Remove-Item $work, "$work.zip" -Recurse -Force -ErrorAction SilentlyContinue
}
