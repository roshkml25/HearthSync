import { Check, Cloud, CloudOff, GitMerge, RefreshCw, Smartphone, Wifi, WifiOff } from 'lucide-react';
import type { HouseholdAppState, UserId } from '../lib/choreTypes';
import {
  buildFirestoreDocumentId,
  formatTimeWithSecondsFromUtc,
  getCycleIdentifier,
  getPendingUploadCount,
} from '../lib/choreEngine';

interface SyncLabViewProps {
  state: HouseholdAppState;
  effectiveNowMs: number;
  onToggleDeviceOnline: (userId: UserId) => void;
  onToggleDeviceChore: (userId: UserId, choreId: string) => void;
  onRunConflictDemo: () => void;
  onSyncAll: () => void;
}

export function SyncLabView({
  state,
  effectiveNowMs,
  onToggleDeviceOnline,
  onToggleDeviceChore,
  onRunConflictDemo,
  onSyncAll,
}: SyncLabViewProps) {
  const devices = [state.deviceA, state.deviceB];
  const totalPending = getPendingUploadCount(state.deviceA) + getPendingUploadCount(state.deviceB);

  return (
    <div className="space-y-6 animate-settle">
      {/* Intro & Controls */}
      <div className="flex flex-col gap-4 rounded-3xl border border-[#E5E8E4] bg-white p-6 lg:flex-row lg:items-center lg:justify-between dark:border-[#262E2A] dark:bg-[#171C1A]">
        <div className="max-w-2xl">
          <h1 className="text-xl font-bold tracking-tight text-[#141A18] dark:text-[#ECF0EE]">
            Dual-Device Offline Sync Lab
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#525E58] dark:text-[#A4B0AA]">
            Test how Phone A and Phone B write offline to local storage and converge using
            deterministic Firestore keys when connectivity returns. If both complete the same
            chore offline, the strictly earlier UTC timestamp wins.
          </p>
          {state.lastSyncMessage && (
            <p className="mt-2 text-xs font-medium text-[#1F6F5B] dark:text-[#6AD0B4]">
              {state.lastSyncMessage}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onRunConflictDemo}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#DCE2DE] bg-[#F7F8F6] px-4 text-xs font-semibold text-[#1F2724] hover:bg-[#EBF0EC] dark:border-[#2E3834] dark:bg-[#121614] dark:text-[#E1E7E4] dark:hover:bg-[#1E2522] transition-colors whitespace-nowrap"
          >
            <GitMerge className="h-4 w-4 text-[#4F46E5] dark:text-[#818CF8]" aria-hidden="true" />
            Stage 10:05 vs 10:08 Conflict
          </button>
          <button
            type="button"
            onClick={onSyncAll}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#1F6F5B] px-4 text-xs font-semibold text-white hover:bg-[#175949] dark:bg-[#4DB69A] dark:text-[#0F1211] dark:hover:bg-[#64C4AA] transition-colors whitespace-nowrap"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Reconnect &amp; Sync{totalPending > 0 ? ` (${totalPending})` : ''}
          </button>
        </div>
      </div>

      {/* Side-by-side Device Replicas */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {devices.map((device) => {
          const pending = getPendingUploadCount(device);
          const coreChores = device.chores.filter(
            (c) => c.recurrenceType === 'DAILY' || c.recurrenceType === 'ALTERNATE_DAY'
          );

          return (
            <section
              key={device.userId}
              className="rounded-3xl border border-[#E5E8E4] bg-white p-5 dark:border-[#262E2A] dark:bg-[#171C1A]"
            >
              <div className="flex items-center justify-between gap-3 border-b border-[#ECF0ED] pb-4 dark:border-[#242C28]">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-white ${
                      device.userId === 'user_a'
                        ? 'bg-[#1F6F5B] dark:bg-[#4DB69A] dark:text-[#0F1211]'
                        : 'bg-[#4F46E5] dark:bg-[#6366F1]'
                    }`}
                  >
                    <Smartphone className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-[#141A18] dark:text-[#ECF0EE] truncate">
                      {device.label} · {device.displayName}
                    </h2>
                    <p className="text-xs text-[#5A6560] dark:text-[#98A49E] tabular-nums">
                      {device.isOnline ? 'Network connected' : 'Airplane mode (offline)'} ·{' '}
                      {pending} pending upload
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleDeviceOnline(device.userId)}
                  aria-pressed={!device.isOnline}
                  className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    device.isOnline
                      ? 'border-[#D1E5DE] bg-[#EEF6F3] text-[#175949] hover:bg-[#DFEBE5] dark:border-[#26423A] dark:bg-[#182B26] dark:text-[#6AD0B4]'
                      : 'border-[#F3D7B3] bg-[#FEF6EC] text-[#B45309] hover:bg-[#FCEAD4] dark:border-[#5C3D18] dark:bg-[#291C0D] dark:text-[#F59E0B]'
                  }`}
                >
                  {device.isOnline ? (
                    <>
                      <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                      Go Offline
                    </>
                  ) : (
                    <>
                      <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                      Go Online
                    </>
                  )}
                </button>
              </div>

              <ul className="mt-3 divide-y divide-[#F0F3F1] dark:divide-[#212925]">
                {coreChores.map((chore) => {
                  const cycleId = getCycleIdentifier(chore, effectiveNowMs);
                  const docId = buildFirestoreDocumentId(state.profile.householdId, chore.id, cycleId);
                  return (
                    <li key={chore.id} className="py-2.5">
                      <button
                        type="button"
                        onClick={() => onToggleDeviceChore(device.userId, chore.id)}
                        className="flex min-h-[48px] w-full items-start justify-between gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-[#F5F8F6] dark:hover:bg-[#1E2522] transition-colors"
                      >
                        <span className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors ${
                              chore.isCompleted
                                ? chore.completedByUserId === 'user_b'
                                  ? 'border-[#4F46E5] bg-[#4F46E5] text-white dark:border-[#6366F1] dark:bg-[#6366F1]'
                                  : 'border-[#1F6F5B] bg-[#1F6F5B] text-white dark:border-[#4DB69A] dark:bg-[#4DB69A] dark:text-[#0F1211]'
                                : 'border-[#B8C2BD] dark:border-[#43504A]'
                            }`}
                          >
                            {chore.isCompleted && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-[#141A18] dark:text-[#ECF0EE] truncate">
                              {chore.title}
                            </span>
                            <span className="block font-mono text-[11px] text-[#66726D] dark:text-[#8E9B95] truncate">
                              {docId}
                            </span>
                          </span>
                        </span>

                        <span className="shrink-0 text-right">
                          {chore.isCompleted && chore.completedAtTimestamp ? (
                            <span className="block text-xs font-medium text-[#141A18] dark:text-[#ECF0EE] tabular-nums">
                              {chore.completedByUserId === 'user_a' ? 'Phone A' : 'Phone B'} ·{' '}
                              {formatTimeWithSecondsFromUtc(chore.completedAtTimestamp)}
                            </span>
                          ) : (
                            <span className="block text-xs text-[#66726D] dark:text-[#8E9B95]">
                              Pending
                            </span>
                          )}
                          <span
                            className={`mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium ${
                              chore.syncStatus === 'PENDING_UPLOAD'
                                ? 'text-[#B45309] dark:text-[#F59E0B]'
                                : 'text-[#1F6F5B] dark:text-[#6AD0B4]'
                            }`}
                          >
                            {chore.syncStatus === 'PENDING_UPLOAD' ? (
                              <>
                                <CloudOff className="h-3 w-3" aria-hidden="true" />
                                Queued locally
                              </>
                            ) : (
                              <>
                                <Cloud className="h-3 w-3" aria-hidden="true" />
                                Synced
                              </>
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      {/* Deterministic Conflict Resolution Log */}
      <section className="rounded-3xl border border-[#E5E8E4] bg-white p-6 dark:border-[#262E2A] dark:bg-[#171C1A]">
        <h2 className="text-base font-bold text-[#141A18] dark:text-[#ECF0EE]">
          Conflict Resolution Audit Log
        </h2>
        <p className="mt-1 text-xs text-[#5A6560] dark:text-[#98A49E]">
          Records every time concurrent offline edits collided and the earlier timestamp strictly won.
        </p>

        {state.conflictEvents.length === 0 ? (
          <div className="mt-4 rounded-2xl bg-[#F7F8F6] px-5 py-8 text-center dark:bg-[#121614]">
            <p className="text-sm font-medium text-[#35403C] dark:text-[#C7D1CC]">
              No sync conflicts yet
            </p>
            <p className="mt-1 text-xs text-[#5A6560] dark:text-[#98A49E]">
              Click “Stage 10:05 vs 10:08 Conflict” above, then “Reconnect &amp; Sync” to watch both
              phones converge automatically.
            </p>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E8E4] text-xs font-semibold text-[#5A6560] dark:border-[#262E2A] dark:text-[#98A49E]">
                  <th className="py-2.5 pr-4">Chore</th>
                  <th className="py-2.5 pr-4">Winner (Earlier)</th>
                  <th className="py-2.5 pr-4">Overwritten (Later)</th>
                  <th className="py-2.5">Firestore Document Key</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F3F1] dark:divide-[#212925]">
                {state.conflictEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="py-3 pr-4 font-medium text-[#141A18] dark:text-[#ECF0EE]">
                      {ev.choreTitle}
                    </td>
                    <td className="py-3 pr-4 tabular-nums text-[#1F6F5B] dark:text-[#6AD0B4] font-medium">
                      {ev.winnerUserId === 'user_a' ? 'Phone A' : 'Phone B'} ·{' '}
                      {formatTimeWithSecondsFromUtc(ev.winnerTimestamp)}
                    </td>
                    <td className="py-3 pr-4 tabular-nums text-[#5A6560] dark:text-[#98A49E] line-through">
                      {ev.loserUserId === 'user_a' ? 'Phone A' : 'Phone B'} ·{' '}
                      {formatTimeWithSecondsFromUtc(ev.loserTimestamp)}
                    </td>
                    <td className="py-3 font-mono text-[11px] text-[#525E58] dark:text-[#98A49E]">
                      {ev.documentId}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
