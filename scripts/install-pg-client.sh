#!/usr/bin/env bash
# Make sure the pg_dump on this machine can read the server.
#
# pg_dump refuses to dump a server newer than itself ("aborting because of server version
# mismatch"). The other way round is fine: a newer pg_dump reads an older server, and its output
# restores into the server it came from. So the only thing that matters is that the client's major
# version is at least the server's, and on most machines it already is - this only installs one when
# it is not.
#
# Ubuntu's own repositories carry a single version, so the install comes from the PostgreSQL
# project's repository.
#
# Usage: scripts/install-pg-client.sh <server-major>   e.g. scripts/install-pg-client.sh 17
set -euo pipefail

server_major="${1:?usage: install-pg-client.sh <server-major>}"

case "$server_major" in
  '' | *[!0-9]*)
    echo "install-pg-client: '$server_major' is not a major version number" >&2
    exit 1
    ;;
esac

# "pg_dump (PostgreSQL) 18.7 (Ubuntu 18.7-1.pgdg26.04+5)" -> 18
client_major() {
  pg_dump --version 2>/dev/null | sed -n 's/.* \([0-9][0-9]*\)\..*/\1/p' | head -n 1
}

have=$(client_major || true)
if [ -n "$have" ] && [ "$have" -ge "$server_major" ]; then
  echo "install-pg-client: pg_dump $have is new enough for a $server_major server"
  exit 0
fi

echo "install-pg-client: pg_dump ${have:-missing} cannot read a $server_major server, installing $server_major"

# The key is the one the PostgreSQL project publishes for its own apt repository.
sudo install -d /usr/share/postgresql-common/pgdg
sudo curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
  https://www.postgresql.org/media/keys/ACCC4CF8.asc
# shellcheck disable=SC1091
. /etc/os-release
echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] \
https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" |
  sudo tee /etc/apt/sources.list.d/pgdg.list >/dev/null
sudo apt-get update -qq
sudo apt-get install -y -qq --no-install-recommends "postgresql-client-$server_major"

after=$(client_major || true)
if [ -z "$after" ] || [ "$after" -lt "$server_major" ]; then
  echo "install-pg-client: still on pg_dump ${after:-none}, which cannot read a $server_major server" >&2
  pg_dump --version >&2
  exit 1
fi

echo "install-pg-client: pg_dump $after installed"
