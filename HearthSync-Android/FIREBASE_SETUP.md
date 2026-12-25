# HearthSync v1.2.0 — Firebase Spark & In-App Self-Update Guide

## 1. Firestore Security Rules (Free Spark Plan)
In **Databases & Storage → Firestore Database → Rules**, publish:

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

## 2. How to Check Logs, Chores & Connected Phones in Firebase
1. Open Firebase Console → **Databases & Storage → Firestore Database → Data**.
2. Click **inviteCodes** → find your 6-character code → note the `householdId`.
3. Click **households** → your `householdId`:
   - **members**: every paired phone (Profile Name, Device Model, Android version, App version, `lastActiveAt`).
   - **chores**: live state of every chore (`isCompleted`, `subTasks`, `isDeleted`).
   - **activityLogs**: every check, edit, delete, and laundry stage log.

## 3. How Play Store-Style In-App Updates Work (100% Free)
1. Always sign your APKs with the **same keystore** (via **Build → Generate Signed Bundle / APK**) so Android updates in place without wiping data.
2. Bump `versionCode` (e.g. `3 -> 4`) and `versionName` (e.g. `"1.2.1"`) in `app/build.gradle.kts`.
3. Upload the new `.apk` file to a free **GitHub Release** to get a direct HTTPS URL, e.g.:
   `https://github.com/YOUR_NAME/hearthsync/releases/download/v1.2.1/HearthSync-1.2.1.apk`
4. In Firestore, open collection `appUpdates` → document `latest`, and update:
   - `versionCode`: `4` (number)
   - `versionName`: `"1.2.1"` (string)
   - `downloadUrl`: your direct HTTPS `.apk` link (string)
   - `releaseNotes`: short summary of changes (string)
5. On either phone: **Household → App Updates → Check for Updates → Update Now**. Android downloads the APK in the background and opens the system **Update** prompt (one tap for Android security).
