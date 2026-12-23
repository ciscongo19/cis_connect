#!/usr/bin/env bash
# CIS Connect — sauvegarde chiffrée : base, fichiers privés et .env (AUDIT_SECRET vérifie le journal d'audit).
# Lancée chaque nuit par /etc/cron.d/cis-connect-backup ; conserve les 14 dernières.
# Ce serveur peut disparaître avec ses sauvegardes : copiez-les aussi ailleurs.
#
# Restauration :
#   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:/etc/cis-connect/backup.pass -in FICHIER.enc | tar -xz -C /tmp/restauration
#   mariadb --defaults-extra-file=/etc/cis-connect/db.cnf cis_connect < /tmp/restauration/cis_connect.sql
set -euo pipefail

BACKUP_DIR="/var/backups/cis-connect"
PASS_FILE="/etc/cis-connect/backup.pass"
KEEP=14

STAMP="$(date +%Y%m%d-%H%M%S)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
umask 077

# --no-tablespaces : ce privilège n'est pas accordé à un simple utilisateur de la base.
DUMP="$(command -v mysqldump || command -v mariadb-dump)"
"$DUMP" --defaults-extra-file=/etc/cis-connect/db.cnf --single-transaction --no-tablespaces --default-character-set=utf8mb4 cis_connect > "$WORK/cis_connect.sql"
cp /opt/cis-connect/.env "$WORK/env"
tar -czf - -C "$WORK" cis_connect.sql env -C /var/lib cis-connect \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:$PASS_FILE" -out "$BACKUP_DIR/cis-connect-$STAMP.tar.gz.enc"

ls -1t "$BACKUP_DIR"/cis-connect-*.tar.gz.enc | tail -n "+$((KEEP + 1))" | xargs -r rm -f
echo "$(date '+%F %T') sauvegarde OK : cis-connect-$STAMP.tar.gz.enc ($(du -h "$BACKUP_DIR/cis-connect-$STAMP.tar.gz.enc" | cut -f1))"
