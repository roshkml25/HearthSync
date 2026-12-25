const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

export const HEARTHSYNC_FOLDER_NAME = 'HearthSync Backups';
export const DEFAULT_BACKUP_FILENAME = 'hearthsync-backup.json';

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  parents?: string[];
}

export class DriveAuthError extends Error {
  constructor(message = 'Your Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

async function driveFetch(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(url, { ...init, headers });

  if (response.status === 401) {
    throw new DriveAuthError();
  }
  if (!response.ok) {
    let detail = `Google Drive request failed (${response.status}).`;
    try {
      const payload = (await response.json()) as { error?: { message?: string } };
      if (payload?.error?.message) {
        detail = payload.error.message;
      }
    } catch {
      // keep fallback message
    }
    throw new Error(detail);
  }
  return response;
}

export async function listDriveFiles(
  token: string,
  options: { search?: string; pageSize?: number } = {}
): Promise<DriveFileItem[]> {
  const clauses = ['trashed = false'];
  const trimmed = options.search?.trim();
  if (trimmed) {
    const escaped = trimmed.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    clauses.push(`name contains '${escaped}'`);
  }

  const params = new URLSearchParams({
    q: clauses.join(' and '),
    pageSize: String(options.pageSize ?? 30),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,modifiedTime,size,webViewLink,parents)',
  });

  const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, token);
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files ?? [];
}

export async function findOrCreateFolder(token: string, folderName: string): Promise<string> {
  const escaped = folderName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const params = new URLSearchParams({
    q: `name = '${escaped}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    pageSize: '1',
    fields: 'files(id,name)',
  });

  const existingRes = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, token);
  const existingData = (await existingRes.json()) as { files?: DriveFileItem[] };
  if (existingData.files && existingData.files.length > 0) {
    return existingData.files[0].id;
  }

  const createRes = await driveFetch(`${DRIVE_API_BASE}/files`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function findFileByName(
  token: string,
  fileName: string,
  folderId?: string
): Promise<DriveFileItem | null> {
  const escaped = fileName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const clauses = [`name = '${escaped}'`, 'trashed = false'];
  if (folderId) {
    clauses.push(`'${folderId}' in parents`);
  }
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    pageSize: '1',
    fields: 'files(id,name,mimeType,modifiedTime,size,webViewLink,parents)',
  });
  const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, token);
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files?.[0] ?? null;
}

export async function uploadMultipartToDrive(
  token: string,
  params: {
    fileName: string;
    mimeType: string;
    content: Blob;
    existingFileId?: string;
    parentFolderId?: string;
  }
): Promise<DriveFileItem> {
  const metadata: Record<string, unknown> = {
    name: params.fileName,
    mimeType: params.mimeType,
  };
  if (!params.existingFileId && params.parentFolderId) {
    metadata.parents = [params.parentFolderId];
  }

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' })
  );
  form.append('file', params.content);

  const method = params.existingFileId ? 'PATCH' : 'POST';
  const url = params.existingFileId
    ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(params.existingFileId)}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink`
    : `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink`;

  const res = await driveFetch(url, token, { method, body: form });
  return (await res.json()) as DriveFileItem;
}

export async function downloadDriveFileText(token: string, fileId: string): Promise<string> {
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    token
  );
  return res.text();
}

export async function downloadDriveFileBlob(token: string, fileId: string): Promise<Blob> {
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    token
  );
  return res.blob();
}

export async function deleteDriveFile(token: string, fileId: string): Promise<void> {
  await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, token, {
    method: 'DELETE',
  });
}

export function formatDriveSize(bytes?: string): string {
  if (!bytes) return '—';
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function friendlyMimeLabel(mimeType: string): string {
  if (mimeType === 'application/vnd.google-apps.folder') return 'Folder';
  if (mimeType === 'application/vnd.google-apps.document') return 'Google Doc';
  if (mimeType === 'application/vnd.google-apps.spreadsheet') return 'Google Sheet';
  if (mimeType === 'application/vnd.google-apps.presentation') return 'Google Slides';
  if (mimeType === 'application/json') return 'JSON Backup';
  if (mimeType === 'application/zip') return 'ZIP Archive';
  if (mimeType.startsWith('image/')) return 'Image';
  if (mimeType === 'application/pdf') return 'PDF';
  return 'File';
}
