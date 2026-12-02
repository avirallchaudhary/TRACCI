# TRACCI v1.0.0 — GitHub Release Notes

> **Release Scope:** **TRACCI v1.0.0** is a **Guest-first V1** Android release (`com.tracci.app`). All workspace data is stored locally on your device (`local_guest`); cloud authentication, cloud synchronization, and remote backup are deferred and inactive in this release.

---

## Release Metadata

- **Release Title:** `TRACCI v1.0.0`
- **Git Tag:** `v1.0.0`
- **Target Branch:** `main`
- **Primary APK Asset:** `TRACCI-v1.0.0.apk` (`70,172,324` bytes / `66.92 MB`)
- **APK SHA-256 Checksum:** `3c93faf6e8e62c7e9382c7439ac71e1a6d52c4e8e14cba74bd01e396bae657a6`

---

## Release Description

**TRACCI — FOCUS. EXECUTE. UNLOCK.**

Welcome to **TRACCI v1.0.0** for Android. TRACCI turns complex multi-month projects into clear, visual, dependency-locked Goal Trees where milestones and tasks unlock strictly as prerequisites finish — no manual progress sliders, no cluttered flat checklists.

TRACCI v1.0.0 launches **Guest-first**: open the app and start planning immediately on your device with no login required.

---

## Implemented in TRACCI v1.0.0 (Guest-First)

- **Instant Guest-First Onboarding:** Launches directly in **Guest Mode** with zero sign-up friction, persistent on-device goal storage (`local_guest`), clear local-data retention notices, and a 3-step Quick Guide in **More → Settings**.
- **Visual Goal Tree Canvas:** Smooth horizontal tree layout with curved dependency edges, pan & pinch zoom, long-press branch Focus Mode, Search & status filtering (`available`, `in_progress`, `submitted`, `rejected`, `completed`, `locked`, `approved`), floating Minimap, and full Light/Dark/System themes.
- **Unlimited Simultaneous Main Goals:** Run personal, engineering, fitness, or business goal trees side-by-side without cross-goal interference.
- **Strict Dependency & Unlock Rules:** Add same-goal prerequisites with automatic cycle/deadlock prevention and real-time bottom-up completion percentages computed from required work.
- **Approval & Revision Workflow:** Start, submit, approve, or reject tasks with mandatory feedback explanations and preserved rejection history.
- **Multi-Tab Workspace:** **Today** execution queue, **Goals** dashboard, **More → Schedule, Analytics, Reviews**, **Settings**, and **Help & Feedback**.
- **Minimal Permissions & Local Privacy:** Declares only `android.permission.INTERNET` in app config (plus standard Expo/Android library manifests verified via `aapt2` with legacy storage permissions capped at API 32), zero ad trackers, and documented privacy terms.

## Deferred to Future Releases (Inactive in V1)

- **Cloud Authentication & Synchronization:** Account registration, login, email verification, password recovery, cross-device cloud sync, cloud backup, and in-app cloud feedback submission are **not active** in v1.0.0.
- **Post-V1 Roadmap Features:** AI Coach, Push Notifications, Discipline/Hell Mode, Accountability Partner Invites, and Achievements display Post-V1 roadmap notices and are inactive in v1.0.0.

---

## How to Install the Android APK

1. Download **`TRACCI-v1.0.0.apk`** from the GitHub Release assets on your Android device.
2. Verify the SHA-256 checksum (recommended — see below).
3. Open the downloaded `.apk` from your Notifications shade or Files app.
4. When prompted for *"Install unknown apps"*, tap **Settings**, toggle **Allow from this source**, and go back.
5. Tap **Install**, then launch **TRACCI**.

---

## Minimum Android Requirements & Compatibility

- **Package ID:** `com.tracci.app`
- **Version:** `1.0.0` (`versionCode: 1`)
- **Minimum Android Version:** Android 7.0+ (`minSdkVersion: 24`, `targetSdkVersion: 36`)
- **Supported Native Architectures (ABIs):** `arm64-v8a`, `armeabi-v7a`
- **App-Configured Permission:** `android.permission.INTERNET`
- **Compatibility Note:** Android 10+ 64-bit ARM device recommended for smoothest Skia Goal Tree canvas rendering.

---

## Verifying the APK Checksum (SHA-256)

Compare your downloaded `.apk` checksum against the verified checksum below before installing:

- **Expected SHA-256:** `3c93faf6e8e62c7e9382c7439ac71e1a6d52c4e8e14cba74bd01e396bae657a6`
- **Signing Certificate SHA-256 Fingerprint (`TRACCI Release`):** `2B:31:A0:47:0B:CA:62:71:E2:6D:ED:6E:73:42:22:C4:24:3F:24:1F:44:B5:F0:C0:12:B8:45:93:4F:E3:47:AB`

**Windows PowerShell:**
```powershell
(Get-FileHash .\TRACCI-v1.0.0.apk -Algorithm SHA256).Hash.ToLower()
```

**macOS / Linux:**
```bash
sha256sum TRACCI-v1.0.0.apk
# or on macOS: shasum -a 256 TRACCI-v1.0.0.apk
```

---

## Keystore Signing & Future Upgrade Notes

- `TRACCI-v1.0.0.apk` is a signed release APK (APK Signature Scheme v2, `tracci-release`, RSA 2048-bit).
- Keep the release upload keystore backed up safely outside Git and never rotate it between v1.x releases — rotating the signing certificate prevents Android from upgrading future `.apk` versions in place (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`).
- Always increment `android.versionCode` inside `apps/mobile/app.json` before cutting future APK or `.aab` builds.

---

## Known V1 Limitations

- **Local Storage Only (Guest Mode V1):** TRACCI v1.0.0 runs strictly in Guest Mode (`local_guest`). Clearing app storage or uninstalling TRACCI permanently removes locally stored goals and settings; there is no cloud account or cloud sync in this release.
- **Verification Scope:** Automated TypeScript, unit/integration (`78` workspace tests), ESLint, APK signature/manifest/bundle checks passed on this build. Live physical-device verification of the rebuilt `TRACCI-v1.0.0.apk` binary (`3c93faf6e8e62c7e9382c7439ac71e1a6d52c4e8e14cba74bd01e396bae657a6`) requires installation on an Android device (no ADB device connected at build time); live cloud Supabase verification and exhaustive multi-device matrix testing are not part of V1.

---

## Bug Reporting & Support Instructions

- **Tester Checklist & Issues:** Follow [docs/testing/V1_USER_TESTING_GUIDE.md](../testing/V1_USER_TESTING_GUIDE.md) and submit findings via [docs/testing/V1_TEST_CHECKLIST_AND_FEEDBACK.md](../testing/V1_TEST_CHECKLIST_AND_FEEDBACK.md), GitHub Issues, or [avirallchaudhary.a@gmail.com](mailto:avirallchaudhary.a@gmail.com).
- **Privacy & Terms:** See [docs/legal/PRIVACY_AND_TERMS.md](../legal/PRIVACY_AND_TERMS.md).
- **Security Issues:** Do not post security vulnerabilities publicly — follow [SECURITY.md](../../SECURITY.md).
