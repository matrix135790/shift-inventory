# Getting the app onto a phone without Google Play

Play needs a $25 developer account. None of the three routes below does, and all three are free.

## 1. GitHub Releases: one permanent link per version

Push a tag, and the release workflow builds the signed APK and attaches it to a release:

```sh
git tag v1.0.0
git push origin v1.0.0
```

The download link is then
`https://github.com/matrix135790/shift-inventory/releases/latest/download/shift-inventory-v1.0.0.apk`,
which always points at the newest release. A manual run works too: Actions → release → Run workflow
with the tag filled in.

The APK is signed with the same upload key every time, so a new version installs over the old one
and the app's data stays. The first install asks once for permission to install from outside the
store.

## 2. Firebase App Distribution: testers install by link and get update notices

App Distribution is part of Firebase's free Spark plan and needs no card. One-time setup, in the
Firebase console:

1. Create a project (analytics off).
2. Add an Android app with the package name `eg.matrix.shiftinventory`.
3. App Distribution → Testers & Groups → create a group named `testers` and add the Google accounts
   that should get the build.
4. Project settings → Service accounts → generate a private key (a JSON file).

Then store three repository secrets:

| Secret                     | Value                                                                |
| -------------------------- | -------------------------------------------------------------------- |
| `FIREBASE_SERVICE_ACCOUNT` | the whole JSON file's contents                                       |
| `FIREBASE_APP_ID`          | the app id from Project settings, like `1:1234567890:android:abcdef` |

A tag or a manual run then sends the APK to the `testers` group, and every tester gets an email and
an in-app prompt for the next build. Without those secrets the job prints that it has nothing to
send and stops.

## 3. CodeQL: deeper security scanning, free on a public repository

`.github/workflows/codeql.yml` runs CodeQL over the page's JavaScript and the Android wrapper, on
every push and pull request and once a week. Results appear under the repository's **Security** tab
→ **Code scanning**; a pull request shows its new findings inline. It needs no account and no
secret.

## What still needs Play

A public listing, automatic updates for everyone, and the closed test Play requires before
production access. All three wait on the $25 developer account and nothing else.
