# Mettre CIS Connect en ligne sur un VPS Hostinger

Adresse finale : **https://connect.ciscongo.tech**

Le script `deploy/install.sh` installe et configure tout sur le VPS : Node.js, MariaDB, Nginx, HTTPS, relais d'appels, pare-feu, service et sauvegardes.

**Avant de commencer :** VPS sous **Ubuntu 22.04 ou 24.04**, au moins 2 Go de RAM, et l'adresse IP et le mot de passe root (panneau Hostinger › VPS).

## Étape 1 — Faire pointer le domaine vers le VPS

Dans Hostinger › **Domaines › ciscongo.tech › DNS**, créez cet enregistrement :

| Type | Nom | Valeur | TTL |
|---|---|---|---|
| A | `connect` | adresse IP du VPS | 3600 |

S'il existe déjà un enregistrement `AAAA` ou `CNAME` pour `connect`, supprimez-le : il ferait échouer le certificat.

Vérifiez depuis votre PC (PowerShell), jusqu'à obtenir l'IP du VPS (quelques minutes en général) :

```powershell
nslookup connect.ciscongo.tech
```

## Étape 2 — Ouvrir les ports dans le pare-feu Hostinger

Si un pare-feu est activé dans Hostinger › **VPS › Sécurité › Pare-feu**, autorisez :

| Port | Protocole | Usage |
|---|---|---|
| 22 | TCP | SSH (sans lui, vous perdez l'accès) |
| 80, 443 | TCP | Site et certificat |
| 3478 | TCP et UDP | Appels (TURN) |
| 5349 | TCP | Appels (TURN chiffré) |
| 49160-49200 | UDP | Appels (relais) |

## Étape 3 — Préparer et envoyer le code

Sur votre PC, dans PowerShell, à la racine du projet :

```powershell
.\scripts\package-release.ps1
scp ..\cis-connect-release.tar.gz root@IP_DU_VPS:/root/
```

L'archive contient le code, sans vos secrets (`.env`) ni vos données locales.

## Étape 4 — Installer sur le VPS

Connectez-vous au VPS :

```powershell
ssh root@IP_DU_VPS
```

Vérifiez d'abord que rien n'occupe déjà le site :

```bash
ss -tlnp | grep -E ':(80|443|3306) '
```

`mysqld` ou `mariadbd` sur le port 3306 est normal si votre base est sur ce VPS. `nginx` sur les ports 80 et 443 est normal : les autres sites de ce VPS sont conservés et CIS Connect ajoute le sien, sur le port interne 3210. Si Apache ou un panneau (Plesk, CyberPanel…) occupe ces ports, arrêtez-vous : le script risque d'entrer en conflit avec lui.

Sur un VPS qui héberge d'autres applications, le script ne les modifie pas : il n'active pas le pare-feu s'il coupe d'autres services (il vous le signale) et ne met pas à jour la version de Node du serveur.

Puis lancez l'installation :

```bash
mkdir -p /opt/cis-connect
tar -xzf /root/cis-connect-release.tar.gz -C /opt/cis-connect
bash /opt/cis-connect/deploy/install.sh
```

Comptez 5 à 15 minutes. Le script vous pose ces questions une seule fois :

- **Base de données** (`cis_connect`, utilisateur `ciscongob`) : le serveur (Entrée si elle est sur ce VPS), le port (Entrée pour 3306) et le mot de passe. La saisie reste invisible, c'est normal. Si aucune base n'existe sur le VPS, MariaDB est installé et la base créée avec ce mot de passe. Une base contenant déjà d'autres tables est refusée sans y toucher.
- **Premier administrateur** : e-mail, prénom, nom et mot de passe (10 caractères minimum, avec lettres et chiffres). L'e-mail sert seulement d'identifiant de connexion : l'application n'envoie aucun mail, une adresse comme `admin@ciscongo.tech` convient, même sans boîte mail.

 Si quelque chose échoue, corrigez la cause indiquée et relancez la même commande : ce qui existe déjà est conservé.

## Étape 5 — Après l'installation

1. **Sauvegardez la clé des sauvegardes hors du VPS**, dans un gestionnaire de mots de passe. Sans elle, les sauvegardes sont illisibles :
   ```bash
   cat /etc/cis-connect/backup.pass
   ```
2. **Connectez-vous** sur https://connect.ciscongo.tech avec le compte administrateur.
3. **Réglez l'inscription** dans Administration › Sécurité. Par défaut, **n'importe qui sur Internet peut créer un compte**. Activez la validation par un administrateur, ou limitez l'inscription aux adresses de votre domaine.
4. **Essayez un appel vidéo** entre un PC et un téléphone en 4G, et une réunion avec un invité sans compte : c'est le test que seul le vrai réseau permet.

Ne lancez jamais `npm run db:seed` en production : il crée des comptes de démonstration avec un mot de passe commun.

## Mettre à jour plus tard

Sur votre PC :

```powershell
.\scripts\package-release.ps1
scp ..\cis-connect-release.tar.gz root@IP_DU_VPS:/root/
```

Sur le VPS (sauvegarde automatique, migrations, build, redémarrage ; `.env` et les données sont conservés) :

```bash
tar -xzf /root/cis-connect-release.tar.gz -C /tmp ./deploy/update.sh
bash /tmp/deploy/update.sh /root/cis-connect-release.tar.gz
```

Les personnes connectées sont déconnectées quelques secondes pendant le redémarrage : préférez un moment creux.

## En cas de problème

| Symptôme | Commande ou cause |
|---|---|
| Le site ne répond pas | `systemctl status cis-connect` puis `journalctl -u cis-connect -n 50` |
| Erreur 502 | L'application est arrêtée : même commandes |
| « Connexion à la base impossible » | Mauvais mot de passe ou serveur ; pour une base distante, autorisez l'IP du VPS dans le panneau. Relancez ensuite l'installation |
| Certificat refusé | Le DNS ne pointe pas encore vers le VPS, ou le port 80 est fermé (étapes 1 et 2) |
| Appels bloqués sur « Connexion… » | Ports TURN fermés (étape 2) ; `systemctl status coturn` |
| Sauvegardes | Journal : `/var/log/cis-connect-backup.log` ; fichiers : `/var/backups/cis-connect` |

**Les sauvegardes restent sur le VPS** : s'il disparaît, elles disparaissent avec lui. Récupérez-les régulièrement, ou activez aussi les sauvegardes Hostinger :

```powershell
scp root@IP_DU_VPS:/var/backups/cis-connect/* D:\Sauvegardes\cis-connect\
```

Pour restaurer une sauvegarde :

```bash
mkdir -p /tmp/restauration
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:/etc/cis-connect/backup.pass -in /var/backups/cis-connect/FICHIER.tar.gz.enc | tar -xz -C /tmp/restauration
systemctl stop cis-connect
mariadb --defaults-extra-file=/etc/cis-connect/db.cnf cis_connect < /tmp/restauration/cis_connect.sql
rsync -a /tmp/restauration/cis-connect/ /var/lib/cis-connect/
chown -R cisconnect:cisconnect /var/lib/cis-connect
systemctl start cis-connect
```

Le fichier `env` de la sauvegarde contient les secrets d'origine : remettez-le dans `/opt/cis-connect/.env` si vous restaurez sur un nouveau serveur, sinon la vérification du journal d'audit échouera.
