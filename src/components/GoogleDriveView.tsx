import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Download,
  ExternalLink,
  FolderArchive,
  FolderOpen,
  HardDrive,
  LogOut,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { HouseholdAppState } from '../lib/choreTypes';
import { safeParseHouseholdState } from '../lib/choreEngine';
import { buildAndroidProjectZipBlob } from '../data/androidCodebase';
import {
  DEFAULT_BACKUP_FILENAME,
  DriveAuthError,
  HEARTHSYNC_FOLDER_NAME,
  deleteDriveFile,
  downloadDriveFileBlob,
  downloadDriveFileText,
  findFileByName,
  findOrCreateFolder,
  formatDriveSize,
  friendlyMimeLabel,
  listDriveFiles,
  uploadMultipartToDrive,
  type DriveFileItem,
} from '../lib/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleDriveViewProps {
  isCheckingAuth: boolean;
  needsAuth: boolean;
  isSigningIn: boolean;
  authNotice: string | null;
  user: User | null;
  token: string | null;
  householdState: HouseholdAppState;
  onSignIn: () => void;
  onSignOut: () => void;
  onAuthExpired: () => void;
  onRestoreState: (restored: HouseholdAppState) => void;
  onNotify: (message: string) => void;
}

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void>;
}

export function GoogleDriveView({
  isCheckingAuth,
  needsAuth,
  isSigningIn,
  authNotice,
  user,
  token,
  householdState,
  onSignIn,
  onSignOut,
  onAuthExpired,
  onRestoreState,
  onNotify,
}: GoogleDriveViewProps) {
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  const fetchFiles = useCallback(
    async (queryText = '') => {
      if (!token) {
        onAuthExpired();
        return;
      }
      setLoading(true);
      setErrorMsg(null);
      try {
        const result = await listDriveFiles(token, { search: queryText, pageSize: 30 });
        setFiles(result);
      } catch (err) {
        if (err instanceof DriveAuthError) {
          onAuthExpired();
          return;
        }
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load Google Drive files.');
      } finally {
        setLoading(false);
      }
    },
    [token, onAuthExpired]
  );

  useEffect(() => {
    if (!needsAuth && token) {
      void fetchFiles('');
    }
  }, [needsAuth, token, fetchFiles]);

  const executeBackup = async (existingId?: string, folderId?: string) => {
    if (!token) {
      onAuthExpired();
      return;
    }
    setBusyAction('backup');
    setErrorMsg(null);
    try {
      const targetFolderId = folderId ?? (await findOrCreateFolder(token, HEARTHSYNC_FOLDER_NAME));
      const payload = JSON.stringify(householdState, null, 2);
      const blob = new Blob([payload], { type: 'application/json' });
      await uploadMultipartToDrive(token, {
        fileName: DEFAULT_BACKUP_FILENAME,
        mimeType: 'application/json',
        content: blob,
        existingFileId: existingId,
        parentFolderId: targetFolderId,
      });
      onNotify(
        existingId
          ? `Updated ${DEFAULT_BACKUP_FILENAME} in Google Drive.`
          : `Saved ${DEFAULT_BACKUP_FILENAME} to "${HEARTHSYNC_FOLDER_NAME}".`
      );
      await fetchFiles(searchQuery);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        onAuthExpired();
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Backup upload failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRequestBackup = async () => {
    if (!token) {
      onAuthExpired();
      return;
    }
    setBusyAction('checking-backup');
    setErrorMsg(null);
    try {
      const folderId = await findOrCreateFolder(token, HEARTHSYNC_FOLDER_NAME);
      const existing = await findFileByName(token, DEFAULT_BACKUP_FILENAME, folderId);
      setBusyAction(null);

      if (existing) {
        setConfirmDialog({
          title: 'Overwrite existing backup?',
          description: `A file named "${DEFAULT_BACKUP_FILENAME}" already exists in "${HEARTHSYNC_FOLDER_NAME}". Confirming will replace its contents with your current household chores, history, and invite code.`,
          confirmLabel: 'Overwrite Backup',
          onConfirm: async () => {
            setConfirmDialog(null);
            await executeBackup(existing.id, folderId);
          },
        });
      } else {
        await executeBackup(undefined, folderId);
      }
    } catch (err) {
      setBusyAction(null);
      if (err instanceof DriveAuthError) {
        onAuthExpired();
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Could not check Google Drive folder.');
    }
  };

  const executeZipUpload = async (existingId?: string, folderId?: string) => {
    if (!token) {
      onAuthExpired();
      return;
    }
    const zipName = 'HearthSync-Android-Kotlin.zip';
    setBusyAction('zip');
    setErrorMsg(null);
    try {
      const targetFolderId = folderId ?? (await findOrCreateFolder(token, HEARTHSYNC_FOLDER_NAME));
      const zipBlob = await buildAndroidProjectZipBlob();
      await uploadMultipartToDrive(token, {
        fileName: zipName,
        mimeType: 'application/zip',
        content: zipBlob,
        existingFileId: existingId,
        parentFolderId: targetFolderId,
      });
      onNotify(
        existingId
          ? `Updated ${zipName} in Google Drive.`
          : `Uploaded ${zipName} to "${HEARTHSYNC_FOLDER_NAME}".`
      );
      await fetchFiles(searchQuery);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        onAuthExpired();
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Android ZIP upload failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRequestZipUpload = async () => {
    if (!token) {
      onAuthExpired();
      return;
    }
    const zipName = 'HearthSync-Android-Kotlin.zip';
    setBusyAction('checking-zip');
    setErrorMsg(null);
    try {
      const folderId = await findOrCreateFolder(token, HEARTHSYNC_FOLDER_NAME);
      const existing = await findFileByName(token, zipName, folderId);
      setBusyAction(null);

      if (existing) {
        setConfirmDialog({
          title: 'Replace Android project ZIP?',
          description: `"${zipName}" already exists in "${HEARTHSYNC_FOLDER_NAME}". Confirming will overwrite it with the latest Android Kotlin project archive.`,
          confirmLabel: 'Replace ZIP',
          onConfirm: async () => {
            setConfirmDialog(null);
            await executeZipUpload(existing.id, folderId);
          },
        });
      } else {
        await executeZipUpload(undefined, folderId);
      }
    } catch (err) {
      setBusyAction(null);
      if (err instanceof DriveAuthError) {
        onAuthExpired();
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Could not check Google Drive folder.');
    }
  };

  const handleRequestRestore = (file: DriveFileItem) => {
    setConfirmDialog({
      title: 'Restore household backup?',
      description: `Restoring "${file.name}" will replace the current chores, sync history, and household code on this browser with the contents saved in that Drive backup.`,
      confirmLabel: 'Restore Backup',
      onConfirm: async () => {
        setConfirmDialog(null);
        if (!token) {
          onAuthExpired();
          return;
        }
        setBusyAction(`restore-${file.id}`);
        setErrorMsg(null);
        try {
          const text = await downloadDriveFileText(token, file.id);
          const parsed = safeParseHouseholdState(text);
          if (!parsed) {
            setErrorMsg(`"${file.name}" is not a valid HearthSync JSON backup.`);
            return;
          }
          onRestoreState(parsed);
          onNotify(`Restored household data from "${file.name}".`);
        } catch (err) {
          if (err instanceof DriveAuthError) {
            onAuthExpired();
            return;
          }
          setErrorMsg(err instanceof Error ? err.message : 'Could not restore backup file.');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const handleDownloadFile = async (file: DriveFileItem) => {
    if (!token) {
      onAuthExpired();
      return;
    }
    setBusyAction(`dl-${file.id}`);
    setErrorMsg(null);
    try {
      const blob = await downloadDriveFileBlob(token, file.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify(`Downloaded "${file.name}".`);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        onAuthExpired();
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRequestDelete = (file: DriveFileItem) => {
    setConfirmDialog({
      title: 'Delete file from Google Drive?',
      description: `Are you sure you want to permanently delete "${file.name}" from your Google Drive? This action cannot be undone.`,
      confirmLabel: 'Delete File',
      destructive: true,
      onConfirm: async () => {
        setConfirmDialog(null);
        if (!token) {
          onAuthExpired();
          return;
        }
        setBusyAction(`del-${file.id}`);
        setErrorMsg(null);
        try {
          await deleteDriveFile(token, file.id);
          setFiles((prev) => prev.filter((item) => item.id !== file.id));
          onNotify(`Deleted "${file.name}" from Google Drive.`);
        } catch (err) {
          if (err instanceof DriveAuthError) {
            onAuthExpired();
            return;
          }
          setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  // Loading auth state check
  if (isCheckingAuth) {
    return (
      <div className="animate-settle rounded-3xl border border-[#E5E8E4] bg-white p-10 text-center dark:border-[#262E2A] dark:bg-[#171C1A]">
        <RefreshCw className="mx-auto h-6 w-6 animate-spin text-[#1F6F5B] dark:text-[#4DB69A]" />
        <p className="mt-3 text-sm font-medium text-[#525E58] dark:text-[#A4B0AA]">
          Checking Google Drive connection...
        </p>
      </div>
    );
  }

  // Strictly signed-out connect screen (no fake/seeded Drive data)
  if (needsAuth || !token) {
    return (
      <section className="animate-settle mx-auto max-w-xl rounded-3xl border border-[#E5E8E4] bg-white p-8 text-center dark:border-[#262E2A] dark:bg-[#171C1A]">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF6F3] text-[#1F6F5B] dark:bg-[#1A2F29] dark:text-[#6AD0B4]">
          <HardDrive className="h-7 w-7" aria-hidden="true" />
        </span>
        <h1 className="mt-5 text-xl font-bold tracking-tight text-[#141A18] dark:text-[#ECF0EE]">
          Connect Google Drive
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#525E58] dark:text-[#A4B0AA]">
          Sign in with Google to back up and restore your household chores, upload the Android
          Kotlin project ZIP to your Drive, and browse or manage files in your Google Drive account
          with your permission.
        </p>

        <div className="mt-6 flex justify-center">
          <GoogleSignInButton onClick={onSignIn} disabled={isSigningIn} />
        </div>

        {authNotice && (
          <p
            role="alert"
            className="mt-4 rounded-xl bg-[#FEF6EC] px-4 py-2.5 text-xs font-medium text-[#B45309] dark:bg-[#291C0D] dark:text-[#F59E0B]"
          >
            {authNotice}
          </p>
        )}

        <p className="mt-5 text-xs text-[#66726D] dark:text-[#8E9B95]">
          Access stays in memory for this session only and is cleared automatically when you sign
          out.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6 animate-settle">
      {/* Connected Account & Household Drive Actions */}
      <section className="rounded-3xl border border-[#E5E8E4] bg-white p-6 dark:border-[#262E2A] dark:bg-[#171C1A]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5 min-w-0">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#EEF6F3] text-[#1F6F5B] dark:bg-[#1A2F29] dark:text-[#6AD0B4]">
              <HardDrive className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="text-xl font-bold tracking-tight text-[#141A18] dark:text-[#ECF0EE]">
                Google Drive Backups
              </h1>
              <p className="mt-0.5 truncate text-xs text-[#5A6560] dark:text-[#98A49E]">
                Connected as{' '}
                <span className="font-medium text-[#141A18] dark:text-[#ECF0EE]">
                  {user?.email || user?.displayName || 'Google Account'}
                </span>{' '}
                · Folder: {HEARTHSYNC_FOLDER_NAME}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleRequestBackup}
              disabled={busyAction !== null}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#1F6F5B] px-4 text-xs font-semibold text-white hover:bg-[#175949] disabled:opacity-60 dark:bg-[#4DB69A] dark:text-[#0F1211] dark:hover:bg-[#64C4AA] transition-colors whitespace-nowrap"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              {busyAction === 'backup' || busyAction === 'checking-backup'
                ? 'Saving backup...'
                : 'Back Up Household'}
            </button>
            <button
              type="button"
              onClick={handleRequestZipUpload}
              disabled={busyAction !== null}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#DCE2DE] bg-[#F7F8F6] px-4 text-xs font-semibold text-[#141A18] hover:bg-[#EBF0EC] disabled:opacity-60 dark:border-[#2E3834] dark:bg-[#121614] dark:text-[#ECF0EE] dark:hover:bg-[#1E2522] transition-colors whitespace-nowrap"
            >
              <FolderArchive className="h-4 w-4" aria-hidden="true" />
              {busyAction === 'zip' || busyAction === 'checking-zip'
                ? 'Uploading ZIP...'
                : 'Save Android ZIP'}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-[#5A6560] hover:bg-[#EDF1EE] hover:text-[#141A18] dark:text-[#98A49E] dark:hover:bg-[#232B27] dark:hover:text-[#ECF0EE] transition-colors whitespace-nowrap"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      </section>

      {/* Error Notice */}
      {errorMsg && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => fetchFiles(searchQuery)}
            className="rounded-lg bg-white px-3 py-1.5 font-semibold text-red-800 shadow-xs hover:bg-red-100 dark:bg-red-950 dark:text-red-200"
          >
            Retry
          </button>
        </div>
      )}

      {/* Live Drive File Browser */}
      <section className="rounded-3xl border border-[#E5E8E4] bg-white p-6 dark:border-[#262E2A] dark:bg-[#171C1A]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-[#141A18] dark:text-[#ECF0EE]">
              Your Google Drive Files
            </h2>
            <p className="mt-0.5 text-xs text-[#5A6560] dark:text-[#98A49E]">
              Live files from Google Drive. Deletions and overwrites always ask for confirmation.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void fetchFiles(searchQuery);
            }}
            className="flex items-center gap-2"
          >
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66726D] dark:text-[#8E9B95]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Drive..."
                aria-label="Search Google Drive files"
                className="h-9 w-48 rounded-xl border border-[#DCE2DE] bg-[#FAFBF9] pl-9 pr-3 text-xs text-[#141A18] placeholder:text-[#7A8781] focus:border-[#1F6F5B] focus:bg-white focus:outline-none sm:w-60 dark:border-[#2E3834] dark:bg-[#121614] dark:text-[#ECF0EE] dark:focus:border-[#4DB69A]"
              />
            </div>
            <button
              type="button"
              onClick={() => fetchFiles(searchQuery)}
              disabled={loading}
              aria-label="Refresh Drive files"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#DCE2DE] bg-white text-[#525E58] hover:text-[#141A18] dark:border-[#2E3834] dark:bg-[#121614] dark:text-[#98A49E] dark:hover:text-[#ECF0EE] transition-colors"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </form>
        </div>

        {/* Loading Skeleton */}
        {loading ? (
          <div className="mt-5 space-y-2.5" aria-label="Loading Google Drive files">
            {[0, 1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-12 w-full animate-pulse rounded-xl bg-[#EEF2EF] dark:bg-[#202724]"
              />
            ))}
          </div>
        ) : files.length === 0 ? (
          <div className="mt-5 rounded-2xl bg-[#F7F8F6] px-5 py-10 text-center dark:bg-[#121614]">
            <FolderOpen className="mx-auto h-7 w-7 text-[#66726D] dark:text-[#8E9B95]" />
            <p className="mt-2.5 text-sm font-medium text-[#35403C] dark:text-[#C7D1CC]">
              {searchQuery.trim()
                ? 'No Google Drive files match that search.'
                : 'No files found in Google Drive.'}
            </p>
            <p className="mt-1 text-xs text-[#5A6560] dark:text-[#98A49E]">
              {searchQuery.trim()
                ? 'Try a different keyword or clear your search.'
                : 'Use "Back Up Household" or "Save Android ZIP" above to store your first file.'}
            </p>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E8E4] text-xs font-semibold text-[#5A6560] dark:border-[#262E2A] dark:text-[#98A49E]">
                  <th className="py-2.5 pr-4">Name</th>
                  <th className="py-2.5 pr-4">Type</th>
                  <th className="py-2.5 pr-4">Size</th>
                  <th className="py-2.5 pr-4">Modified</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F3F1] dark:divide-[#212925]">
                {files.map((file) => {
                  const isFolder = file.mimeType === 'application/vnd.google-apps.folder';
                  const isJson = file.mimeType === 'application/json' || file.name.endsWith('.json');
                  const isGoogleNative = file.mimeType.startsWith('application/vnd.google-apps.');

                  return (
                    <tr key={file.id} className="hover:bg-[#F7F9F8] dark:hover:bg-[#1B221F]">
                      <td className="py-3 pr-4 font-medium text-[#141A18] dark:text-[#ECF0EE]">
                        <span className="block max-w-[260px] truncate">{file.name}</span>
                      </td>
                      <td className="py-3 pr-4 text-xs text-[#5A6560] dark:text-[#98A49E] whitespace-nowrap">
                        {friendlyMimeLabel(file.mimeType)}
                      </td>
                      <td className="py-3 pr-4 text-xs text-[#5A6560] dark:text-[#98A49E] tabular-nums whitespace-nowrap">
                        {formatDriveSize(file.size)}
                      </td>
                      <td className="py-3 pr-4 text-xs text-[#5A6560] dark:text-[#98A49E] tabular-nums whitespace-nowrap">
                        {file.modifiedTime
                          ? new Date(file.modifiedTime).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })
                          : '—'}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {isJson && (
                            <button
                              type="button"
                              onClick={() => handleRequestRestore(file)}
                              disabled={busyAction !== null}
                              aria-label={`Restore backup from ${file.name}`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-[#1F6F5B] hover:bg-[#EEF6F3] dark:text-[#6AD0B4] dark:hover:bg-[#1C2F2A] transition-colors"
                            >
                              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                              Restore
                            </button>
                          )}
                          {!isFolder && !isGoogleNative && (
                            <button
                              type="button"
                              onClick={() => handleDownloadFile(file)}
                              disabled={busyAction !== null}
                              aria-label={`Download ${file.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#525E58] hover:bg-[#EDF1EE] hover:text-[#141A18] dark:text-[#98A49E] dark:hover:bg-[#232B27] dark:hover:text-[#ECF0EE] transition-colors"
                            >
                              <Download className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                          {file.webViewLink && (
                            <a
                              href={file.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Open ${file.name} in Google Drive`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#525E58] hover:bg-[#EDF1EE] hover:text-[#141A18] dark:text-[#98A49E] dark:hover:bg-[#232B27] dark:hover:text-[#ECF0EE] transition-colors"
                            >
                              <ExternalLink className="h-4 w-4" aria-hidden="true" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRequestDelete(file)}
                            disabled={busyAction !== null}
                            aria-label={`Delete ${file.name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5A6560] hover:bg-red-50 hover:text-red-700 dark:text-[#98A49E] dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Explicit Confirmation Dialog for Mutating / Destructive Drive Actions */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-confirm-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDialog(null);
          }}
        >
          <div className="animate-settle w-full max-w-md rounded-3xl border border-[#E5E8E4] bg-white p-6 shadow-2xl dark:border-[#2A332F] dark:bg-[#171C1A]">
            <h3
              id="drive-confirm-title"
              className="text-lg font-bold text-[#141A18] dark:text-[#ECF0EE]"
            >
              {confirmDialog.title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#525E58] dark:text-[#A4B0AA]">
              {confirmDialog.description}
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="h-10 rounded-xl px-4 text-sm font-medium text-[#525E58] hover:bg-[#EDF1EE] dark:text-[#9AA6A1] dark:hover:bg-[#232B27] transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmDialog.onConfirm()}
                className={`h-10 rounded-xl px-5 text-sm font-semibold text-white transition-colors ${
                  confirmDialog.destructive
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-[#1F6F5B] hover:bg-[#175949] dark:bg-[#4DB69A] dark:text-[#0F1211] dark:hover:bg-[#64C4AA]'
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
