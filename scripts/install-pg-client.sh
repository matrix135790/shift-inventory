#!/usr/bin/env bash
# Install the Postgres client that matches a server's major version.
#
# pg_dump refuses to dump a server newer than itself ("aborting because of server version
# mismatch"), and psql older than a dump cannot run the \restrict line pg_dump writes into it. The
# client on a GitHub runner is always a little behind Supabase's server, and Ubuntu's own
# repositories carry a single version, so this adds the PostgreSQL project's repository and installs
# the client named on the command line.
#
# Usage: scripts/install-pg-client.sh <server-major>   e.g. scripts/install-pg-client.sh 17
set -euo pipefail

major="${1:?usage: install-pg-client.sh <server-major>}"

case "$major" in
  '' | *[!0-9]*)
    echo "install-pg-client: '$major' is not a major version number" >&2
    exit 1
    ;;
esac

if command -v pg_dump >/dev/null && pg_dump --version | grep -q " $major\."; then
  echo "install-pg-client: pg_dump $major is already installed"
  exit 0
fi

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
sudo apt-get install -y -qq --no-install-recommends "postgresql-client-$major"

if ! pg_dump --version | grep -q " $major\."; then
  echo "install-pg-client: postgresql-client-$major installed but pg_dump still reports:" >&2
  pg_dump --version >&2
  exit 1
fi

pg_dump --version
