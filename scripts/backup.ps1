<#
.SYNOPSIS
  Sauvegarde chiffrée de CIS Connect : base MySQL cis_connect + fichiers privés.

.DESCRIPTION
  1. mysqldump --single-transaction (cohérent, sans verrouiller les écritures InnoDB)
  2. archive ZIP (dump + storage/uploads + storage/avatars)
  3. chiffrement AES-256-CBC, clé dérivée de BACKUP_PASSPHRASE (PBKDF2-SHA256, 200 000 itérations),
     intégrité vérifiée par HMAC-SHA256 (encrypt-then-MAC)
  4. rotation : conserve les N dernières sauvegardes

  Planification conseillée (tâche planifiée Windows, chaque nuit) :
    schtasks /Create /SC DAILY /ST 02:00 /TN "CIS Connect Backup" /TR "powershell -File C:\cis-connect\scripts\backup.ps1"

.EXAMPLE
  $env:BACKUP_PASSPHRASE = "phrase-secrete-longue"; .\scripts\backup.ps1 -Destination D:\Sauvegardes
#>
param(
  [string]$Destination = "$PSScriptRoot\..\backups",
  [string]$MysqlBin = "C:\wamp\bin\mysql\mysql5.7.40\bin",
  [string]$Database = "cis_connect",
  [string]$User = "root",
  [string]$Password = "",
  [int]$Keep = 14
)
$ErrorActionPreference = "Stop"
if (-not $env:BACKUP_PASSPHRASE) { throw "Définissez la variable d'environnement BACKUP_PASSPHRASE." }

$root = Resolve-Path "$PSScriptRoot\.."
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$work = Join-Path $env:TEMP "cis-backup-$stamp"
New-Item -ItemType Directory -Force $work, $Destination | Out-Null

try {
  # 1. Dump MySQL
  $dump = Join-Path $work "cis_connect.sql"
  $dumpArgs = @("--user=$User", "--single-transaction", "--routines", "--triggers", "--default-character-set=utf8mb4", "--result-file=$dump", $Database)
  if ($Password) { $dumpArgs = @("--password=$Password") + $dumpArgs }
  & "$MysqlBin\mysqldump.exe" @dumpArgs
  if ($LASTEXITCODE -ne 0) { throw "mysqldump a échoué ($LASTEXITCODE)" }

  # 2. Archive (dump + fichiers privés)
  foreach ($folder in "uploads", "avatars") {
    $source = Join-Path $root "storage\$folder"
    if (Test-Path $source) { Copy-Item $source (Join-Path $work $folder) -Recurse }
  }
  $zip = Join-Path $env:TEMP "cis-backup-$stamp.zip"
  Compress-Archive -Path "$work\*" -DestinationPath $zip -CompressionLevel Optimal

  # 3. Chiffrement : [sel 16][IV 16][données AES][HMAC 32]
  $salt = New-Object byte[] 16; $iv = New-Object byte[] 16
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $rng.GetBytes($salt); $rng.GetBytes($iv)
  $kdf = New-Object System.Security.Cryptography.Rfc2898DeriveBytes($env:BACKUP_PASSPHRASE, $salt, 200000, [System.Security.Cryptography.HashAlgorithmName]::SHA256)
  $keys = $kdf.GetBytes(64)
  $aes = [System.Security.Cryptography.Aes]::Create()
  $aes.Key = $keys[0..31]; $aes.IV = $iv; $aes.Mode = "CBC"; $aes.Padding = "PKCS7"
  $plain = [System.IO.File]::ReadAllBytes($zip)
  $cipher = $aes.CreateEncryptor().TransformFinalBlock($plain, 0, $plain.Length)
  $body = $salt + $iv + $cipher
  $hmac = New-Object System.Security.Cryptography.HMACSHA256(, [byte[]]$keys[32..63])
  $out = Join-Path $Destination "cis-connect-$stamp.bak"
  [System.IO.File]::WriteAllBytes($out, $body + $hmac.ComputeHash($body))
  Write-Host "✔ Sauvegarde chiffrée : $out ($([math]::Round((Get-Item $out).Length / 1MB, 2)) Mo)"

  # 4. Rotation
  Get-ChildItem $Destination -Filter "cis-connect-*.bak" | Sort-Object Name -Descending | Select-Object -Skip $Keep | Remove-Item
}
finally {
  Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
  if ($zip) { Remove-Item $zip -Force -ErrorAction SilentlyContinue }
}
