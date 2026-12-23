#!/usr/bin/env bash
# CIS Connect — mise à jour depuis une nouvelle archive (scripts/package-release.ps1).
#   sudo bash /opt/cis-connect/deploy/update.sh /root/cis-connect-release.tar.gz
# Une sauvegarde est faite d'abord. .env, node_modules et les données ne sont pas touchés.
set -euo pipefail

ARCHIVE="${1:-}"
APP_DIR="/opt/cis-connect"
APP_USER="cisconnect"
DOMAIN="connect.ciscongo.tech"

fail() { printf '\n✖ %s\n' "$1" >&2; exit 1; }
as_app() { sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && $1"; }

[ "$(id -u)" -eq 0 ] || fail "Lancez ce script avec sudo."
[ -f "$ARCHIVE" ] || fail "Archive introuvable : $ARCHIVE"

echo "▶ Sauvegarde"
/usr/local/sbin/cis-connect-backup

echo "▶ Nouveau code"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
tar -xzf "$ARCHIVE" -C "$WORK"
[ -f "$WORK/package.json" ] || fail "Archive invalide : package.json absent."
rsync -a --delete --exclude '/.env' --exclude '/node_modules' --exclude '/.next' --exclude '/storage' --exclude '/.npm' --exclude '/.cache' "$WORK/" "$APP_DIR/"
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
install -m 750 "$APP_DIR/deploy/backup.sh" /usr/local/sbin/cis-connect-backup

echo "▶ Dépendances, base et build"
as_app "npm ci"
as_app "npm run db:migrate"
as_app "npm run db:permissions"
as_app "npm run build"

echo "▶ Redémarrage"
install -m 644 "$APP_DIR/deploy/cis-connect.service" /etc/systemd/system/cis-connect.service
systemctl daemon-reload
systemctl restart cis-connect
sleep 5
systemctl is-active --quiet cis-connect || fail "L'application ne démarre pas : journalctl -u cis-connect -n 50"
# Par le Nginx local : la vérification ne dépend pas de la capacité du VPS à se joindre par son IP publique.
HTTP_CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/connexion" || true)"
[ "$HTTP_CODE" = "200" ] || fail "https://$DOMAIN/connexion répond $HTTP_CODE au lieu de 200 : journalctl -u cis-connect -n 50"
echo "✔ Mise à jour terminée."
