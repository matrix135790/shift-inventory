# Backup and restore

The database is the only part of this project that cannot be rebuilt from the repository. The code
is on GitHub and mirrored to GitLab; the rows exist in one place: the Supabase project **matrix**
(`pdhaeuzgwtehuyitvqkz`, Central EU / Frankfurt, free plan, Nano compute).

That project takes **no backups of its own** — its dashboard says `LAST BACKUP: No backups`, because
the free plan has no backup feature at all. So this repository carries the only copy, and
`.github/workflows/backup.yml` makes it once a week.

Read this before you need it. A backup you have never restored is a guess.

> Status, 28 December 2026: the mechanism is built and has been proved end to end against throwaway
> test rows. The database holds no client data yet — the app still keeps everything on the phone.

## What runs, and when

`.github/workflows/backup.yml` has two jobs:

1. **Dump and encrypt.** Dumps the database with `pg_dump`, encrypts the dump with the passphrase in
   `BACKUP_PASSPHRASE`, checks the result holds no readable SQL, and uploads it as a workflow
   artifact.
2. **Restore the backup into a scratch database.** Downloads that same artifact, starts an empty
   Postgres of the same major version in a container, restores the dump into it and compares every
   table against the source. If anything differs, the run fails.

It runs **every Monday at 02:23 UTC** (04:23 in Cairo) and any time someone presses **Run workflow**
on the Actions tab. Run it by hand before anything risky — a schema change, a bulk delete, a
migration.

The second job is the point. A weekly backup that has quietly stopped being restorable is worse than
no backup, because it looks like one.

## Where the backups live

GitHub → **Actions** → **backup** → the run → **Artifacts**. Each run keeps one artifact named
`supabase-backup-<UTC timestamp>`, holding:

- `backup-<UTC timestamp>.sql.gpg` — the encrypted dump;
- `META.txt` — the timestamp, the server's major version, the excluded schemas, the artifact's size
  and its SHA-256. No data, only what you need to check the file and restore it.

**Retention is 90 days**, the longest a free GitHub repository allows. With a weekly run that is
about thirteen copies on hand at any moment; the rest expire on their own.

The repository is public, so Actions minutes and artifact storage are free. Nothing readable ever
leaves the runner: the plain dump is shredded in the same step that encrypts it, and the workflow
fails if it can still find SQL in the artifact.

## The two secrets

Set under **Settings → Secrets and variables → Actions**:

| Secret              | What it is                                                                    |
| ------------------- | ----------------------------------------------------------------------------- |
| `SUPABASE_DB_URL`   | The session pooler connection string, with the database password in it.       |
| `BACKUP_PASSPHRASE` | The passphrase the dump is encrypted with. Also kept in the password manager. |

The connection string is the **session pooler** one
(`...@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`), not the direct one. Supabase's direct
connection is IPv6-only and the IPv4 address is a paid add-on; GitHub's runners have no IPv6, so
the direct string fails there every week without saying why. The dashboard shows both under
**Connect**.

Losing `BACKUP_PASSPHRASE` means every artifact is unreadable. It is in the password manager for
exactly that reason.

## Take a backup by hand

Useful when GitHub is not the thing you trust that day, or when you want a copy on a disk you hold.

```bash
export SUPABASE_DB_URL='postgresql://postgres.pdhaeuzgwtehuyitvqkz:<password>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres'

pg_dump "$SUPABASE_DB_URL" \
  --format=plain --no-owner --no-privileges \
  --exclude-extension=supabase_vault \
  --exclude-schema=vault --exclude-schema=pgbouncer \
  --file=backup-$(date -u +%Y-%m-%dT%H%MZ).sql
```

`pg_dump` must be the same major version as the server or newer. If it refuses with
`aborting because of server version mismatch`, install the matching client:
`scripts/install-pg-client.sh 17` (it reads the version from the server for you in the workflow).

Then encrypt it, and delete the plain file:

```bash
gpg --symmetric --cipher-algo AES256 backup-2026-12-28T0223Z.sql
shred -u backup-2026-12-28T0223Z.sql
```

The workflow adds `--s2k-digest-algo SHA512 --s2k-count 65011712` to make guessing the passphrase
expensive. Adding the same flags by hand is better; `gpg --symmetric` alone still encrypts, with
weaker key stretching.

### What the dump leaves out

- `vault` and the `supabase_vault` extension: Supabase Vault's secrets are encrypted with a key that
  lives only in this project, so a copy restored anywhere else is unreadable ciphertext, and the
  extension does not exist on a plain Postgres — including them makes the dump impossible to
  restore at all. **If secrets are ever stored in Supabase Vault, they are not in this backup.** Keep
  them in the password manager.
- `pgbouncer`: Supabase's own connection plumbing, no data.

Everything else is included: `auth`, `storage`, `realtime`, `graphql`, `public`, and any schema a
future app adds.

## Decrypt

```bash
gpg --decrypt backup-2026-12-28T0223Z.sql.gpg > backup.sql
```

It asks for the passphrase. Check the artifact is the one you think it is first:

```bash
sha256sum backup-2026-12-28T0223Z.sql.gpg    # compare with encrypted_sha256 in META.txt
```

## Restore

**Into a plain Postgres** (the path the weekly drill proves): create an empty database of the same
major version or newer, then

```bash
psql 'postgresql://user:password@host:5432/restored' --set ON_ERROR_STOP=1 --file=backup.sql
```

`ON_ERROR_STOP=1` matters: without it psql carries on after an error and hands you a half-restored
database that looks fine.

**Into a new Supabase project**: restore only the app's own tables, because the platform manages
`auth`, `storage` and `realtime` itself and the full dump collides with them (it tries to recreate
`realtime.list_changes_sync`, which sets a parameter only a superuser may set):

```bash
pg_dump "$SUPABASE_DB_URL" --format=plain --no-owner --no-privileges --schema=public \
  --file=public.sql
psql "$NEW_PROJECT_URL" --set ON_ERROR_STOP=1 --file=public.sql
```

Users and files in `auth` and `storage` do not come across that way; they are re-created by inviting
people again. The full dump still holds them, for the day a plain Postgres is the target.

## Prove a restore

`scripts/restore-drill.sh` is what the second job runs, and it runs the same way by hand. It
decrypts a backup, restores it into an **empty** scratch database, and compares every table between
the source and the restored copy: the row count and a checksum over the rows. One missing table, one
missing row, one changed value and it exits non-zero.

```bash
export SOURCE_DB_URL='postgresql://...'                 # the database the backup came from
export SCRATCH_DB_URL='postgresql://...'                # an empty, throwaway database
export BACKUP_PASSPHRASE='...'
export BACKUP_FILE=backup-2026-12-28T0223Z.sql.gpg
scripts/restore-drill.sh
```

It prints what it compared and ends with either

```text
restore drill: PASS - the restored copy matches the source exactly
```

or a `FAILED` line naming the tables that differ. It refuses to run against a scratch database that
already has tables, so a mistyped URL cannot wipe a real database.

The scratch database is disposable: any empty Postgres of the same major version will do, and the
workflow throws its container away when the job ends.

## When a backup fails

The run turns red on the Actions tab and GitHub emails the repository owner. That email is the only
alarm: there is no phone notification, so a mailbox nobody reads is a silent backup.

What the failure usually means:

- **`server version mismatch`** — Supabase moved to a newer Postgres. The workflow installs the
  matching client on its own; if it fails, the version is newer than the PostgreSQL apt repository
  has.
- **`password authentication failed`** — the database password was rotated. Update
  `SUPABASE_DB_URL` from the dashboard's **Connect** panel.
- **`could not translate host name`** or a timeout — the project is paused. Free projects pause
  after a week without activity; open the dashboard and restore it.
- **The restore job fails while the dump job passed** — the backup is not restorable. Treat it as an
  outage: take a manual dump, and do not delete anything until this passes.

## What this does not cover

Being plain about the edges, because they are what a client will ask:

- **90 days of history, then it is gone.** Weekly copies, no monthly or yearly archive. If a client
  needs "the data as it was last March", this setup cannot answer that. A cheap fix is a second,
  longer-lived copy somewhere else; it is not built.
- **One place.** The artifacts live in GitHub. Losing the account loses the backups. The repository
  is mirrored to GitLab, but artifacts are not.
- **No point-in-time recovery.** The newest backup is up to seven days old. A table dropped on
  Tuesday is recovered from Monday's copy, minus everything since.
- **The free plan's ceiling.** 500 MB of database, and the project pauses after a week of no
  activity — which also means the weekly dump fails until someone unpauses it. A project that
  pauses has no live data to back up anyway, but the alarm will be a red run, not a quiet week.
- **The phone app's own data is a different backup.** The app keeps shifts in the phone's storage;
  that is what its own backup-and-restore file is for. This workflow backs up the database, which
  today holds nothing.
