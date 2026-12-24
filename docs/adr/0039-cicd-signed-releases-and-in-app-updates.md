# 0039. Signed GitHub releases and in-app APK self-update

## Context

Sivu is distributed as a sideloaded Android APK from GitHub. Release builds
must be signed with the same release key every time (otherwise Android refuses
to install an update over the existing app), and the app itself should find,
download and hand new versions to the system installer without a browser or
manual APK copying.

## Options considered

1. **Store-based updates (Play Store / RuStore).** Not chosen now: Sivu has no
   store listing and no backend, and store review would slow down frequent
   releases.
2. **Live web-bundle updates (Capgo / OTA).** Would only replace the web assets
   and cannot ship new Go WASM logic, models or native plugins; adds a heavy
   runtime dependency.
3. **Custom self-update from GitHub Releases** (mirrors SubsTrack): check the
   latest release via the GitHub API, download the release `.apk` into the app
   cache with `@capacitor/filesystem`, then fire the Android installer through
   a small `ApkInstaller` Capacitor plugin with a FileProvider URI, progress
   notifications and the "install unknown apps" settings shortcut. The release
   workflow already rebuilds the signing keystore from GitHub secrets and
   publishes the APK on tag pushes.

## Decision

Option 3.

- `.github/workflows/release.yml` builds and tests on `v*.*.*` tags whose commit
  is on `main`, reconstructs `android/keystore.properties` and
  `android/app/sivu-release.jks` from the four signing secrets, builds
  `assembleRelease`, verifies the APK with `apksigner verify`, and publishes
  the APK to the GitHub release (idempotent re-run via `gh release upload
  --clobber`). `VERSION_NAME` comes from the tag, `VERSION_CODE` from the
  workflow run number, and `VITE_APP_VERSION` is baked into the web bundle.
- `src/update.ts` compares the latest release tag with the app version
  (`git describe` locally, tag in CI), persists the last successful check in
  `localStorage`, and exposes reactive state for Profile. Checking runs on
  startup and from Profile → «Обновления».
- On Android, `downloadUpdate()` downloads the APK into `Cache/updates/`
  through `Filesystem.downloadFile` (with progress events and a notification
  shade progress mirror) and calls `ApkInstaller.install()`. Off Android (or
  in debug `.dev` builds, which cannot overwrite release builds) it opens the
  release page instead.
- `ApkInstallerPlugin.java` asks for `POST_NOTIFICATIONS` once, checks
  `canRequestPackageInstalls()` and opens `ACTION_MANAGE_UNKNOWN_APP_SOURCES`
  when the user must enable “install unknown apps”, then launches
  `ACTION_VIEW` with the FileProvider URI and MIME
  `application/vnd.android.package-archive`.
- The Profile tab in `BottomNav` shows an accent dot while an update is
  available.

## Consequences

- Every release from a pushed tag is automatically signed with the same key
  and uploaded to GitHub Releases; no manual Gradle or upload step is needed.
- A release APK installed from GitHub can update itself in-app; data in SQLite
  is preserved by Android because the signing key and applicationId stay the
  same.
- Requires `REQUEST_INSTALL_PACKAGES` + `POST_NOTIFICATIONS` permissions and
  the user's “install unknown apps” toggle for the first in-app update. This
  is sideload-only behaviour and must be replaced with store links before a
  Play/App Store release.
- New native dependencies/plugins only reach users through a new APK release,
  not through web assets.
