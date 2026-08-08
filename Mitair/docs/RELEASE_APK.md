# Release APK / AAB build guide

This document explains how to produce a **signed release build** of Mitair
Lite for Android.

> **Scope:** Android only. iOS is out of scope for the current Mitair
> hackathon target.

## 1. Prerequisites

- Android SDK with platform-tools, build-tools, and the SDK Platform matching
  `compileSdkVersion` (defined in `Mitair/mobile/android/build.gradle`).
- JDK 17 (Expo SDK 55 / RN 0.83 toolchain).
- Node.js 20+ and npm 10+.
- A populated `mobile/.env.local` with the production values for:

  ```env
  EXPO_PUBLIC_API_BASE_URL=https://api.your-mitair-domain.example/api/v1
  EXPO_PUBLIC_MITAIR_API_KEY=<paired-with-backend-MITAIR_PUBLIC_API_KEY>
  EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=<your-google-maps-android-key>
  ```

## 2. Generate the upload keystore (one time only)

Generate a keystore **outside the repository** and back it up securely. The
keystore is the **only** way to publish updates to the same app identity.

```powershell
keytool -genkeypair -v `
  -storetype PKCS12 `
  -keystore C:\secrets\mitair-upload.keystore `
  -alias mitair-upload `
  -keyalg RSA -keysize 2048 -validity 10000
```

Store the keystore, store password, key alias, and key password in your
secret manager. They are **never** committed to the repository.

## 3. Wire the keystore into Gradle

Create `Mitair/mobile/android/gradle.properties.local` (NOT committed) with:

```properties
MITAIR_UPLOAD_STORE_FILE=C:/secrets/mitair-upload.keystore
MITAIR_UPLOAD_KEY_ALIAS=mitair-upload
MITAIR_UPLOAD_STORE_PASSWORD=<store-password>
MITAIR_UPLOAD_KEY_PASSWORD=<key-password>
```

Then in `Mitair/mobile/android/app/build.gradle` add a `signingConfigs`
block referencing those properties for the `release` build type. Expo's
`expo prebuild` regenerates this file; persist the change either by editing
the prebuild output post-generation or by adding a config plugin under
`expo-build-properties`. The repo intentionally does not commit a keystore
or signing block — wire it up locally per release engineer.

## 4. Build commands

The mobile package.json exposes the following helpers:

| Script | What it does |
| --- | --- |
| `npm run android:prebuild` | Regenerates `android/` from `app.config.ts`. Run this after editing config or env. |
| `npm run android:debug` | Builds and installs a **debug** APK on the connected emulator/device. |
| `npm run android:release` | Builds a **signed release** APK and installs it (requires signingConfig). |
| `npm run android:assemble-release` | Just produces `android/app/build/outputs/apk/release/app-release.apk`. |
| `npm run android:bundle-release` | Produces an `.aab` at `android/app/build/outputs/bundle/release/app-release.aab` for Play Store upload. |
| `npm run android:clean` | `gradlew clean` — useful when builds get into a weird state. |
| `npm run check:api-url` | Validates that `mobile/.env.local` contains an HTTP API URL with the `/api/v1` prefix before building. |

Typical release flow:

```powershell
cd Mitair/mobile
npm ci
npm run check:api-url
npm run android:prebuild
npm run android:bundle-release
```

The signed `.aab` lands in
`Mitair/mobile/android/app/build/outputs/bundle/release/app-release.aab`.

## 5. Verify before shipping

1. Install the APK on a fresh emulator:
   `adb install android\app\build\outputs\apk\release\app-release.apk`
2. Confirm the launch icon shows the Mitair adaptive icon.
3. Confirm the top bar shows the **Mitair** brand, not the old
   "Tidal cartography / DFII 12" eyebrow.
4. Toggle airplane mode and submit a scan — it should queue (pending pill
   shows `1`), then auto-flush once airplane mode is off.
5. With `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` empty, the Atlas tab should show
   the placeholder rather than crashing.

## 6. Play Store metadata

If publishing to Google Play, fill the following minimal data set:

- App name: **Mitair**
- Short description: *Volunteer microplastic pre-screening atlas.*
- Long description: see `docs/PRODUCT_DESCRIPTION.md` (optional future doc).
- Privacy policy URL: required by Play; host the privacy notice on the API
  domain (`/privacy`).
- Content rating: complete the IARC questionnaire — the app collects user-
  submitted images and approximate location but does not target children.
- Data safety: declare collected fields (photos, GPS coordinates, optional
  collector name) and indicate transmission to your backend; declare data is
  not sold and is used only for environmental monitoring.

## 7. Troubleshooting

- **`SDK location not found`**: set `ANDROID_HOME` to the Android SDK path
  and re-open the shell.
- **`Execution failed for task ':app:validateSigningRelease'`**: signingConfig
  is missing — see step 3.
- **APK installs but app crashes on Atlas**: missing
  `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`. Either set it in `.env.local` and
  rebuild, or rely on the in-app placeholder (no crash, no map).
- **`Address already in use 8081`**: another Metro / Expo dev server is
  running. Stop it before `npm run android`.
