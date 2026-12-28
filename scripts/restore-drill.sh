#!/usr/bin/env bash
# Restore a backup into a scratch database and prove it matches the source.
#
# A backup nobody has restored is a guess. This script decrypts a backup, restores it into an empty
# scratch database, then compares every table between the source and the restored copy: the row
# count, and a checksum over the rows themselves. One missing table, one missing row, one changed
# value and it exits non-zero, so the workflow that runs it turns red instead of reporting a
# healthy backup.
#
# It refuses to touch a scratch database that already has tables in it. The comparison is only
# meaningful against an empty database, and this way a mistyped URL cannot wipe a real one.
#
# Required environment:
#   SOURCE_DB_URL       the database the backup came from
#   SCRATCH_DB_URL      an empty database to restore into; throw it away afterwards
#   BACKUP_PASSPHRASE   the passphrase the backup was encrypted with
#   BACKUP_FILE         path to the encrypted dump, e.g. backup-2026-12-28T0223Z.sql.gpg
# Optional environment:
#   BACKUP_SHA256       expected sha256 of BACKUP_FILE; checked before anything is decrypted
#   EXCLUDED_SCHEMAS    schemas the dump leaves out, space separated (default: "vault pgbouncer")
#   ALLOW_EMPTY=1       do not fail when the source has no tables at all
#
# Usage: scripts/restore-drill.sh
set -euo pipefail

die() {
  printf 'restore drill: %s\n' "$1" >&2
  exit 1
}

for name in SOURCE_DB_URL SCRATCH_DB_URL BACKUP_PASSPHRASE BACKUP_FILE; do
  [[ -n "${!name:-}" ]] || die "$name is not set"
done

[[ -f "$BACKUP_FILE" ]] || die "no such backup file: $BACKUP_FILE"
command -v psql >/dev/null || die "psql is not installed"
command -v gpg >/dev/null || die "gpg is not installed"
command -v sha256sum >/dev/null || die "sha256sum is not installed"

EXCLUDED_SCHEMAS="${EXCLUDED_SCHEMAS:-vault pgbouncer}"

if [[ -n "${BACKUP_SHA256:-}" ]]; then
  actual_sha=$(sha256sum "$BACKUP_FILE" | cut -d' ' -f1)
  [[ "$actual_sha" == "$BACKUP_SHA256" ]] ||
    die "the file is not the artifact that was recorded: expected sha256 $BACKUP_SHA256, got $actual_sha"
  echo "checksum of the backup file matches the record"
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

dump="$work/backup.sql"
printf '%s' "$BACKUP_PASSPHRASE" >"$work/passphrase"
chmod 600 "$work/passphrase"
gpg --batch --yes --quiet \
  --pinentry-mode loopback \
  --passphrase-file "$work/passphrase" \
  --decrypt \
  --output "$dump" \
  "$BACKUP_FILE" || die "could not decrypt $BACKUP_FILE with the passphrase given"
rm -f "$work/passphrase"
[[ -s "$dump" ]] || die "the decrypted dump is empty"
echo "decrypted to $(wc -c <"$dump") bytes of SQL"

# One table's fingerprint: how many rows, and a checksum of those rows. Each row is hashed on its
# own and the hashes are summed, which needs no memory for a whole table the way string_agg would,
# and does not depend on the order the rows come back in.
#
# The row is hashed as text, and a timestamp renders in the session's time zone, so both sides are
# pinned to the same settings first. Without that, the same row reads differently on two servers
# that disagree about the time zone and the drill would report a difference that is not there.
fingerprint() {
  local url="$1" table="$2"
  PGOPTIONS='-c timezone=UTC -c datestyle=ISO,YMD -c intervalstyle=postgres' \
    psql "$url" --tuples-only --no-align --field-separator=' ' --command \
    "select count(*), coalesce(sum(('x' || substr(md5(t::text), 1, 8))::bit(32)::bigint), 0) from $table t"
}

# The tables to compare: everything the dump is meant to contain, on either side.
list_tables() {
  local url="$1" filter="" schema
  for schema in $EXCLUDED_SCHEMAS; do
    filter="$filter and schemaname <> '$schema'"
  done
  psql "$url" --tuples-only --no-align --command \
    "select schemaname || '.' || quote_ident(tablename)
       from pg_tables
      where schemaname not in ('pg_catalog', 'information_schema')$filter
      order by 1"
}

scratch_existing=$(psql "$SCRATCH_DB_URL" --tuples-only --no-align --command \
  "select count(*) from pg_tables where schemaname not in ('pg_catalog', 'information_schema')")
[[ "$scratch_existing" == "0" ]] ||
  die "the scratch database already holds $scratch_existing tables; restore into an empty database"

echo "restoring into the scratch database"
if ! psql "$SCRATCH_DB_URL" --quiet --set ON_ERROR_STOP=1 --file "$dump" >"$work/restore.log" 2>&1; then
  tail -n 20 "$work/restore.log" >&2
  die "the restore failed; the end of its output is above"
fi
echo "restored"

source_tables=$(list_tables "$SOURCE_DB_URL")
scratch_tables=$(list_tables "$SCRATCH_DB_URL")

if [[ -z "$source_tables" && "${ALLOW_EMPTY:-0}" != "1" ]]; then
  die "the source database has no tables, so this proves nothing; set ALLOW_EMPTY=1 if that is expected"
fi

mismatches=""
table_count=0
row_count=0
source_lines=""
scratch_lines=""

while IFS= read -r table; do
  [[ -n "$table" ]] || continue
  table_count=$((table_count + 1))
  source_line=$(fingerprint "$SOURCE_DB_URL" "$table")
  scratch_line=$(fingerprint "$SCRATCH_DB_URL" "$table")
  rows=${source_line%% *}
  row_count=$((row_count + rows))
  source_lines="$source_lines$table $source_line"$'\n'
  scratch_lines="$scratch_lines$table $scratch_line"$'\n'
  if [[ "$source_line" != "$scratch_line" ]]; then
    mismatches="$mismatches  $table: source [$source_line] restored [$scratch_line]"$'\n'
  fi
done <<<"$source_tables"

# A table the restore invented is as wrong as one it lost.
while IFS= read -r table; do
  [[ -n "$table" ]] || continue
  if ! grep -qxF "$table" <<<"$source_tables"; then
    mismatches="$mismatches  $table: in the restored copy but not in the source"$'\n'
  fi
done <<<"$scratch_tables"

source_checksum=$(printf '%s' "$source_lines" | sha256sum | cut -d' ' -f1)
scratch_checksum=$(printf '%s' "$scratch_lines" | sha256sum | cut -d' ' -f1)

echo
echo "restore drill:"
echo "  tables compared:   $table_count"
echo "  rows compared:     $row_count"
echo "  source checksum:   $source_checksum"
echo "  restored checksum: $scratch_checksum"

if [[ -n "$mismatches" || "$source_checksum" != "$scratch_checksum" ]]; then
  echo
  echo "restore drill: FAILED - the restored copy does not match the source" >&2
  if [[ -n "$mismatches" ]]; then
    printf '%s' "$mismatches" >&2
  fi
  echo "Either this backup is incomplete or the restore is; do not rely on it until this passes." >&2
  exit 1
fi

echo
echo "restore drill: PASS - the restored copy matches the source exactly"
