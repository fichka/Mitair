# ADR-001: Android-first stack

## Status
Accepted

## Context
The planning document suggested a lightweight React web frontend, but the product requirement was tightened to an Android APK with responsive phone UX and map-heavy interactions.

## Decision
Use an Android-first Expo React Native client with a FastAPI backend.

## Consequences
- The client stays close to the original React skillset.
- Geolocation, camera/gallery upload and Google Maps integration remain feasible.
- Real APK output requires Android SDK on the build machine; the repository is prepared for that, but this workstation does not currently expose `ANDROID_HOME` or `adb`.
