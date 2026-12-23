#!/usr/bin/env bash
# CIS Connect — première installation sur un VPS Ubuntu 22.04 ou 24.04.
#   sudo bash /opt/cis-connect/deploy/install.sh
# Peut être relancé sans risque : ce qui existe déjà (secrets, base, certificat, administrateur) est conservé.
# Le VPS peut héberger d'autres sites : Nginx, les autres ports, le pare-feu et leur Node ne sont pas modifiés.
set -euo pipefail

DOMAIN="connect.ciscongo.tech"
APP_DIR="/opt/cis-connect"
DATA_DIR="/var/lib/cis-connect"
APP_USER="cisconnect"
NODE_MAJOR="24"
NODE_MIN="22"
APP_PORT="3210"
DB_NAME="cis_connect"
DB_USER="ciscongob"
DB_CONF="/etc/cis-connect/db.cnf"
# E-mail facultatif : Let's Encrypt s'en sert seulement pour prévenir d'un certificat qui expire.
CERT_EMAIL="${1:-}"

step() { printf '\n\033[1;35m▶ %s\033[0m\n' "$1"; }
fail() { printf '\n\033[1;31m✖ %s\033[0m\n' "$1" >&2; exit 1; }
as_app() { sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && $1"; }

[ "$(id -u)" -eq 0 ] || fail "Lancez ce script avec sudo."
[ -f "$APP_DIR/package.json" ] || fail "Code introuvable dans $APP_DIR : décompressez d'abord l'archive."

step "Vérification du DNS"
PUBLIC_IP="$(curl -4 -fsS --max-time 10 https://api.ipify.org || true)"
DNS_IP="$(getent ahostsv4 "$DOMAIN" | awk 'NR==1 {print $1}' || true)"
echo "IP de ce serveur : ${PUBLIC_IP:-inconnue} · $DOMAIN pointe vers : ${DNS_IP:-rien}"
[ -n "$DNS_IP" ] || fail "$DOMAIN ne pointe vers aucune adresse : créez l'enregistrement DNS A, attendez quelques minutes, puis relancez."
[ -z "$PUBLIC_IP" ] || [ "$DNS_IP" = "$PUBLIC_IP" ] || fail "$DOMAIN pointe vers $DNS_IP au lieu de $PUBLIC_IP : corrigez l'enregistrement DNS A, puis relancez."

step "Port de l'application"
if ss -tlnH | awk '{print $4}' | grep -qE "[:.]$APP_PORT\$" && ! systemctl is-active --quiet cis-connect; then
  fail "Le port $APP_PORT est déjà utilisé par une autre application : $(ss -tlnpH | grep -E "[:.]$APP_PORT[[:space:]]" | head -1)"
fi
echo "Port $APP_PORT disponible."

step "Mémoire d'échange (le build a besoin d'environ 2 Go)"
if [ "$(swapon --show --noheadings | wc -l)" -eq 0 ] && [ "$(awk '/MemTotal/ {print $2}' /proc/meminfo)" -lt 4000000 ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

step "Paquets système"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates openssl rsync ufw nginx certbot coturn build-essential
# Le service utilise /usr/bin/node. Une version système trop ancienne n'est pas remplacée :
# d'autres applications de ce serveur peuvent en dépendre.
if [ ! -x /usr/bin/node ]; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
elif [ "$(/usr/bin/node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_MIN" ]; then
  fail "Node $(/usr/bin/node -v) est installé et CIS Connect demande au moins Node $NODE_MIN. Vérifiez qu'aucune autre application n'en dépend avant de le mettre à jour."
fi
echo "Node $(/usr/bin/node -v)"

step "Pare-feu"
# « || true » : awk s'arrête au premier résultat, ce qui ferait échouer le tube avec pipefail.
SSH_PORT="$(sshd -T 2>/dev/null | awk '/^port / {print $2; exit}' || true)"
ufw allow "${SSH_PORT:-22}/tcp"
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 3478
ufw allow 5349/tcp
ufw allow 49160:49200/udp
# Pare-feu déjà éteint : on ne l'active pas si d'autres services écoutent, ils seraient coupés sans prévenir.
if ! ufw status | grep -q "Status: active"; then
  OTHER_PORTS="$(ss -tlnH | awk '{print $4}' | grep -vE '^(127\.|\[::1\])' | sed 's/.*://' | sort -un | grep -vxE "${SSH_PORT:-22}|80|443|3478|5349" | tr '\n' ' ' || true)"
  if [ -n "$OTHER_PORTS" ]; then
    echo "⚠ Pare-feu laissé éteint : d'autres services écoutent sur les ports $OTHER_PORTS. Activez-le vous-même après avoir autorisé ceux qui doivent rester publics (ufw allow PORT, puis ufw enable)."
  else
    ufw --force enable
  fi
fi

step "Utilisateur et dossiers"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$DATA_DIR"/{uploads,avatars,statuses} /var/backups/cis-connect /etc/cis-connect /var/www/certbot
chown -R "$APP_USER:$APP_USER" "$APP_DIR" "$DATA_DIR"
chmod 750 "$DATA_DIR"
chmod 700 /var/backups/cis-connect /etc/cis-connect

step "Base de données"
# Le mot de passe n'est jamais écrit dans le projet : il est demandé ici, puis conservé dans deux fichiers
# lisibles seulement par root ou par le service : /etc/cis-connect/db.cnf et .env.
db() { "$DB_CLIENT" --defaults-extra-file="$DB_CONF" "$@"; }
DB_URL_UPDATE=""
if [ ! -f "$DB_CONF" ]; then
  read -r -p "Serveur de la base [127.0.0.1] : " DB_HOST
  DB_HOST="${DB_HOST:-127.0.0.1}"
  [ "$DB_HOST" = "localhost" ] && DB_HOST="127.0.0.1"
  read -r -p "Port [3306] : " DB_PORT
  DB_PORT="${DB_PORT:-3306}"
  read -r -s -p "Mot de passe de l'utilisateur $DB_USER : " DB_PASSWORD; echo
  [ -n "$DB_PASSWORD" ] || fail "Mot de passe vide."
  case "$DB_PASSWORD" in *\'*|*\"*|*\\*|*\`*) fail "Choisissez un mot de passe sans apostrophe, guillemet, barre oblique inverse ni accent grave." ;; esac

  # Aucune base sur ce serveur : on l'installe. Si MySQL est déjà là, surtout pas : apt pourrait le désinstaller.
  if [ "$DB_HOST" = "127.0.0.1" ] && ! ss -tln | grep -qE '[:.]'"$DB_PORT"'[[:space:]]'; then
    echo "Aucune base n'écoute sur le port $DB_PORT : installation de MariaDB."
    apt-get install -y mariadb-server
    systemctl enable --now mariadb
    mariadb <<SQL
CREATE DATABASE IF NOT EXISTS $DB_NAME CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE OR REPLACE USER '$DB_USER'@'localhost' IDENTIFIED BY '$DB_PASSWORD';
CREATE OR REPLACE USER '$DB_USER'@'127.0.0.1' IDENTIFIED BY '$DB_PASSWORD';
GRANT ALL PRIVILEGES ON $DB_NAME.* TO '$DB_USER'@'localhost';
GRANT ALL PRIVILEGES ON $DB_NAME.* TO '$DB_USER'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL
  fi
  command -v mariadb >/dev/null || command -v mysql >/dev/null || apt-get install -y mariadb-client

  umask 077
  cat > "$DB_CONF" <<CNF
[client]
user="$DB_USER"
password="$DB_PASSWORD"
host="$DB_HOST"
port=$DB_PORT
CNF
  umask 022
  DB_URL_UPDATE="mysql://$DB_USER:$(DB_PASSWORD="$DB_PASSWORD" node -p 'encodeURIComponent(process.env.DB_PASSWORD)')@$DB_HOST:$DB_PORT/$DB_NAME"
  unset DB_PASSWORD
fi
DB_CLIENT="$(command -v mariadb || command -v mysql)"

if ! db -N -e "SELECT 1" >/dev/null 2>&1; then
  ERROR="$(db -N -e "SELECT 1" 2>&1 || true)"
  rm -f "$DB_CONF"
  fail "Connexion à la base impossible : $ERROR. Vérifiez le mot de passe, le serveur et que $DB_USER a le droit de se connecter depuis ce VPS, puis relancez."
fi
if ! db -N -D "$DB_NAME" -e "SELECT 1" >/dev/null 2>&1; then
  db -N -e "CREATE DATABASE $DB_NAME CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci" 2>/dev/null \
    || fail "La base $DB_NAME n'existe pas ou $DB_USER n'y a pas accès : corrigez-le dans votre panneau, puis relancez."
fi
# Une base déjà remplie par autre chose n'est jamais touchée.
DB_TABLES="$(db -N -D "$DB_NAME" -e "SHOW TABLES")"
if [ -n "$DB_TABLES" ] && ! printf '%s\n' "$DB_TABLES" | grep -qx '_prisma_migrations'; then
  fail "La base $DB_NAME contient déjà $(printf '%s\n' "$DB_TABLES" | wc -l) table(s) qui ne viennent pas de CIS Connect ; rien n'a été modifié. Utilisez une base vide."
fi
echo "Connexion à la base : OK ($("$DB_CLIENT" --version | cut -d' ' -f1-6))"

if [ -f "$APP_DIR/.env" ]; then
  echo ".env existe déjà : secrets conservés."
  if [ -n "$DB_URL_UPDATE" ]; then
    sed -i "s|^DATABASE_URL=.*|DATABASE_URL=\"$DB_URL_UPDATE\"|" "$APP_DIR/.env"
    echo "Connexion à la base mise à jour dans .env."
  fi
else
  [ -n "$DB_URL_UPDATE" ] || fail "$APP_DIR/.env est absent alors que $DB_CONF existe : supprimez $DB_CONF, puis relancez."
  step "Secrets et configuration (.env)"
  umask 077
  cat > "$APP_DIR/.env" <<ENV
DATABASE_URL="$DB_URL_UPDATE"
APP_URL="https://$DOMAIN"
HOST="127.0.0.1"
PORT="$APP_PORT"
TRUST_PROXY="1"
SESSION_TTL_HOURS="12"
AUDIT_SECRET="$(openssl rand -hex 32)"
UPLOAD_DIR="$DATA_DIR/uploads"
AVATAR_DIR="$DATA_DIR/avatars"
STATUS_DIR="$DATA_DIR/statuses"
STUN_URLS="stun:$DOMAIN:3478"
TURN_URL="turn:$DOMAIN:3478?transport=udp,turn:$DOMAIN:3478?transport=tcp,turns:$DOMAIN:5349?transport=tcp"
TURN_SECRET="$(openssl rand -hex 32)"
VAPID_SUBJECT="https://$DOMAIN"
NEXT_PUBLIC_VAPID_PUBLIC_KEY=""
VAPID_PRIVATE_KEY=""
NEXT_PUBLIC_ALLOW_DEVTOOLS="0"
ENV
  umask 022
  chown "$APP_USER:$APP_USER" "$APP_DIR/.env"
  chmod 600 "$APP_DIR/.env"
fi

# Installation précédente restée sur l'ancien port.
sed -i "s|^PORT=.*|PORT=\"$APP_PORT\"|" "$APP_DIR/.env"

step "Dépendances"
as_app "npm ci"

# Clés des notifications push : à créer avant le build, la clé publique y est intégrée.
if grep -q '^VAPID_PRIVATE_KEY=""' "$APP_DIR/.env"; then
  KEYS="$(as_app "npx --no-install web-push generate-vapid-keys --json")"
  PUBLIC_KEY="$(node -e 'console.log(JSON.parse(process.argv[1]).publicKey)' "$KEYS")"
  PRIVATE_KEY="$(node -e 'console.log(JSON.parse(process.argv[1]).privateKey)' "$KEYS")"
  sed -i "s|^NEXT_PUBLIC_VAPID_PUBLIC_KEY=.*|NEXT_PUBLIC_VAPID_PUBLIC_KEY=\"$PUBLIC_KEY\"|; s|^VAPID_PRIVATE_KEY=.*|VAPID_PRIVATE_KEY=\"$PRIVATE_KEY\"|" "$APP_DIR/.env"
fi

step "Tables, rôles et permissions"
as_app "npm run db:migrate"
as_app "npm run db:permissions"

step "Premier administrateur"
if [ "$(db -N -D "$DB_NAME" -e "SELECT COUNT(*) FROM users")" -eq 0 ]; then
  read -r -p "E-mail de l'administrateur : " ADMIN_EMAIL
  read -r -p "Prénom : " ADMIN_FIRST_NAME
  read -r -p "Nom : " ADMIN_LAST_NAME
  while :; do
    read -r -s -p "Mot de passe (10 caractères minimum, lettres et chiffres) : " ADMIN_PASSWORD; echo
    read -r -s -p "Confirmez le mot de passe : " ADMIN_CONFIRM; echo
    [ "$ADMIN_PASSWORD" = "$ADMIN_CONFIRM" ] && [ -n "$ADMIN_PASSWORD" ] || { echo "Les mots de passe diffèrent, recommencez."; continue; }
    # Par l'environnement : un argument serait visible dans la liste des processus.
    if sudo -u "$APP_USER" -H env ADMIN_EMAIL="$ADMIN_EMAIL" ADMIN_FIRST_NAME="$ADMIN_FIRST_NAME" ADMIN_LAST_NAME="$ADMIN_LAST_NAME" ADMIN_PASSWORD="$ADMIN_PASSWORD" \
      bash -c "cd '$APP_DIR' && npm run --silent db:admin"; then
      break
    fi
    echo "Recommencez avec un mot de passe conforme."
  done
  unset ADMIN_PASSWORD ADMIN_CONFIRM
else
  echo "Des comptes existent déjà : aucun nouvel administrateur."
fi

step "Build de production (plusieurs minutes)"
as_app "npm run build"

step "Service de l'application"
install -m 644 "$APP_DIR/deploy/cis-connect.service" /etc/systemd/system/cis-connect.service
systemctl daemon-reload
systemctl enable cis-connect
systemctl restart cis-connect

step "Certificat HTTPS et Nginx"
# Le site « default » et les autres sites ne sont pas touchés : celui-ci ne répond que pour $DOMAIN.
if [ ! -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
  # Configuration provisoire en HTTP : le temps de prouver à Let's Encrypt que ce serveur répond pour le domaine.
  cat > /etc/nginx/sites-available/cis-connect <<NGINX
server {
  listen 80;
  server_name $DOMAIN;
  location /.well-known/acme-challenge/ { root /var/www/certbot; }
  location / { return 404; }
}
NGINX
  ln -sf /etc/nginx/sites-available/cis-connect /etc/nginx/sites-enabled/cis-connect
  nginx -t
  systemctl reload nginx
  if [ -n "$CERT_EMAIL" ]; then CERT_CONTACT=(--email "$CERT_EMAIL"); else CERT_CONTACT=(--register-unsafely-without-email); fi
  certbot certonly --webroot -w /var/www/certbot -d "$DOMAIN" "${CERT_CONTACT[@]}" --agree-tos --non-interactive
fi
install -m 644 "$APP_DIR/deploy/nginx.conf" /etc/nginx/sites-available/cis-connect
ln -sf /etc/nginx/sites-available/cis-connect /etc/nginx/sites-enabled/cis-connect
nginx -t
systemctl enable nginx
systemctl reload nginx

step "Relais TURN (appels à travers les pare-feu)"
TURN_SECRET="$(grep '^TURN_SECRET=' "$APP_DIR/.env" | cut -d'"' -f2)"
mkdir -p /etc/coturn/certs /etc/letsencrypt/renewal-hooks/deploy
sed "s|__DOMAIN__|$DOMAIN|g; s|__TURN_SECRET__|$TURN_SECRET|g" "$APP_DIR/deploy/turnserver.conf" > /etc/turnserver.conf
chown root:turnserver /etc/turnserver.conf
chmod 640 /etc/turnserver.conf
sed -i 's/^#*TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn 2>/dev/null || true

# Certificat : recopié pour coturn à chaque renouvellement (il ne lit pas /etc/letsencrypt).
cat > /etc/letsencrypt/renewal-hooks/deploy/cis-connect.sh <<HOOK
#!/usr/bin/env bash
set -e
install -o turnserver -g turnserver -m 640 "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" /etc/coturn/certs/fullchain.pem
install -o turnserver -g turnserver -m 640 "/etc/letsencrypt/live/$DOMAIN/privkey.pem" /etc/coturn/certs/privkey.pem
systemctl reload nginx
systemctl restart coturn
HOOK
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/cis-connect.sh
bash /etc/letsencrypt/renewal-hooks/deploy/cis-connect.sh
systemctl enable coturn

step "Sauvegardes quotidiennes (2 h)"
install -m 750 "$APP_DIR/deploy/backup.sh" /usr/local/sbin/cis-connect-backup
if [ ! -f /etc/cis-connect/backup.pass ]; then
  umask 077
  openssl rand -hex 32 > /etc/cis-connect/backup.pass
  umask 022
fi
echo '0 2 * * * root /usr/local/sbin/cis-connect-backup >> /var/log/cis-connect-backup.log 2>&1' > /etc/cron.d/cis-connect-backup

step "Vérification"
sleep 5
OTHER_SITES="$(ls /etc/nginx/sites-enabled | grep -vx cis-connect | tr '\n' ' ' || true)"
[ -z "$OTHER_SITES" ] || echo "Autres sites Nginx conservés : $OTHER_SITES"
systemctl is-active --quiet cis-connect || fail "L'application ne démarre pas : journalctl -u cis-connect -n 50"
# Par le Nginx local : la vérification ne dépend pas de la capacité du VPS à se joindre par son IP publique.
HTTP_CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/connexion" || true)"
[ "$HTTP_CODE" = "200" ] || fail "https://$DOMAIN/connexion répond $HTTP_CODE au lieu de 200 : journalctl -u cis-connect -n 50"

cat <<DONE

✔ CIS Connect est en ligne : https://$DOMAIN

À FAIRE MAINTENANT :
  1. Conservez hors du serveur la phrase de chiffrement des sauvegardes : sudo cat /etc/cis-connect/backup.pass
  2. Connectez-vous, puis réglez l'inscription dans Administration › Sécurité.
DONE
