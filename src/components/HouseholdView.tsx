import { useState, type FormEvent } from 'react';
import { CalendarClock, Check, Copy, Moon, RefreshCw, RotateCcw, Sun, Users } from 'lucide-react';
import type { HouseholdAppState } from '../lib/choreTypes';
import { formatTimeFromUtc, validateInviteCode } from '../lib/choreEngine';

interface HouseholdViewProps {
  state: HouseholdAppState;
  effectiveNowMs: number;
  isDark: boolean;
  onToggleTheme: () => void;
  onRegenerateInviteCode: () => void;
  onJoinInviteCode: (code: string) => void;
  onAdvanceDay: (days: number) => void;
  onResetClock: () => void;
  onResetAllData: () => void;
}

export function HouseholdView({
  state,
  effectiveNowMs,
  isDark,
  onToggleTheme,
  onRegenerateInviteCode,
  onJoinInviteCode,
  onAdvanceDay,
  onResetClock,
  onResetAllData,
}: HouseholdViewProps) {
  const [joinInput, setJoinInput] = useState('');
  const [joinFeedback, setJoinFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(state.profile.inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    const res = validateInviteCode(joinInput);
    if (!res.valid) {
      setJoinFeedback({ ok: false, text: res.error || 'Enter a 6-character invite code.' });
      return;
    }
    onJoinInviteCode(res.normalized);
    setJoinFeedback({ ok: true, text: `Linked to household ${res.normalized}.` });
    setJoinInput('');
  };

  const effectiveDateStr = new Date(effectiveNowMs).toLocaleDateString(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return (
    <div className="space-y-6 animate-settle">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 6-character Household Pairing */}
        <section className="rounded-3xl border border-[#E5E8E4] bg-white p-6 dark:border-[#262E2A] dark:bg-[#171C1A]">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EEF6F3] text-[#1F6F5B] dark:bg-[#1A2F29] dark:text-[#6AD0B4]">
              <Users className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-lg font-bold text-[#141A18] dark:text-[#ECF0EE]">
                Household Pairing
              </h1>
              <p className="mt-1 text-sm text-[#525E58] dark:text-[#A4B0AA]">
                Zero-cost 6-character invite code linking two phones to the same shared Firestore
                space.
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-2xl bg-[#F4F7F5] p-4 dark:bg-[#121614]">
            <p className="text-xs font-medium text-[#5A6560] dark:text-[#98A49E]">
              Your household invite code
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
              <span className="font-mono text-2xl font-bold tracking-[0.22em] text-[#141A18] dark:text-[#ECF0EE] tabular-nums">
                {state.profile.inviteCode}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-[#141A18] border border-[#DCE2DE] hover:bg-[#EDF1EE] dark:bg-[#171C1A] dark:text-[#ECF0EE] dark:border-[#2E3834] dark:hover:bg-[#232B27] transition-colors"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#1F6F5B] dark:text-[#6AD0B4]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onRegenerateInviteCode}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-[#525E58] border border-[#DCE2DE] hover:text-[#141A18] dark:bg-[#171C1A] dark:text-[#98A49E] dark:border-[#2E3834] dark:hover:text-[#ECF0EE] transition-colors"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  New Code
                </button>
              </div>
            </div>
          </div>

          <form onSubmit={handleJoinSubmit} className="mt-5">
            <label
              htmlFor="join-code-input"
              className="block text-xs font-semibold text-[#525E58] dark:text-[#9AA6A1]"
            >
              Join a partner&apos;s household
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="join-code-input"
                type="text"
                maxLength={7}
                value={joinInput}
                onChange={(e) => {
                  setJoinInput(e.target.value.toUpperCase());
                  if (joinFeedback) setJoinFeedback(null);
                }}
                placeholder="e.g. K9P2WX"
                className="h-11 flex-1 rounded-xl border border-[#DCE2DE] bg-[#FAFBF9] px-3.5 font-mono text-sm tracking-widest uppercase text-[#141A18] placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:text-[#7A8781] focus:border-[#1F6F5B] focus:bg-white focus:outline-none dark:border-[#2E3834] dark:bg-[#121614] dark:text-[#ECF0EE] dark:focus:border-[#4DB69A]"
              />
              <button
                type="submit"
                className="h-11 rounded-xl bg-[#1F6F5B] px-5 text-sm font-semibold text-white hover:bg-[#175949] dark:bg-[#4DB69A] dark:text-[#0F1211] dark:hover:bg-[#64C4AA] transition-colors whitespace-nowrap"
              >
                Pair Device
              </button>
            </div>
            {joinFeedback && (
              <p
                role="status"
                className={`mt-1.5 text-xs font-medium ${
                  joinFeedback.ok
                    ? 'text-[#1F6F5B] dark:text-[#6AD0B4]'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {joinFeedback.text}
              </p>
            )}
          </form>
        </section>

        {/* Rollover Simulator & Appearance */}
        <section className="rounded-3xl border border-[#E5E8E4] bg-white p-6 dark:border-[#262E2A] dark:bg-[#171C1A]">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EEF6F3] text-[#1F6F5B] dark:bg-[#1A2F29] dark:text-[#6AD0B4]">
              <CalendarClock className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-[#141A18] dark:text-[#ECF0EE]">
                Midnight Rollover &amp; Clock Test
              </h2>
              <p className="mt-1 text-sm text-[#525E58] dark:text-[#A4B0AA]">
                Active date: <strong className="text-[#141A18] dark:text-[#ECF0EE]">{effectiveDateStr}</strong>
              </p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => onAdvanceDay(1)}
              className="h-10 rounded-xl border border-[#DCE2DE] bg-[#F7F8F6] px-4 text-xs font-semibold text-[#141A18] hover:bg-[#EBF0EC] dark:border-[#2E3834] dark:bg-[#121614] dark:text-[#ECF0EE] dark:hover:bg-[#1E2522] transition-colors"
            >
              Simulate +1 Day (Midnight)
            </button>
            <button
              type="button"
              onClick={() => onAdvanceDay(2)}
              className="h-10 rounded-xl border border-[#DCE2DE] bg-[#F7F8F6] px-4 text-xs font-semibold text-[#141A18] hover:bg-[#EBF0EC] dark:border-[#2E3834] dark:bg-[#121614] dark:text-[#ECF0EE] dark:hover:bg-[#1E2522] transition-colors"
            >
              Simulate +2 Days (48h Sweep)
            </button>
            {state.simulatedNowOffsetMs !== 0 && (
              <button
                type="button"
                onClick={onResetClock}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-[#1F6F5B] hover:bg-[#EEF6F3] dark:text-[#6AD0B4] dark:hover:bg-[#1B2C27] transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Return to Today
              </button>
            )}
          </div>

          <div className="mt-6 border-t border-[#ECF0ED] pt-5 dark:border-[#242C28] flex flex-wrap items-center justify-between gap-4">
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#DCE2DE] bg-white px-4 text-xs font-semibold text-[#141A18] hover:bg-[#F3F6F4] dark:border-[#2E3834] dark:bg-[#121614] dark:text-[#ECF0EE] dark:hover:bg-[#1E2522] transition-colors"
            >
              {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-[#525E58]" />}
              Switch to {isDark ? 'Light' : 'Dark'} Mode
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="h-10 rounded-xl px-3 text-xs font-semibold text-[#5A6560] hover:bg-red-50 hover:text-red-700 dark:text-[#98A49E] dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors"
              >
                Reset sample data
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#525E58] dark:text-[#9AA6A1]">Reset everything?</span>
                <button
                  type="button"
                  onClick={() => {
                    onResetAllData();
                    setConfirmReset(false);
                  }}
                  className="h-9 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 transition-colors"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="h-9 rounded-lg px-2.5 text-xs font-medium text-[#525E58] hover:bg-[#EDF1EE] dark:text-[#9AA6A1] dark:hover:bg-[#242D29]"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Archived Rollover History */}
      <section className="rounded-3xl border border-[#E5E8E4] bg-white p-6 dark:border-[#262E2A] dark:bg-[#171C1A]">
        <h2 className="text-base font-bold text-[#141A18] dark:text-[#ECF0EE]">
          Archived Completion History
        </h2>
        <p className="mt-1 text-xs text-[#5A6560] dark:text-[#98A49E]">
          Completed chores archived automatically on midnight and Saturday rollovers.
        </p>

        {state.archiveLogs.length === 0 ? (
          <div className="mt-4 rounded-2xl bg-[#F7F8F6] px-5 py-8 text-center dark:bg-[#121614]">
            <p className="text-sm font-medium text-[#35403C] dark:text-[#C7D1CC]">
              No archived cycles yet
            </p>
            <p className="mt-1 text-xs text-[#5A6560] dark:text-[#98A49E]">
              Complete a daily chore and simulate midnight rollover above to verify safe archiving.
            </p>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E8E4] text-xs font-semibold text-[#5A6560] dark:border-[#262E2A] dark:text-[#98A49E]">
                  <th className="py-2.5 pr-4">Chore</th>
                  <th className="py-2.5 pr-4">Cycle</th>
                  <th className="py-2.5 pr-4">Completed By</th>
                  <th className="py-2.5">Sync State at Rollover</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F3F1] dark:divide-[#212925]">
                {state.archiveLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-3 pr-4 font-medium text-[#141A18] dark:text-[#ECF0EE]">
                      {log.title}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-[#525E58] dark:text-[#98A49E]">
                      {log.cycleIdentifier}
                    </td>
                    <td className="py-3 pr-4 tabular-nums text-[#35403C] dark:text-[#C7D1CC]">
                      {log.completedByUserId === 'user_a' ? 'Phone A' : 'Partner'} ·{' '}
                      {formatTimeFromUtc(log.completedAtTimestamp)}
                    </td>
                    <td className="py-3 text-xs font-medium">
                      {log.wasPendingUpload ? (
                        <span className="text-[#B45309] dark:text-[#F59E0B]">
                          Saved offline (preserved)
                        </span>
                      ) : (
                        <span className="text-[#1F6F5B] dark:text-[#6AD0B4]">Synced</span>
                      )}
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
