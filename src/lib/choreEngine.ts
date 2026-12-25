import type {
  ChoreEntity,
  ChoreLogEntry,
  ConflictResolutionEvent,
  DeviceReplica,
  HouseholdAppState,
  RecurrenceType,
  RemoteChoreDocument,
  SubTask,
  UserId,
} from './choreTypes';

export const LAUNDRY_STAGES = [
  'Loading',
  'Drying',
  'Folding',
  'Giving for Iron',
  'Putting in Wardrobe',
] as const;

const INVITE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Safe date formatting helpers using UTC epoch millis -> local calendar date key */
export function toLocalDateKey(utcMs: number): string {
  const d = new Date(utcMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getStartOfLocalDay(utcMs: number): number {
  const d = new Date(utcMs);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function addLocalDays(utcMs: number, days: number): number {
  const d = new Date(utcMs);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

export function daysBetweenLocalDates(earlierDateKey: string, laterDateKey: string): number {
  const [y1, m1, d1] = earlierDateKey.split('-').map(Number);
  const [y2, m2, d2] = laterDateKey.split('-').map(Number);
  const a = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const b = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((b - a) / 86_400_000);
}

/**
 * Returns the Saturday 12:00 AM local start timestamp for the weekend window
 * associated with `utcMs`.
 * - Sat (6): today 00:00
 * - Sun (0): yesterday (Sat) 00:00
 * - Mon-Fri (1-5): upcoming Saturday 00:00
 */
export function getWeekendWindowStart(utcMs: number): {
  cycleStartMs: number;
  cycleEndMs: number;
  isWeekendActive: boolean;
  label: string;
} {
  const d = new Date(utcMs);
  d.setHours(0, 0, 0, 0);
  const dayOfWeek = d.getDay(); // 0=Sun, 6=Sat

  if (dayOfWeek === 6) {
    const end = new Date(d.getTime());
    end.setDate(end.getDate() + 1);
    end.setHours(23, 59, 59, 999);
    return {
      cycleStartMs: d.getTime(),
      cycleEndMs: end.getTime(),
      isWeekendActive: true,
      label: 'Due Sunday 11:59 PM',
    };
  }
  if (dayOfWeek === 0) {
    const sat = new Date(d.getTime());
    sat.setDate(sat.getDate() - 1);
    const end = new Date(d.getTime());
    end.setHours(23, 59, 59, 999);
    return {
      cycleStartMs: sat.getTime(),
      cycleEndMs: end.getTime(),
      isWeekendActive: true,
      label: 'Due tonight 11:59 PM',
    };
  }

  const daysUntilSaturday = 6 - dayOfWeek;
  const upcomingSat = new Date(d.getTime());
  upcomingSat.setDate(upcomingSat.getDate() + daysUntilSaturday);
  const sunEnd = new Date(upcomingSat.getTime());
  sunEnd.setDate(sunEnd.getDate() + 1);
  sunEnd.setHours(23, 59, 59, 999);
  return {
    cycleStartMs: upcomingSat.getTime(),
    cycleEndMs: sunEnd.getTime(),
    isWeekendActive: false,
    label: `Upcoming Sat ${upcomingSat.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`,
  };
}

/** Deterministic cycle identifier matching Firestore doc key spec: {householdId}_{choreId}_{cycleIdentifier} */
export function getCycleIdentifier(chore: ChoreEntity, nowMs: number): string {
  switch (chore.recurrenceType) {
    case 'DAILY':
      return `D-${toLocalDateKey(nowMs)}`;
    case 'ALTERNATE_DAY': {
      // Alternate-day cycle anchored to the active date when due, or last completion date
      const todayKey = toLocalDateKey(nowMs);
      if (chore.lastCompletedDateKey) {
        const diff = daysBetweenLocalDates(chore.lastCompletedDateKey, todayKey);
        if (diff <= 1) {
          return `A-${chore.lastCompletedDateKey}`;
        }
      }
      return `A-${todayKey}`;
    }
    case 'WEEKEND': {
      const window = getWeekendWindowStart(nowMs);
      return `W-${toLocalDateKey(window.cycleStartMs)}`;
    }
    case 'PIPELINE':
      return `P-${chore.id}`;
  }
}

export function buildFirestoreDocumentId(
  householdId: string,
  choreId: string,
  cycleIdentifier: string
): string {
  const safeHousehold = householdId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeChore = choreId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeCycle = cycleIdentifier.replace(/[^a-zA-Z0-9_-]/g, '');
  return `${safeHousehold}_${safeChore}_${safeCycle}`;
}

export interface AlternateDayStatus {
  isDueToday: boolean;
  nextDueDateKey: string;
  label: string;
  daysSinceLastDone: number | null;
}

export function getAlternateDayStatus(chore: ChoreEntity, nowMs: number): AlternateDayStatus {
  const todayKey = toLocalDateKey(nowMs);
  if (!chore.lastCompletedDateKey) {
    return {
      isDueToday: true,
      nextDueDateKey: todayKey,
      label: 'Due today · Every alternate day',
      daysSinceLastDone: null,
    };
  }

  const diff = daysBetweenLocalDates(chore.lastCompletedDateKey, todayKey);
  if (diff <= 0) {
    const nextKey = toLocalDateKey(addLocalDays(nowMs, 2));
    return {
      isDueToday: true, // Keep visible in Today's Priority as done today
      nextDueDateKey: nextKey,
      label: `Done today · Next due ${formatShortDate(nextKey)}`,
      daysSinceLastDone: 0,
    };
  }
  if (diff === 1) {
    const tomorrowKey = toLocalDateKey(addLocalDays(nowMs, 1));
    return {
      isDueToday: false,
      nextDueDateKey: tomorrowKey,
      label: 'Rest day · Next due tomorrow',
      daysSinceLastDone: 1,
    };
  }

  return {
    isDueToday: true,
    nextDueDateKey: todayKey,
    label: diff === 2 ? 'Due today · 48h cycle' : `Overdue by ${diff - 2}d · Due today`,
    daysSinceLastDone: diff,
  };
}

export function formatShortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function formatTimeFromUtc(utcMs: number | null): string {
  if (!utcMs || !Number.isFinite(utcMs)) return '';
  return new Date(utcMs).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatTimeWithSecondsFromUtc(utcMs: number | null): string {
  if (!utcMs || !Number.isFinite(utcMs)) return '';
  return new Date(utcMs).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function generateInviteCode(seed?: number): string {
  if (seed !== undefined) {
    let x = Math.abs(Math.floor(seed)) || 1337;
    let code = '';
    for (let i = 0; i < 6; i++) {
      x = (x * 1664525 + 1013904223) >>> 0;
      code += INVITE_CHARS[x % INVITE_CHARS.length];
    }
    return code;
  }
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += INVITE_CHARS[Math.floor(Math.random() * INVITE_CHARS.length)];
  }
  return code;
}

export function validateInviteCode(input: string): { valid: boolean; normalized: string; error?: string } {
  const normalized = input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalized.length !== 6) {
    return { valid: false, normalized, error: 'Enter a 6-character invite code.' };
  }
  return { valid: true, normalized };
}

export function validateNewChoreInput(title: string): { valid: boolean; cleanTitle: string; error?: string } {
  const cleanTitle = title.trim().replace(/\s+/g, ' ');
  if (!cleanTitle) {
    return { valid: false, cleanTitle, error: 'Chore name cannot be empty.' };
  }
  if (cleanTitle.length > 80) {
    return { valid: false, cleanTitle, error: 'Keep chore names under 80 characters.' };
  }
  return { valid: true, cleanTitle };
}

/** Deterministic deep clone */
function cloneChore(chore: ChoreEntity): ChoreEntity {
  return {
    ...chore,
    subTasks: chore.subTasks.map((s) => ({ ...s })),
  };
}

export function createLaundrySubTasks(prefix: string): SubTask[] {
  return LAUNDRY_STAGES.map((stage, idx) => ({
    id: `${prefix}_stage_${idx + 1}`,
    title: stage,
    isCompleted: false,
    completedByUserId: null,
    completedAtTimestamp: null,
  }));
}

export function createInitialChores(nowMs: number): ChoreEntity[] {
  const startOfDay = getStartOfLocalDay(nowMs);
  const twoDaysAgoKey = toLocalDateKey(addLocalDays(nowMs, -2));

  return [
    {
      id: 'vessel_wash_morning',
      title: 'Vessel Wash – Morning',
      category: 'Kitchen',
      description: 'Wash breakfast utensils, cooker vessels, and wipe the stove counter.',
      recurrenceType: 'DAILY',
      subTasks: [
        {
          id: 'vwm_sub_1',
          title: 'Morning vessels washed & racked',
          isCompleted: false,
          completedByUserId: null,
          completedAtTimestamp: null,
        },
      ],
      isCompleted: false,
      completedByUserId: null,
      completedAtTimestamp: null,
      lastResetTimestamp: startOfDay,
      lastUpdatedTimestamp: startOfDay,
      lastCompletedDateKey: null,
      syncStatus: 'SYNCED',
      isEodRequired: true,
    },
    {
      id: 'vessel_wash_evening',
      title: 'Vessel Wash – Evening',
      category: 'Kitchen',
      description: 'Clear dinner plates, pans, and tea cups before winding down.',
      recurrenceType: 'DAILY',
      subTasks: [
        {
          id: 'vwe_sub_1',
          title: 'Evening vessels washed & dried',
          isCompleted: false,
          completedByUserId: null,
          completedAtTimestamp: null,
        },
      ],
      isCompleted: false,
      completedByUserId: null,
      completedAtTimestamp: null,
      lastResetTimestamp: startOfDay,
      lastUpdatedTimestamp: startOfDay,
      lastCompletedDateKey: null,
      syncStatus: 'SYNCED',
      isEodRequired: true,
    },
    {
      id: 'eod_sink_check',
      title: 'EOD Sink Check',
      category: 'Kitchen',
      description: 'Confirm the kitchen sink is completely clean, empty, and wiped dry.',
      recurrenceType: 'DAILY',
      subTasks: [
        {
          id: 'eod_sub_1',
          title: 'Zero dishes left inside sink',
          isCompleted: false,
          completedByUserId: null,
          completedAtTimestamp: null,
        },
        {
          id: 'eod_sub_2',
          title: 'Drain catcher emptied & basin rinsed',
          isCompleted: false,
          completedByUserId: null,
          completedAtTimestamp: null,
        },
      ],
      isCompleted: false,
      completedByUserId: null,
      completedAtTimestamp: null,
      lastResetTimestamp: startOfDay,
      lastUpdatedTimestamp: startOfDay,
      lastCompletedDateKey: null,
      syncStatus: 'SYNCED',
      isEodRequired: true,
    },
    {
      id: 'sweeping_house',
      title: 'Sweeping the House',
      category: 'Floors',
      description: 'Sweep living room, bedrooms, kitchen corners, and entryway every alternate day.',
      recurrenceType: 'ALTERNATE_DAY',
      subTasks: [],
      isCompleted: false,
      completedByUserId: null,
      completedAtTimestamp: null,
      lastResetTimestamp: startOfDay,
      lastUpdatedTimestamp: startOfDay,
      lastCompletedDateKey: twoDaysAgoKey,
      syncStatus: 'SYNCED',
    },
    {
      id: 'clean_toilets_basins',
      title: 'Clean Toilets & Wash Basins',
      category: 'Bathrooms',
      description: 'Scrub bowls, disinfect seats, wipe mirrors, and rinse wash basins.',
      recurrenceType: 'WEEKEND',
      subTasks: [],
      isCompleted: false,
      completedByUserId: null,
      completedAtTimestamp: null,
      lastResetTimestamp: startOfDay,
      lastUpdatedTimestamp: startOfDay,
      lastCompletedDateKey: null,
      syncStatus: 'SYNCED',
    },
    {
      id: 'dusting',
      title: 'Dusting',
      category: 'Living Space',
      description: 'Wipe high-dust surfaces before mopping floors.',
      recurrenceType: 'WEEKEND',
      subTasks: [
        {
          id: 'dust_fans',
          title: 'Ceiling / table fans',
          isCompleted: false,
          completedByUserId: null,
          completedAtTimestamp: null,
        },
        {
          id: 'dust_computer',
          title: 'Computer / monitor',
          isCompleted: false,
          completedByUserId: null,
          completedAtTimestamp: null,
        },
        {
          id: 'dust_speakers',
          title: 'Speakers',
          isCompleted: false,
          completedByUserId: null,
          completedAtTimestamp: null,
        },
        {
          id: 'dust_surfaces',
          title: 'General surfaces & shelves',
          isCompleted: false,
          completedByUserId: null,
          completedAtTimestamp: null,
        },
      ],
      isCompleted: false,
      completedByUserId: null,
      completedAtTimestamp: null,
      lastResetTimestamp: startOfDay,
      lastUpdatedTimestamp: startOfDay,
      lastCompletedDateKey: null,
      syncStatus: 'SYNCED',
    },
    {
      id: 'mopping_house',
      title: 'Mopping the House',
      category: 'Floors',
      description: 'Wet-mop all rooms after sweeping and dusting are done.',
      recurrenceType: 'WEEKEND',
      subTasks: [],
      isCompleted: false,
      completedByUserId: null,
      completedAtTimestamp: null,
      lastResetTimestamp: startOfDay,
      lastUpdatedTimestamp: startOfDay,
      lastCompletedDateKey: null,
      syncStatus: 'SYNCED',
    },
    {
      id: 'laundry_batch_1',
      title: 'Clothes Management',
      category: 'Laundry',
      description: 'Progressive 5-stage laundry workflow from wash load to wardrobe.',
      recurrenceType: 'PIPELINE',
      batchLabel: 'Batch 1 · Everyday Wear',
      subTasks: createLaundrySubTasks('laundry_batch_1').map((stage, idx) => ({
        ...stage,
        isCompleted: idx < 2,
        completedByUserId: idx < 2 ? 'user_b' : null,
        completedAtTimestamp: idx < 2 ? startOfDay + 9 * 3_600_000 + idx * 1_800_000 : null,
      })),
      isCompleted: false,
      completedByUserId: null,
      completedAtTimestamp: null,
      lastResetTimestamp: startOfDay,
      lastUpdatedTimestamp: startOfDay + 9.5 * 3_600_000,
      lastCompletedDateKey: null,
      syncStatus: 'SYNCED',
    },
  ];
}

export function createInitialHouseholdState(nowMs: number = Date.now()): HouseholdAppState {
  const householdId = 'hh_hearth_main';
  const baseChores = createInitialChores(nowMs);
  const cloudDocs: Record<string, RemoteChoreDocument> = {};

  for (const chore of baseChores) {
    const cycleId = getCycleIdentifier(chore, nowMs);
    const docId = buildFirestoreDocumentId(householdId, chore.id, cycleId);
    cloudDocs[docId] = {
      documentId: docId,
      householdId,
      choreId: chore.id,
      cycleIdentifier: cycleId,
      chore: cloneChore(chore),
      serverReceivedTimestamp: nowMs,
    };
  }

  return {
    profile: {
      householdId,
      inviteCode: 'H7K4MP',
      householdName: 'Our Home',
      pairedAtTimestamp: nowMs - 86_400_000 * 6,
      isPartnerPaired: true,
      createdByUserId: 'user_a',
    },
    activeDevice: 'user_a',
    deviceA: {
      userId: 'user_a',
      label: 'Phone A',
      displayName: 'You',
      isOnline: true,
      lastSyncedTimestamp: nowMs,
      chores: baseChores.map(cloneChore),
    },
    deviceB: {
      userId: 'user_b',
      label: 'Phone B',
      displayName: 'Partner',
      isOnline: true,
      lastSyncedTimestamp: nowMs,
      chores: baseChores.map(cloneChore),
    },
    cloudDocs,
    archiveLogs: [],
    conflictEvents: [],
    simulatedNowOffsetMs: 0,
    lastSyncMessage: null,
  };
}

/**
 * Toggle a chore complete/incomplete locally (Local-First Room write).
 * Marks syncStatus = PENDING_UPLOAD immediately so UI responds in <50ms.
 */
export function toggleChoreLocal(
  chore: ChoreEntity,
  userId: UserId,
  eventTimestampMs: number
): ChoreEntity {
  const nextCompleted = !chore.isCompleted;
  const dateKey = toLocalDateKey(eventTimestampMs);

  const nextSubTasks = chore.subTasks.map((sub) => ({
    ...sub,
    isCompleted: nextCompleted,
    completedByUserId: nextCompleted ? userId : null,
    completedAtTimestamp: nextCompleted ? eventTimestampMs : null,
  }));

  return {
    ...chore,
    isCompleted: nextCompleted,
    completedByUserId: nextCompleted ? userId : null,
    completedAtTimestamp: nextCompleted ? eventTimestampMs : null,
    lastUpdatedTimestamp: eventTimestampMs,
    lastCompletedDateKey:
      chore.recurrenceType === 'ALTERNATE_DAY'
        ? nextCompleted
          ? dateKey
          : chore.lastCompletedDateKey === dateKey
            ? null
            : chore.lastCompletedDateKey
        : nextCompleted
          ? dateKey
          : null,
    subTasks: nextSubTasks,
    syncStatus: 'PENDING_UPLOAD',
    pendingUncheck: !nextCompleted,
  };
}

/**
 * Toggle a subtask or laundry pipeline stage.
 * For PIPELINE chores, checking stage N auto-completes stages 0..N-1 for smooth progressive flow.
 * Unchecking stage N clears stages N..end.
 */
export function toggleSubTaskLocal(
  chore: ChoreEntity,
  subTaskId: string,
  userId: UserId,
  eventTimestampMs: number
): ChoreEntity {
  const targetIndex = chore.subTasks.findIndex((s) => s.id === subTaskId);
  if (targetIndex === -1) return chore;

  const currentVal = chore.subTasks[targetIndex].isCompleted;
  const nextVal = !currentVal;

  const nextSubTasks = chore.subTasks.map((sub, idx) => {
    if (chore.recurrenceType === 'PIPELINE') {
      if (nextVal && idx <= targetIndex) {
        return sub.isCompleted
          ? sub
          : {
              ...sub,
              isCompleted: true,
              completedByUserId: userId,
              completedAtTimestamp: eventTimestampMs,
            };
      }
      if (!nextVal && idx >= targetIndex) {
        return {
          ...sub,
          isCompleted: false,
          completedByUserId: null,
          completedAtTimestamp: null,
        };
      }
      return sub;
    }

    if (sub.id !== subTaskId) return sub;
    return {
      ...sub,
      isCompleted: nextVal,
      completedByUserId: nextVal ? userId : null,
      completedAtTimestamp: nextVal ? eventTimestampMs : null,
    };
  });

  const allDone = nextSubTasks.length > 0 && nextSubTasks.every((s) => s.isCompleted);

  return {
    ...chore,
    subTasks: nextSubTasks,
    isCompleted: allDone,
    completedByUserId: allDone ? userId : null,
    completedAtTimestamp: allDone ? eventTimestampMs : null,
    lastUpdatedTimestamp: eventTimestampMs,
    lastCompletedDateKey: allDone ? toLocalDateKey(eventTimestampMs) : null,
    syncStatus: 'PENDING_UPLOAD',
    pendingUncheck: !allDone,
  };
}

/**
 * Deterministic "Earlier Timestamp Wins" Conflict Resolution Engine.
 * Mirrors the exact Firestore transaction merge logic in Kotlin.
 */
export function resolveChoreConflict(
  householdId: string,
  cycleIdentifier: string,
  localChore: ChoreEntity,
  remoteChore: ChoreEntity,
  resolvedAtMs: number
): { winner: ChoreEntity; conflict: ConflictResolutionEvent | null } {
  // Case 1: Both completed -> STRICTLY EARLIER completedAtTimestamp wins!
  if (localChore.isCompleted && remoteChore.isCompleted) {
    const localTs = localChore.completedAtTimestamp ?? Number.MAX_SAFE_INTEGER;
    const remoteTs = remoteChore.completedAtTimestamp ?? Number.MAX_SAFE_INTEGER;

    if (localTs === remoteTs && localChore.completedByUserId === remoteChore.completedByUserId) {
      return {
        winner: { ...cloneChore(localChore), syncStatus: 'SYNCED', pendingUncheck: false },
        conflict: null,
      };
    }

    let chosen = localChore;
    let loser = remoteChore;
    if (remoteTs < localTs) {
      chosen = remoteChore;
      loser = localChore;
    } else if (remoteTs === localTs) {
      // Deterministic tie-breaker so both devices converge identically
      const localUser = localChore.completedByUserId ?? 'user_z';
      const remoteUser = remoteChore.completedByUserId ?? 'user_z';
      if (remoteUser < localUser) {
        chosen = remoteChore;
        loser = localChore;
      }
    }

    const docId = buildFirestoreDocumentId(householdId, chosen.id, cycleIdentifier);
    const conflict: ConflictResolutionEvent = {
      id: `cf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      documentId: docId,
      choreId: chosen.id,
      choreTitle: chosen.batchLabel ? `${chosen.title} (${chosen.batchLabel})` : chosen.title,
      cycleIdentifier,
      winnerUserId: chosen.completedByUserId ?? 'user_a',
      winnerTimestamp: chosen.completedAtTimestamp ?? resolvedAtMs,
      loserUserId: loser.completedByUserId ?? 'user_b',
      loserTimestamp: loser.completedAtTimestamp ?? resolvedAtMs,
      resolvedAtTimestamp: resolvedAtMs,
      reason:
        remoteTs === localTs
          ? 'Exact timestamp tie resolved deterministically by user ID.'
          : 'Earlier UTC completion timestamp strictly won offline conflict.',
    };

    return {
      winner: { ...cloneChore(chosen), syncStatus: 'SYNCED', pendingUncheck: false },
      conflict,
    };
  }

  // Case 2: One completed, one incomplete
  if (localChore.isCompleted !== remoteChore.isCompleted) {
    const completed = localChore.isCompleted ? localChore : remoteChore;
    const incomplete = localChore.isCompleted ? remoteChore : localChore;

    // Only let an explicit uncheck override if it happened AFTER the completion
    if (
      incomplete.pendingUncheck &&
      incomplete.lastUpdatedTimestamp > (completed.completedAtTimestamp ?? 0)
    ) {
      return {
        winner: { ...cloneChore(incomplete), syncStatus: 'SYNCED' },
        conflict: null,
      };
    }

    return {
      winner: { ...cloneChore(completed), syncStatus: 'SYNCED', pendingUncheck: false },
      conflict: null,
    };
  }

  // Case 3: Both incomplete -> merge subTasks with earliest completion per subtask
  const mergedSubTasks: SubTask[] = [];
  const subIds = new Set<string>([
    ...localChore.subTasks.map((s) => s.id),
    ...remoteChore.subTasks.map((s) => s.id),
  ]);

  let conflict: ConflictResolutionEvent | null = null;
  for (const sid of subIds) {
    const a = localChore.subTasks.find((s) => s.id === sid);
    const b = remoteChore.subTasks.find((s) => s.id === sid);
    if (a && !b) {
      mergedSubTasks.push({ ...a });
    } else if (!a && b) {
      mergedSubTasks.push({ ...b });
    } else if (a && b) {
      if (a.isCompleted && b.isCompleted) {
        const aTs = a.completedAtTimestamp ?? Number.MAX_SAFE_INTEGER;
        const bTs = b.completedAtTimestamp ?? Number.MAX_SAFE_INTEGER;
        const winnerSub =
          aTs < bTs || (aTs === bTs && (a.completedByUserId ?? '') <= (b.completedByUserId ?? ''))
            ? a
            : b;
        const loserSub = winnerSub === a ? b : a;
        if (aTs !== bTs || a.completedByUserId !== b.completedByUserId) {
          const docId = buildFirestoreDocumentId(householdId, localChore.id, cycleIdentifier);
          conflict = {
            id: `cf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            documentId: docId,
            choreId: localChore.id,
            choreTitle: `${localChore.title} · ${a.title}`,
            cycleIdentifier,
            winnerUserId: winnerSub.completedByUserId ?? 'user_a',
            winnerTimestamp: winnerSub.completedAtTimestamp ?? resolvedAtMs,
            loserUserId: loserSub.completedByUserId ?? 'user_b',
            loserTimestamp: loserSub.completedAtTimestamp ?? resolvedAtMs,
            resolvedAtTimestamp: resolvedAtMs,
            reason: 'Earlier subtask completion timestamp strictly won offline conflict.',
          };
        }
        mergedSubTasks.push({ ...winnerSub });
      } else if (a.isCompleted !== b.isCompleted) {
        // Prefer whichever record was updated more recently for subtask uncheck vs check
        const completedSub = a.isCompleted ? a : b;
        const incompleteSub = a.isCompleted ? b : a;
        const incompleteChore = a.isCompleted ? remoteChore : localChore;
        if (
          incompleteChore.pendingUncheck &&
          incompleteChore.lastUpdatedTimestamp > (completedSub.completedAtTimestamp ?? 0)
        ) {
          mergedSubTasks.push({ ...incompleteSub });
        } else {
          mergedSubTasks.push({ ...completedSub });
        }
      } else {
        mergedSubTasks.push({ ...a });
      }
    }
  }

  const base =
    localChore.lastUpdatedTimestamp >= remoteChore.lastUpdatedTimestamp ? localChore : remoteChore;

  return {
    winner: {
      ...cloneChore(base),
      subTasks: mergedSubTasks,
      isCompleted: mergedSubTasks.length > 0 && mergedSubTasks.every((s) => s.isCompleted),
      syncStatus: 'SYNCED',
      pendingUncheck: false,
    },
    conflict,
  };
}

/**
 * Push all PENDING_UPLOAD items from online devices to cloudDocs using Earlier Timestamp Wins,
 * then pull converged cloudDocs back into online devices.
 */
export function synchronizeHousehold(
  state: HouseholdAppState,
  nowMs: number
): HouseholdAppState {
  const householdId = state.profile.householdId;
  const nextCloud: Record<string, RemoteChoreDocument> = {};
  for (const [key, doc] of Object.entries(state.cloudDocs)) {
    nextCloud[key] = { ...doc, chore: cloneChore(doc.chore) };
  }

  const newConflicts: ConflictResolutionEvent[] = [];
  let pushedCount = 0;

  const onlineDevices: DeviceReplica[] = [];
  if (state.deviceA.isOnline) onlineDevices.push(state.deviceA);
  if (state.deviceB.isOnline) onlineDevices.push(state.deviceB);

  if (onlineDevices.length === 0) {
    return {
      ...state,
      lastSyncMessage: 'Both devices are offline — changes remain queued locally.',
    };
  }

  // Phase 1: Push PENDING_UPLOAD records from every online device into cloudDocs
  for (const device of onlineDevices) {
    for (const localChore of device.chores) {
      if (localChore.syncStatus !== 'PENDING_UPLOAD') continue;
      pushedCount++;
      const cycleId = getCycleIdentifier(localChore, nowMs);
      const docId = buildFirestoreDocumentId(householdId, localChore.id, cycleId);
      const existingRemote = nextCloud[docId]?.chore;

      if (!existingRemote) {
        nextCloud[docId] = {
          documentId: docId,
          householdId,
          choreId: localChore.id,
          cycleIdentifier: cycleId,
          chore: { ...cloneChore(localChore), syncStatus: 'SYNCED' },
          serverReceivedTimestamp: nowMs,
        };
      } else {
        const { winner, conflict } = resolveChoreConflict(
          householdId,
          cycleId,
          localChore,
          existingRemote,
          nowMs
        );
        if (conflict) {
          newConflicts.push(conflict);
        }
        nextCloud[docId] = {
          documentId: docId,
          householdId,
          choreId: localChore.id,
          cycleIdentifier: cycleId,
          chore: winner,
          serverReceivedTimestamp: nowMs,
        };
      }
    }
  }

  // Phase 2: Pull latest cloudDocs down to every online device (merging any new chores/batches)
  const applyCloudToDevice = (device: DeviceReplica): DeviceReplica => {
    if (!device.isOnline) return device;

    const mergedById = new Map<string, ChoreEntity>();
    for (const c of device.chores) {
      mergedById.set(c.id, cloneChore(c));
    }

    for (const doc of Object.values(nextCloud)) {
      if (doc.householdId !== householdId) continue;
      const expectedCycle = getCycleIdentifier(doc.chore, nowMs);
      if (doc.cycleIdentifier !== expectedCycle) continue;

      const local = mergedById.get(doc.chore.id);
      if (!local) {
        mergedById.set(doc.chore.id, { ...cloneChore(doc.chore), syncStatus: 'SYNCED' });
      } else if (local.syncStatus === 'SYNCED') {
        mergedById.set(doc.chore.id, { ...cloneChore(doc.chore), syncStatus: 'SYNCED' });
      } else {
        const { winner } = resolveChoreConflict(
          householdId,
          doc.cycleIdentifier,
          local,
          doc.chore,
          nowMs
        );
        mergedById.set(doc.chore.id, winner);
      }
    }

    return {
      ...device,
      lastSyncedTimestamp: nowMs,
      chores: Array.from(mergedById.values()),
    };
  };

  const nextDeviceA = applyCloudToDevice(state.deviceA);
  const nextDeviceB = applyCloudToDevice(state.deviceB);

  const summary =
    newConflicts.length > 0
      ? `Synced ${pushedCount} update${pushedCount === 1 ? '' : 's'} · ${newConflicts.length} conflict${newConflicts.length === 1 ? '' : 's'} resolved (earlier timestamp won).`
      : pushedCount > 0
        ? `Synced ${pushedCount} update${pushedCount === 1 ? '' : 's'} across online devices.`
        : 'All online devices are up to date.';

  return {
    ...state,
    deviceA: nextDeviceA,
    deviceB: nextDeviceB,
    cloudDocs: nextCloud,
    conflictEvents: [...newConflicts, ...state.conflictEvents].slice(0, 25),
    lastSyncMessage: summary,
  };
}

/**
 * Safe Midnight / Weekend Rollover Engine.
 * Archives completed tasks cleanly WITHOUT deleting un-synced PENDING_UPLOAD logs.
 */
export function performRolloverCheck(
  chores: ChoreEntity[],
  nowMs: number
): { chores: ChoreEntity[]; archived: ChoreLogEntry[]; resetCount: number } {
  const startOfToday = getStartOfLocalDay(nowMs);
  const weekendWindow = getWeekendWindowStart(nowMs);
  const archived: ChoreLogEntry[] = [];
  let resetCount = 0;

  const updated = chores.map((chore) => {
    // Pipeline laundry batches stay active until user finishes them
    if (chore.recurrenceType === 'PIPELINE') {
      return chore;
    }

    // DAILY rollover: if lastResetTimestamp < startOfToday
    if (chore.recurrenceType === 'DAILY' && chore.lastResetTimestamp < startOfToday) {
      if (chore.isCompleted && chore.completedByUserId && chore.completedAtTimestamp) {
        archived.push({
          id: `log_${chore.id}_${chore.lastResetTimestamp}`,
          choreId: chore.id,
          title: chore.title,
          recurrenceType: chore.recurrenceType,
          cycleIdentifier: `D-${toLocalDateKey(chore.lastResetTimestamp)}`,
          completedByUserId: chore.completedByUserId,
          completedAtTimestamp: chore.completedAtTimestamp,
          archivedAtTimestamp: nowMs,
          wasPendingUpload: chore.syncStatus === 'PENDING_UPLOAD',
        });
      }
      resetCount++;
      return {
        ...chore,
        isCompleted: false,
        completedByUserId: null,
        completedAtTimestamp: null,
        lastResetTimestamp: startOfToday,
        lastUpdatedTimestamp: nowMs,
        pendingUncheck: false,
        syncStatus: 'SYNCED' as const,
        subTasks: chore.subTasks.map((s) => ({
          ...s,
          isCompleted: false,
          completedByUserId: null,
          completedAtTimestamp: null,
        })),
      };
    }

    // WEEKEND rollover: resets every Saturday 12:00 AM
    if (
      chore.recurrenceType === 'WEEKEND' &&
      weekendWindow.isWeekendActive &&
      chore.lastResetTimestamp < weekendWindow.cycleStartMs
    ) {
      if (chore.isCompleted && chore.completedByUserId && chore.completedAtTimestamp) {
        archived.push({
          id: `log_${chore.id}_${chore.lastResetTimestamp}`,
          choreId: chore.id,
          title: chore.title,
          recurrenceType: chore.recurrenceType,
          cycleIdentifier: `W-${toLocalDateKey(chore.lastResetTimestamp)}`,
          completedByUserId: chore.completedByUserId,
          completedAtTimestamp: chore.completedAtTimestamp,
          archivedAtTimestamp: nowMs,
          wasPendingUpload: chore.syncStatus === 'PENDING_UPLOAD',
        });
      }
      resetCount++;
      return {
        ...chore,
        isCompleted: false,
        completedByUserId: null,
        completedAtTimestamp: null,
        lastResetTimestamp: weekendWindow.cycleStartMs,
        lastUpdatedTimestamp: nowMs,
        pendingUncheck: false,
        syncStatus: 'SYNCED' as const,
        subTasks: chore.subTasks.map((s) => ({
          ...s,
          isCompleted: false,
          completedByUserId: null,
          completedAtTimestamp: null,
        })),
      };
    }

    // ALTERNATE_DAY rollover: reset visual checkbox if it's a new due day (>= 2 days since last completion)
    if (
      chore.recurrenceType === 'ALTERNATE_DAY' &&
      chore.isCompleted &&
      chore.lastCompletedDateKey
    ) {
      const diff = daysBetweenLocalDates(chore.lastCompletedDateKey, toLocalDateKey(nowMs));
      if (diff >= 2) {
        archived.push({
          id: `log_${chore.id}_${chore.lastCompletedDateKey}`,
          choreId: chore.id,
          title: chore.title,
          recurrenceType: chore.recurrenceType,
          cycleIdentifier: `A-${chore.lastCompletedDateKey}`,
          completedByUserId: chore.completedByUserId ?? 'user_a',
          completedAtTimestamp: chore.completedAtTimestamp ?? nowMs,
          archivedAtTimestamp: nowMs,
          wasPendingUpload: chore.syncStatus === 'PENDING_UPLOAD',
        });
        resetCount++;
        return {
          ...chore,
          isCompleted: false,
          completedByUserId: null,
          completedAtTimestamp: null,
          lastResetTimestamp: startOfToday,
          lastUpdatedTimestamp: nowMs,
          pendingUncheck: false,
          syncStatus: 'SYNCED' as const,
        };
      }
    }

    return chore;
  });

  return { chores: updated, archived, resetCount };
}

export function createCustomChore(
  params: {
    title: string;
    category: string;
    description: string;
    recurrenceType: RecurrenceType;
    subTaskTitles?: string[];
    batchLabel?: string;
  },
  nowMs: number
): ChoreEntity {
  const startOfDay = getStartOfLocalDay(nowMs);
  const slug = params.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 28);
  const uniqueSuffix = Math.random().toString(36).slice(2, 6);
  const id = `${params.recurrenceType === 'PIPELINE' ? 'laundry' : 'custom'}_${slug || 'chore'}_${uniqueSuffix}`;

  const subTasks: SubTask[] =
    params.recurrenceType === 'PIPELINE'
      ? createLaundrySubTasks(id)
      : (params.subTaskTitles ?? [])
          .map((t) => t.trim())
          .filter(Boolean)
          .map((title, idx) => ({
            id: `${id}_sub_${idx + 1}`,
            title,
            isCompleted: false,
            completedByUserId: null,
            completedAtTimestamp: null,
          }));

  return {
    id,
    title: params.title.trim(),
    category: params.category.trim() || 'Home',
    description: params.description.trim(),
    recurrenceType: params.recurrenceType,
    subTasks,
    isCompleted: false,
    completedByUserId: null,
    completedAtTimestamp: null,
    lastResetTimestamp: startOfDay,
    lastUpdatedTimestamp: nowMs,
    lastCompletedDateKey: null,
    syncStatus: 'PENDING_UPLOAD',
    batchLabel: params.batchLabel,
    isCustom: true,
  };
}

export function safeParseHouseholdState(raw: string | null): HouseholdAppState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as HouseholdAppState;
    if (
      !parsed ||
      !parsed.profile ||
      !parsed.deviceA ||
      !Array.isArray(parsed.deviceA.chores) ||
      !parsed.deviceB ||
      !Array.isArray(parsed.deviceB.chores)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getDeviceReplica(state: HouseholdAppState, userId: UserId): DeviceReplica {
  return userId === 'user_a' ? state.deviceA : state.deviceB;
}

export function getPendingUploadCount(device: DeviceReplica): number {
  return device.chores.filter((c) => c.syncStatus === 'PENDING_UPLOAD').length;
}
