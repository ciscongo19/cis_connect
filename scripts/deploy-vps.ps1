<#
.SYNOPSIS
  Met CIS Connect en ligne en une commande, depuis ce PC : archive, envoi, installation ou mise à jour.

.DESCRIPTION
  1. prépare l'archive (sans .env ni données) ;
  2. l'envoie sur le VPS (mot de passe root demandé) ;
  3. s'y connecte (mot de passe root redemandé) et lance deploy/install.sh,
     ou deploy/update.sh si CIS Connect y est déjà installé.
  Les questions de l'installation s'affichent dans cette fenêtre.
  Aucun mot de passe n'est enregistré par ce script.

.EXAMPLE
  .\scripts\deploy-vps.ps1
#>
param(
  [string]$Server = "168.231.86.170",
  [string]$Domain = "connect.ciscongo.tech",
  # Prépare seulement l'archive, sans rien envoyer.
  [switch]$PackageOnly
)

$root = Split-Path $PSScriptRoot -Parent
$archive = [System.IO.Path]::GetFullPath((Join-Path $root "..\cis-connect-release.tar.gz"))

Write-Host "`n[1/3] Préparation de l'archive" -ForegroundColor Magenta
& (Join-Path $PSScriptRoot "package-release.ps1") -Output $archive | Select-Object -First 1
if (-not $?) { throw "Archive impossible à créer." }
if ($PackageOnly) { return }

Write-Host "`n[2/3] Envoi sur le VPS : entrez le mot de passe root de $Server" -ForegroundColor Magenta
& scp $archive "root@${Server}:/root/cis-connect-release.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "Envoi impossible : vérifiez l'adresse du VPS et le mot de passe root, puis relancez." }

Write-Host "`n[3/3] Installation sur le VPS : entrez de nouveau le mot de passe root" -ForegroundColor Magenta
$remote = 'cd /root; if [ -x /usr/local/sbin/cis-connect-backup ]; then tar -xzf /root/cis-connect-release.tar.gz -C /tmp ./deploy/update.sh && bash /tmp/deploy/update.sh /root/cis-connect-release.tar.gz; else mkdir -p /opt/cis-connect && tar -xzf /root/cis-connect-release.tar.gz -C /opt/cis-connect && bash /opt/cis-connect/deploy/install.sh; fi'
# -t : les questions de l'installation (mots de passe masqués) ont besoin d'un vrai terminal.
& ssh -t "root@$Server" $remote
if ($LASTEXITCODE -ne 0) { throw "L'installation s'est arrêtée : lisez la ligne rouge ci-dessus, corrigez, puis relancez ce script." }

Write-Host "`nCIS Connect est en ligne : https://$Domain" -ForegroundColor Green
