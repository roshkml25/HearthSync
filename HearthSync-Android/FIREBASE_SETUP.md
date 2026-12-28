# HearthSync v1.4.0 — Firebase Spark & In-App Self-Update Guide

## 1. Firestore Security Rules (Free Spark Plan)
In **Databases & Storage → Firestore Database → Rules**, publish (no changes needed if you already published v1.3.x rules!):

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /inviteCodes/{code} {
      allow read, create: if request.auth != null && code.size() == 6;
      allow update, delete: if false;
    }

    match /households/{householdId}/activityLogs/{logId} {
      allow read, create, update, delete: if request.auth != null;
    }

    match /households/{householdId}/{sub=**}/{docId} {
      allow read, create, update: if request.auth != null;
      allow delete: if false;
    }

    // In-app update metadata (read-only for phones; edit in Firebase Console)
    match /appUpdates/latest {
      allow read: if true;
      allow write: if false;
    }
  }
}
```

## 2. Firestore Collections (v1.4.0)
Inside **households → `<householdId>`**:
- **members**: every paired phone (Profile Name, Device Model, Android version, App version, `lastActiveAt`).
- **chores**: chore templates & schedules (incl. `scheduledDaysCsv`, e.g. `"SUN,TUE,THU,SAT"`).
- **completions**: per-date / per-cycle completion records (`D-YYYY-MM-DD`, `A-YYYY-MM-DD`, shared `W-YYYY-MM-DD` for Sat & Sun, `P-<choreId>` for laundry). Covered automatically by the existing `{sub=**}` rule!
- **activityLogs**: day-wise activity timeline (completed, unchecked, subtask, created, edited, deleted).

## 3. Smooth In-App Updates (v1.4.0, 100% Free)
v1.4.0 replaces Android `DownloadManager` with a direct streaming HTTPS downloader featuring live `%` + MB progress, Cancel button, APK verification, and clear error messages.

1. Always sign APKs with the **same keystore** (**Build → Generate Signed Bundle / APK**) so Android updates in place without losing data.
2. Bump `versionCode` (`6`) and `versionName` (`"1.4.0"`) — already set in `app/build.gradle.kts`.
3. Create a **Public GitHub Release** tagged `v1.4.0` and upload `app-release.apk` to get a direct link like:
   `https://github.com/YOUR_NAME/YOUR_REPO/releases/download/v1.4.0/app-release.apk`
   *(Make sure the GitHub repo is **Public**, otherwise the downloader returns HTTP 404/403.)*
4. In Firestore, open `appUpdates` → `latest`, and update:
   - `versionCode`: `6` (number)
   - `versionName`: `"1.4.0"` (string)
   - `downloadUrl`: your direct HTTPS `.apk` release URL (string)
   - `releaseNotes`: short summary (string)
5. On either phone: **Household → App Updates → Check for Updates → Download & Update**.
