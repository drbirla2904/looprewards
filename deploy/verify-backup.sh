#!/usr/bin/env bash
# Proves a backup is usable. --quick (nightly): newest db dump lists cleanly, archives read cleanly, checksums match.
# --restore (monthly, by hand): also restores the dump into a throw-away database and counts rows. It never touches the
# live database. Needs a Postgres role allowed to CREATE DATABASE (e.g. PGADMIN_USER in .env, default: POSTGRES_USER).
set -Eeuo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
MODE="${1:---quick}"
BACKUP_DIR="${BACKUP_DIR:-$PWD/backups}"
DUMP="$(ls -1t "$BACKUP_DIR"/db-*.dump 2>/dev/null | head -1 || true)"
[[ -n "$DUMP" ]] || { echo "No database backup found in $BACKUP_DIR" >&2; exit 1; }
STAMP="$(basename "$DUMP" .dump)"; STAMP="${STAMP#db-}"
AGE_H=$(( ( $(date +%s) - $(stat -c %Y "$DUMP") ) / 3600 ))
(( AGE_H < 30 )) || { echo "Newest backup is ${AGE_H}h old (more than 30h). The nightly backup is not running." >&2; exit 1; }
[[ -s "$DUMP" ]] || { echo "Backup file is empty." >&2; exit 1; }
pg_restore --list "$DUMP" >/dev/null
for f in "$BACKUP_DIR/media-$STAMP.tgz" "$BACKUP_DIR/proofs-$STAMP.tgz"; do
  [[ -f "$f" ]] && tar -tzf "$f" >/dev/null
done
if [[ -f "$BACKUP_DIR/SHA256SUMS-$STAMP" ]]; then (cd "$BACKUP_DIR" && sha256sum --quiet -c "SHA256SUMS-$STAMP"); fi
echo "Backup $STAMP verified (quick): readable, ${AGE_H}h old."
[[ "$MODE" == "--restore" ]] || exit 0

SCRATCH="offlet_restore_test_$$"
export PGPASSWORD="${PGADMIN_PASSWORD:-$POSTGRES_PASSWORD}"
PSQL=(psql -h "${POSTGRES_HOST:-127.0.0.1}" -p "${POSTGRES_PORT:-5432}" -U "${PGADMIN_USER:-$POSTGRES_USER}" -v ON_ERROR_STOP=1 -qAt)
cleanup() { "${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS \"$SCRATCH\"" >/dev/null 2>&1 || true; }
trap cleanup EXIT
"${PSQL[@]}" -d postgres -c "CREATE DATABASE \"$SCRATCH\""
pg_restore -h "${POSTGRES_HOST:-127.0.0.1}" -p "${POSTGRES_PORT:-5432}" -U "${PGADMIN_USER:-$POSTGRES_USER}" \
  -d "$SCRATCH" --no-owner --no-privileges "$DUMP"
USERS="$("${PSQL[@]}" -d "$SCRATCH" -c 'SELECT count(*) FROM core_user')"
SHOPS="$("${PSQL[@]}" -d "$SCRATCH" -c 'SELECT count(*) FROM core_shop')"
LIVE_USERS="$(PGPASSWORD="$POSTGRES_PASSWORD" psql -h "${POSTGRES_HOST:-127.0.0.1}" -p "${POSTGRES_PORT:-5432}" -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qAt -c 'SELECT count(*) FROM core_user')"
echo "Restore test OK: $USERS users, $SHOPS shops in the copy (live now: $LIVE_USERS users). Scratch database dropped."
