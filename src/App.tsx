import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Code2,
  GitMerge,
  HardDrive,
  Home,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppView, HouseholdAppState, RecurrenceType, UserId } from './lib/choreTypes';
import {
  buildFirestoreDocumentId,
  createCustomChore,
  createInitialHouseholdState,
  generateInviteCode,
  getAlternateDayStatus,
  getCycleIdentifier,
  getDeviceReplica,
  getPendingUploadCount,
  getWeekendWindowStart,
  performRolloverCheck,
  safeParseHouseholdState,
  synchronizeHousehold,
  toggleChoreLocal,
  toggleSubTaskLocal,
} from './lib/choreEngine';
import { ProgressRing } from './components/ProgressRing';
import { ChoreCard } from './components/ChoreCard';
import { LaundryPipelineCard } from './components/LaundryPipelineCard';
import { AddChoreModal } from './components/AddChoreModal';
import { SyncLabView } from './components/SyncLabView';
import { HouseholdView } from './components/HouseholdView';
import { AndroidCodeView } from './components/AndroidCodeView';
import { GoogleDriveView } from './components/GoogleDriveView';
import { clearCachedToken, googleSignIn, initAuth, logout } from './lib/googleAuth';

const STORAGE_KEY = 'hearthsync_state_v1';
const THEME_KEY = 'hearthsync_theme_v1';

type TodayFilter = 'all' | 'remaining' | 'completed';

function getGreeting(nowMs: number): string {
  const hour = new Date(nowMs).getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function triggerHaptic(): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(12);
    }
  } catch {
    // Safe no-op on browsers without Vibration API
  }
}

function loadInitialState(): HouseholdAppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = safeParseHouseholdState(raw);
    if (parsed) {
      const effectiveNow = Date.now() + (parsed.simulatedNowOffsetMs || 0);
      const rolledA = performRolloverCheck(parsed.deviceA.chores, effectiveNow);
      const rolledB = performRolloverCheck(parsed.deviceB.chores, effectiveNow);
      if (rolledA.resetCount > 0 || rolledB.resetCount > 0) {
        return {
          ...parsed,
          deviceA: { ...parsed.deviceA, chores: rolledA.chores },
          deviceB: { ...parsed.deviceB, chores: rolledB.chores },
          archiveLogs: [...rolledA.archived, ...parsed.archiveLogs].slice(0, 40),
        };
      }
      return parsed;
    }
  } catch {
    // Ignore storage read errors and fall back safely
  }
  return createInitialHouseholdState(Date.now());
}

export default function App() {
  const [state, setState] = useState<HouseholdAppState>(() => loadInitialState());
  const [view, setView] = useState<AppView>('today');
  const [todayFilter, setTodayFilter] = useState<TodayFilter>('all');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addDefaultRecurrence, setAddDefaultRecurrence] = useState<RecurrenceType>('DAILY');
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // Google Drive Auth state (access token kept strictly in memory)
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });

  const lastTapRef = useRef<Record<string, number>>({});
  const toastTimerRef = useRef<number | null>(null);

  const effectiveNowMs = Date.now() + state.simulatedNowOffsetMs;

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setGoogleUser(signedInUser);
        setDriveToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setGoogleUser(null);
        setDriveToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  const handleGoogleSignIn = useCallback(async () => {
    setIsSigningInGoogle(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setGoogleUser(result.user);
      setDriveToken(result.accessToken);
      setNeedsAuth(false);
      showToast('Connected to Google Drive.');
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthNotice('Sign-in was cancelled. Click Sign in with Google whenever you are ready.');
      } else if (code === 'auth/popup-blocked') {
        setAuthNotice('Pop-up was blocked by your browser. Please allow pop-ups for this site and try again.');
      } else {
        setAuthNotice('Unable to complete Google Sign-In. Please try again.');
        console.warn('Google Sign-In error:', code || err);
      }
    } finally {
      setIsSigningInGoogle(false);
    }
  }, [showToast]);

  const handleGoogleSignOut = useCallback(async () => {
    try {
      await logout();
    } catch {
      clearCachedToken();
    }
    setGoogleUser(null);
    setDriveToken(null);
    setNeedsAuth(true);
    showToast('Disconnected from Google Drive.');
  }, [showToast]);

  const handleDriveAuthExpired = useCallback(() => {
    clearCachedToken();
    setDriveToken(null);
    setNeedsAuth(true);
    setAuthNotice('Your Google Drive session expired. Please sign in again.');
  }, []);

  // Persist household state safely to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [state]);

  // Apply dual-theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage write errors
    }
  }, [isDark]);

  // Foreground visibility rollover check (mirrors Android ON_RESUME)
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setState((prev) => {
          const now = Date.now() + prev.simulatedNowOffsetMs;
          const rolledA = performRolloverCheck(prev.deviceA.chores, now);
          const rolledB = performRolloverCheck(prev.deviceB.chores, now);
          if (rolledA.resetCount === 0 && rolledB.resetCount === 0) return prev;
          return {
            ...prev,
            deviceA: { ...prev.deviceA, chores: rolledA.chores },
            deviceB: { ...prev.deviceB, chores: rolledB.chores },
            archiveLogs: [...rolledA.archived, ...prev.archiveLogs].slice(0, 40),
          };
        });
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  const activeDevice = getDeviceReplica(state, state.activeDevice);
  const pendingCount = getPendingUploadCount(activeDevice);
  const weekendWindow = useMemo(() => getWeekendWindowStart(effectiveNowMs), [effectiveNowMs]);

  const mutateDeviceChores = useCallback(
    (
      userId: UserId,
      updater: (chores: HouseholdAppState['deviceA']['chores'], eventNow: number) => HouseholdAppState['deviceA']['chores']
    ) => {
      setState((prev) => {
        const eventNow = Date.now() + prev.simulatedNowOffsetMs;
        const targetKey = userId === 'user_a' ? 'deviceA' : 'deviceB';
        const nextDevice = {
          ...prev[targetKey],
          chores: updater(prev[targetKey].chores, eventNow),
        };
        const updatedState: HouseholdAppState = {
          ...prev,
          [targetKey]: nextDevice,
        };
        // Auto-sync immediately if the modified device is online AND partner is online
        if (nextDevice.isOnline) {
          return synchronizeHousehold(updatedState, eventNow);
        }
        return updatedState;
      });
    },
    []
  );

  const canProcessTap = (key: string): boolean => {
    const now = performance.now();
    const prev = lastTapRef.current[key] ?? 0;
    if (now - prev < 180) return false;
    lastTapRef.current[key] = now;
    return true;
  };

  const handleToggleChore = (choreId: string, forUser: UserId = state.activeDevice) => {
    if (!canProcessTap(`${forUser}_${choreId}`)) return;
    triggerHaptic();
    mutateDeviceChores(forUser, (chores, now) =>
      chores.map((c) => (c.id === choreId ? toggleChoreLocal(c, forUser, now) : c))
    );
  };

  const handleToggleSubTask = (choreId: string, subTaskId: string) => {
    if (!canProcessTap(`${state.activeDevice}_${choreId}_${subTaskId}`)) return;
    triggerHaptic();
    mutateDeviceChores(state.activeDevice, (chores, now) =>
      chores.map((c) =>
        c.id === choreId ? toggleSubTaskLocal(c, subTaskId, state.activeDevice, now) : c
      )
    );
  };

  const handleCreateChore = (params: {
    title: string;
    category: string;
    description: string;
    recurrenceType: RecurrenceType;
    subTaskTitles?: string[];
    batchLabel?: string;
  }) => {
    mutateDeviceChores(state.activeDevice, (chores, now) => [
      ...chores,
      createCustomChore(params, now),
    ]);
    showToast(
      params.recurrenceType === 'PIPELINE'
        ? `Started laundry batch: ${params.batchLabel}`
        : `Added "${params.title}"`
    );
  };

  const handleDeleteChore = (choreId: string) => {
    setState((prev) => {
      const nextCloud = { ...prev.cloudDocs };
      for (const [docKey, doc] of Object.entries(nextCloud)) {
        if (doc.choreId === choreId) {
          delete nextCloud[docKey];
        }
      }
      return {
        ...prev,
        cloudDocs: nextCloud,
        deviceA: {
          ...prev.deviceA,
          chores: prev.deviceA.chores.filter((c) => c.id !== choreId),
        },
        deviceB: {
          ...prev.deviceB,
          chores: prev.deviceB.chores.filter((c) => c.id !== choreId),
        },
      };
    });
    showToast('Removed chore from household list.');
  };

  const handleToggleDeviceOnline = (userId: UserId) => {
    setState((prev) => {
      const key = userId === 'user_a' ? 'deviceA' : 'deviceB';
      const nextOnline = !prev[key].isOnline;
      const updated: HouseholdAppState = {
        ...prev,
        [key]: { ...prev[key], isOnline: nextOnline },
      };
      if (nextOnline) {
        return synchronizeHousehold(updated, Date.now() + prev.simulatedNowOffsetMs);
      }
      return {
        ...updated,
        lastSyncMessage: `${prev[key].label} switched to airplane mode (offline).`,
      };
    });
  };

  const handleManualSync = () => {
    setSyncing(true);
    window.setTimeout(() => {
      setState((prev) => {
        const synced = synchronizeHousehold(
          {
            ...prev,
            deviceA: { ...prev.deviceA, isOnline: true },
            deviceB: { ...prev.deviceB, isOnline: true },
          },
          Date.now() + prev.simulatedNowOffsetMs
        );
        if (synced.lastSyncMessage) showToast(synced.lastSyncMessage);
        return synced;
      });
      setSyncing(false);
    }, 240);
  };

  const handleRunConflictDemo = () => {
    setState((prev) => {
      const effectiveNow = Date.now() + prev.simulatedNowOffsetMs;
      const baseDate = new Date(effectiveNow);
      const timeA = new Date(
        baseDate.getFullYear(),
        baseDate.getMonth(),
        baseDate.getDate(),
        10,
        5,
        12,
        0
      ).getTime();
      const timeB = new Date(
        baseDate.getFullYear(),
        baseDate.getMonth(),
        baseDate.getDate(),
        10,
        8,
        45,
        0
      ).getTime();

      const morningBase = prev.deviceA.chores.find((c) => c.id === 'vessel_wash_morning');
      const nextCloud = { ...prev.cloudDocs };
      if (morningBase) {
        const cycleId = getCycleIdentifier(morningBase, effectiveNow);
        const docId = buildFirestoreDocumentId(prev.profile.householdId, morningBase.id, cycleId);
        delete nextCloud[docId];
      }

      const stageMorning = (chores: HouseholdAppState['deviceA']['chores'], who: UserId, ts: number) =>
        chores.map((c) => {
          if (c.id !== 'vessel_wash_morning') return c;
          const cleanBase = {
            ...c,
            isCompleted: false,
            completedByUserId: null,
            completedAtTimestamp: null,
            pendingUncheck: false,
            subTasks: c.subTasks.map((s) => ({
              ...s,
              isCompleted: false,
              completedByUserId: null,
              completedAtTimestamp: null,
            })),
          };
          return toggleChoreLocal(cleanBase, who, ts);
        });

      return {
        ...prev,
        cloudDocs: nextCloud,
        deviceA: {
          ...prev.deviceA,
          isOnline: false,
          chores: stageMorning(prev.deviceA.chores, 'user_a', timeA),
        },
        deviceB: {
          ...prev.deviceB,
          isOnline: false,
          chores: stageMorning(prev.deviceB.chores, 'user_b', timeB),
        },
        lastSyncMessage:
          'Staged offline conflict: Phone A at 10:05:12 AM vs Phone B at 10:08:45 AM. Click Reconnect & Sync.',
      };
    });
    showToast('Offline conflict staged — click Reconnect & Sync.');
  };

  const handleAdvanceDay = (days: number) => {
    setState((prev) => {
      const nextOffset = prev.simulatedNowOffsetMs + days * 86_400_000;
      const newNow = Date.now() + nextOffset;
      const rolledA = performRolloverCheck(prev.deviceA.chores, newNow);
      const rolledB = performRolloverCheck(prev.deviceB.chores, newNow);
      showToast(
        rolledA.resetCount > 0
          ? `Rolled forward +${days}d · Archived ${rolledA.archived.length} log(s), reset ${rolledA.resetCount} chore(s).`
          : `Moved clock forward +${days} day(s).`
      );
      return {
        ...prev,
        simulatedNowOffsetMs: nextOffset,
        deviceA: { ...prev.deviceA, chores: rolledA.chores },
        deviceB: { ...prev.deviceB, chores: rolledB.chores },
        archiveLogs: [...rolledA.archived, ...prev.archiveLogs].slice(0, 40),
      };
    });
  };

  const handleResetClock = () => {
    setState((prev) => ({ ...prev, simulatedNowOffsetMs: 0 }));
    showToast('Clock returned to today.');
  };

  const handleResetAllData = () => {
    const fresh = createInitialHouseholdState(Date.now());
    setState(fresh);
    showToast('Household data reset to defaults.');
  };

  const handleRegenerateInviteCode = () => {
    const code = generateInviteCode();
    setState((prev) => ({
      ...prev,
      profile: { ...prev.profile, inviteCode: code },
    }));
    showToast(`Generated new invite code: ${code}`);
  };

  const handleJoinInviteCode = (code: string) => {
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        inviteCode: code,
        householdId: `hh_${code.toLowerCase()}`,
        isPartnerPaired: true,
        pairedAtTimestamp: Date.now(),
      },
    }));
    showToast(`Paired with household ${code}`);
  };

  // Derive grouped chore sections for the active device
  const dailyChores = activeDevice.chores.filter((c) => c.recurrenceType === 'DAILY');
  const altDayChores = activeDevice.chores.filter((c) => c.recurrenceType === 'ALTERNATE_DAY');
  const weekendChores = activeDevice.chores.filter((c) => c.recurrenceType === 'WEEKEND');
  const laundryBatches = activeDevice.chores.filter((c) => c.recurrenceType === 'PIPELINE');

  const priorityChores = [...dailyChores, ...altDayChores];

  const filterFn = (c: HouseholdAppState['deviceA']['chores'][number]) => {
    if (todayFilter === 'remaining') return !c.isCompleted;
    if (todayFilter === 'completed') return c.isCompleted;
    return true;
  };

  const filteredPriority = priorityChores.filter(filterFn);
  const filteredWeekend = weekendChores.filter(filterFn);

  const dailyDoneCount = dailyChores.filter((c) => c.isCompleted).length;
  const weekendDoneCount = weekendChores.filter((c) => c.isCompleted).length;
  const allEodDone = dailyChores
    .filter((c) => c.isEodRequired)
    .every((c) => c.isCompleted) && dailyChores.some((c) => c.isEodRequired);

  const formattedToday = new Date(effectiveNowMs).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const navItems: { id: AppView; label: string; mobileLabel: string; icon: typeof Home }[] = [
    { id: 'today', label: 'Today', mobileLabel: 'Today', icon: Home },
    { id: 'sync_lab', label: 'Sync Lab', mobileLabel: 'Sync', icon: GitMerge },
    { id: 'household', label: 'Household', mobileLabel: 'Home', icon: Users },
    { id: 'drive', label: 'Drive', mobileLabel: 'Drive', icon: HardDrive },
    { id: 'android_code', label: 'Android Code', mobileLabel: 'Code', icon: Code2 },
  ];

  const openAddModal = (recurrence: RecurrenceType = 'DAILY') => {
    setAddDefaultRecurrence(recurrence);
    setAddModalOpen(true);
  };

  const syncPillText = !activeDevice.isOnline
    ? pendingCount > 0
      ? `Offline · ${pendingCount} saved locally`
      : 'Offline · Saved locally'
    : syncing
      ? 'Syncing...'
      : pendingCount > 0
        ? `Pending upload (${pendingCount})`
        : 'Synced';

  return (
    <div className="min-h-screen bg-[#F7F8F6] text-[#141A18] dark:bg-[#0F1211] dark:text-[#ECF0EE] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 h-14 border-b border-[#E5E8E4] bg-white/90 backdrop-blur-md dark:border-[#222926] dark:bg-[#121614]/90">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setView('today')}
            className="text-lg font-bold tracking-tight text-[#141A18] dark:text-[#ECF0EE] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            HearthSync
          </button>

          {/* Zone 2: 4 concise single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6" aria-label="Primary navigation">
            {navItems.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#1F6F5B] dark:text-[#6AD0B4]'
                      : 'text-[#525E58] hover:text-[#141A18] dark:text-[#98A49E] dark:hover:text-[#ECF0EE]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      className="absolute -bottom-[17px] left-0 right-0 h-0.5 rounded-full bg-[#1F6F5B] dark:bg-[#4DB69A]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => openAddModal('DAILY')}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#1F6F5B] px-3.5 text-xs font-semibold text-white hover:bg-[#175949] dark:bg-[#4DB69A] dark:text-[#0F1211] dark:hover:bg-[#64C4AA] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Chore
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 sm:px-6 md:pb-12">
        {view === 'today' && (
          <div className="space-y-6 animate-settle">
            {/* Greeting + Workspace Controls Toolbar */}
            <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#141A18] sm:text-[28px] dark:text-[#ECF0EE]">
                  {getGreeting(effectiveNowMs)}
                </h1>
                <p className="mt-1 text-sm text-[#5A6560] dark:text-[#98A49E]">
                  {formattedToday} · Household code{' '}
                  <span className="font-mono font-medium text-[#35403C] dark:text-[#C7D1CC]">
                    {state.profile.inviteCode}
                  </span>
                </p>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                {/* Active Device Switcher (view as Phone A or Partner) */}
                <div
                  className="grid grid-cols-2 items-center rounded-xl bg-[#ECEFED] p-1 sm:inline-flex dark:bg-[#1A201D]"
                  role="group"
                  aria-label="Active household phone"
                >
                  {(['user_a', 'user_b'] as UserId[]).map((uid) => {
                    const active = state.activeDevice === uid;
                    return (
                      <button
                        key={uid}
                        type="button"
                        onClick={() => setState((prev) => ({ ...prev, activeDevice: uid }))}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#141A18] shadow-xs dark:bg-[#27312D] dark:text-[#ECF0EE]'
                            : 'text-[#525E58] hover:text-[#141A18] dark:text-[#98A49E] dark:hover:text-[#ECF0EE]'
                        }`}
                      >
                        {uid === 'user_a' ? 'Phone A (You)' : 'Phone B (Partner)'}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  {/* Real Sync Status Pill Button */}
                  <button
                    type="button"
                    onClick={handleManualSync}
                    aria-label={`Sync status: ${syncPillText}. Click to sync now.`}
                    className={`inline-flex h-9 flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                      !activeDevice.isOnline || pendingCount > 0
                        ? 'border-[#F3D7B3] bg-[#FEF6EC] text-[#B45309] dark:border-[#5C3D18] dark:bg-[#291C0D] dark:text-[#F59E0B]'
                        : 'border-[#DCE5E1] bg-white text-[#1F6F5B] hover:bg-[#F2F7F5] dark:border-[#26322D] dark:bg-[#171C1A] dark:text-[#6AD0B4]'
                    }`}
                  >
                    {!activeDevice.isOnline ? (
                      <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : syncing ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {syncPillText}
                  </button>

                  {/* Offline Mode Quick Toggle */}
                  <button
                    type="button"
                    onClick={() => handleToggleDeviceOnline(state.activeDevice)}
                    aria-label={
                      activeDevice.isOnline
                        ? 'Switch active phone offline to test local-first writes'
                        : 'Reconnect active phone to internet'
                    }
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DCE2DE] bg-white text-[#525E58] hover:text-[#141A18] dark:border-[#262E2A] dark:bg-[#171C1A] dark:text-[#98A49E] dark:hover:text-[#ECF0EE] transition-colors"
                    title={activeDevice.isOnline ? 'Simulate offline mode' : 'Go back online'}
                  >
                    {activeDevice.isOnline ? (
                      <Wifi className="h-4 w-4" />
                    ) : (
                      <WifiOff className="h-4 w-4 text-[#B45309] dark:text-[#F59E0B]" />
                    )}
                  </button>

                  {/* Light/Dark Mode Switch */}
                  <button
                    type="button"
                    onClick={() => setIsDark((d) => !d)}
                    aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DCE2DE] bg-white text-[#525E58] hover:text-[#141A18] dark:border-[#262E2A] dark:bg-[#171C1A] dark:text-[#98A49E] dark:hover:text-[#ECF0EE] transition-colors"
                  >
                    {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            {/* Celebratory EOD Sink Check Complete Banner */}
            {allEodDone && (
              <div
                role="status"
                className="animate-settle flex items-center gap-3 rounded-2xl border border-[#C4E1D7] bg-[#EEF7F3] px-5 py-4 text-[#14473A] dark:border-[#254A3E] dark:bg-[#152A24] dark:text-[#8CE0C7]"
              >
                <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-bold">Evening wrap-up complete</p>
                  <p className="text-xs opacity-90">
                    Both vessel washes and the End-of-Day sink check are verified clean and empty.
                  </p>
                </div>
              </div>
            )}

            {/* Main 12-Column Responsive Layout */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left 8 Columns: Today's Priority + Weekend Checklist */}
              <div className="space-y-8 lg:col-span-8">
                {/* Filter Control */}
                <div className="flex items-center justify-between gap-4 border-b border-[#E5E8E4] pb-3 dark:border-[#232B27]">
                  <h2 className="text-base font-bold tracking-tight text-[#141A18] dark:text-[#ECF0EE]">
                    Today&apos;s Priority
                  </h2>
                  <div
                    className="inline-flex items-center rounded-lg bg-[#ECEFED] p-0.5 dark:bg-[#1A201D]"
                    role="group"
                    aria-label="Filter chores"
                  >
                    {(['all', 'remaining', 'completed'] as TodayFilter[]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setTodayFilter(f)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                          todayFilter === f
                            ? 'bg-white text-[#141A18] shadow-xs dark:bg-[#27312D] dark:text-[#ECF0EE]'
                            : 'text-[#5A6560] hover:text-[#141A18] dark:text-[#98A49E] dark:hover:text-[#ECF0EE]'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredPriority.length === 0 ? (
                  <div className="rounded-2xl border border-[#E5E8E4] bg-white px-6 py-8 text-center dark:border-[#262E2A] dark:bg-[#171C1A]">
                    <p className="text-sm font-semibold text-[#141A18] dark:text-[#ECF0EE]">
                      {todayFilter === 'remaining'
                        ? 'Everything in Today’s Priority is done.'
                        : 'No chores match this filter.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setTodayFilter('all')}
                      className="mt-2 text-xs font-semibold text-[#1F6F5B] hover:underline dark:text-[#6AD0B4]"
                    >
                      Show all chores
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3 -mt-4">
                    {filteredPriority.map((chore) => {
                      const hint =
                        chore.recurrenceType === 'ALTERNATE_DAY'
                          ? getAlternateDayStatus(chore, effectiveNowMs).label
                          : 'Daily · Resets 12:00 AM';
                      return (
                        <ChoreCard
                          key={chore.id}
                          chore={chore}
                          activeUserId={state.activeDevice}
                          scheduleHint={hint}
                          onToggleChore={(id) => handleToggleChore(id)}
                          onToggleSubTask={handleToggleSubTask}
                          onDeleteChore={handleDeleteChore}
                        />
                      );
                    })}
                  </div>
                )}

                {/* Weekend Checklist */}
                <section aria-labelledby="weekend-heading" className="space-y-3 pt-2">
                  <div className="flex items-baseline justify-between gap-2 border-b border-[#E5E8E4] pb-3 dark:border-[#232B27]">
                    <h2
                      id="weekend-heading"
                      className="text-base font-bold tracking-tight text-[#141A18] dark:text-[#ECF0EE]"
                    >
                      Weekend Checklist
                    </h2>
                    <span className="text-xs text-[#5A6560] dark:text-[#98A49E]">
                      {weekendWindow.label}
                    </span>
                  </div>

                  {filteredWeekend.length === 0 ? (
                    <div className="rounded-2xl border border-[#E5E8E4] bg-white px-6 py-8 text-center dark:border-[#262E2A] dark:bg-[#171C1A]">
                      <p className="text-sm font-medium text-[#525E58] dark:text-[#A4B0AA]">
                        No weekend tasks match this filter.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredWeekend.map((chore) => (
                        <ChoreCard
                          key={chore.id}
                          chore={chore}
                          activeUserId={state.activeDevice}
                          scheduleHint="Weekend · Sat–Sun"
                          onToggleChore={(id) => handleToggleChore(id)}
                          onToggleSubTask={handleToggleSubTask}
                          onDeleteChore={handleDeleteChore}
                        />
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Right 4 Columns: Progress Rings + Laundry Pipeline */}
              <div className="space-y-6 lg:col-span-4">
                <section
                  aria-label="Household progress overview"
                  className="rounded-3xl border border-[#E5E8E4] bg-white p-5 dark:border-[#262E2A] dark:bg-[#171C1A]"
                >
                  <h2 className="text-base font-bold tracking-tight text-[#141A18] dark:text-[#ECF0EE]">
                    Progress Overview
                  </h2>
                  <div className="mt-4 grid grid-cols-2 gap-4">
                    <div className="flex flex-col items-center text-center">
                      <ProgressRing
                        completed={dailyDoneCount}
                        total={dailyChores.length}
                        label="Daily chores progress"
                      />
                      <span className="mt-2.5 text-xs font-semibold text-[#141A18] dark:text-[#ECF0EE]">
                        Daily
                      </span>
                      <span className="text-[11px] text-[#5A6560] dark:text-[#98A49E] tabular-nums">
                        {dailyDoneCount} of {dailyChores.length} done
                      </span>
                    </div>

                    <div className="flex flex-col items-center text-center">
                      <ProgressRing
                        completed={weekendDoneCount}
                        total={weekendChores.length}
                        label="Weekend chores progress"
                      />
                      <span className="mt-2.5 text-xs font-semibold text-[#141A18] dark:text-[#ECF0EE]">
                        Weekend
                      </span>
                      <span className="text-[11px] text-[#5A6560] dark:text-[#98A49E] tabular-nums">
                        {weekendDoneCount} of {weekendChores.length} done
                      </span>
                    </div>
                  </div>
                </section>

                <LaundryPipelineCard
                  batches={laundryBatches}
                  activeUserId={state.activeDevice}
                  onToggleStage={handleToggleSubTask}
                  onAddBatch={() => openAddModal('PIPELINE')}
                  onDeleteBatch={handleDeleteChore}
                />
              </div>
            </div>
          </div>
        )}

        {view === 'sync_lab' && (
          <SyncLabView
            state={state}
            effectiveNowMs={effectiveNowMs}
            onToggleDeviceOnline={handleToggleDeviceOnline}
            onToggleDeviceChore={(uid, cid) => handleToggleChore(cid, uid)}
            onRunConflictDemo={handleRunConflictDemo}
            onSyncAll={handleManualSync}
          />
        )}

        {view === 'household' && (
          <HouseholdView
            state={state}
            effectiveNowMs={effectiveNowMs}
            isDark={isDark}
            onToggleTheme={() => setIsDark((d) => !d)}
            onRegenerateInviteCode={handleRegenerateInviteCode}
            onJoinInviteCode={handleJoinInviteCode}
            onAdvanceDay={handleAdvanceDay}
            onResetClock={handleResetClock}
            onResetAllData={handleResetAllData}
          />
        )}

        {view === 'drive' && (
          <GoogleDriveView
            isCheckingAuth={isCheckingAuth}
            needsAuth={needsAuth}
            isSigningIn={isSigningInGoogle}
            authNotice={authNotice}
            user={googleUser}
            token={driveToken}
            householdState={state}
            onSignIn={handleGoogleSignIn}
            onSignOut={handleGoogleSignOut}
            onAuthExpired={handleDriveAuthExpired}
            onRestoreState={(restored) => setState(restored)}
            onNotify={showToast}
          />
        )}

        {view === 'android_code' && <AndroidCodeView />}
      </main>

      {/* Mobile Bottom Tab Bar (56px height -> within 15% mobile sticky cap with 56px header) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 grid h-14 grid-cols-5 border-t border-[#E5E8E4] bg-white/95 backdrop-blur-md md:hidden dark:border-[#222926] dark:bg-[#121614]/95"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                active
                  ? 'text-[#1F6F5B] dark:text-[#6AD0B4]'
                  : 'text-[#5A6560] dark:text-[#98A49E]'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="truncate">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Add Chore / New Laundry Batch Modal */}
      <AddChoreModal
        key={`${addModalOpen}-${addDefaultRecurrence}`}
        open={addModalOpen}
        defaultRecurrence={addDefaultRecurrence}
        onClose={() => setAddModalOpen(false)}
        onCreate={handleCreateChore}
      />

      {/* Subtle Toast Notification */}
      {toast && (
        <button
          type="button"
          onClick={() => setToast(null)}
          role="status"
          aria-live="polite"
          className="animate-settle fixed bottom-[68px] left-1/2 z-40 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-xl bg-[#141A18] px-4 py-2 text-center text-xs font-medium text-white shadow-lg md:bottom-6 dark:bg-[#ECF0EE] dark:text-[#0F1211]"
        >
          {toast}
        </button>
      )}
    </div>
  );
}
