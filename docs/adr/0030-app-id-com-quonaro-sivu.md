# 0030. App ID `com.quonaro.sivu`

## Context

The app is named Sivu, but the Capacitor `appId`, Android `namespace` and
`applicationId` carried the legacy `bookshelf.app` name. The author has no
owned domain, so DNS-based IDs like `sivu.app` / `com.sivu.app` would not map
to a controlled namespace.

## Options considered

1. **Keep `bookshelf.app`.** Preserves the installed app identity and update
   path for existing installs, but keeps a legacy name in the package, store
   listing and deep links.
2. **`sivu.app`.** Valid on Android/iOS, but not reverse-DNS of an owned
   domain.
3. **`app.sivu` / `com.sivu.app`.** Canonical reverse-DNS only if the
   `sivu.app` / `sivu.com` domain is owned.
4. **`com.quonaro.sivu`. Chosen.** Reverse-DNS using the author's GitHub
   handle (`quonaro`) as namespace; debug builds add `.dev`.

## Decision

- `capacitor.config.ts` uses `appId: 'com.quonaro.sivu'`.
- Android `namespace`, `applicationId`, Java package (`com.quonaro.sivu`),
  strings (`package_name`, `custom_url_scheme`) and the `lota.yml` debug
  description follow the new ID; debug builds get the `.dev` suffix, installing
  as `com.quonaro.sivu.dev`.
- Storage identifiers (`bookshelf` SQLite/IndexedDB names and the
  `bookshelf:` localStorage prefix) stay unchanged so existing data and
  import/export backups keep working.

## Consequences

- Release builds install as `com.quonaro.sivu` and debug as
  `com.quonaro.sivu.dev`.
- Devices with an old `bookshelf.app` / `bookshelf.app.dev` install get a
  separate app; the old local library is not shared automatically. Users need
  JSON export/import or a reinstall to move data.
- Play Store, signing, deep links and any native config that referenced the old
  application ID must be updated to `com.quonaro.sivu` when releasing.
