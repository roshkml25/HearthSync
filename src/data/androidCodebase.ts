import JSZip from 'jszip';
import { GRADLE_AND_CONFIG_FILES, type AndroidSourceFile } from './androidCode/gradleAndManifest';
import { DATA_DOMAIN_AND_WORKER_FILES } from './androidCode/dataDomainAndWorkers';
import { UI_TESTS_AND_GUIDE_FILES } from './androidCode/uiTestsAndGuide';

export type { AndroidSourceFile };

export const ANDROID_CODEBASE: AndroidSourceFile[] = [
  ...GRADLE_AND_CONFIG_FILES,
  ...DATA_DOMAIN_AND_WORKER_FILES,
  ...UI_TESTS_AND_GUIDE_FILES,
];

export const CODE_GROUPS: AndroidSourceFile['group'][] = [
  'Gradle & Config',
  'Room & Data',
  'Domain & Sync',
  'Workers & DI',
  'Compose UI',
  'Unit Tests',
  'Setup Guide',
];

export async function buildAndroidProjectZipBlob(): Promise<Blob> {
  const zip = new JSZip();
  for (const file of ANDROID_CODEBASE) {
    zip.file(`HearthSync-Android/${file.path}`, file.content);
  }
  return zip.generateAsync({ type: 'blob' });
}

export async function downloadAndroidProjectZip(): Promise<void> {
  const blob = await buildAndroidProjectZipBlob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'HearthSync-Android-Kotlin.zip';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
