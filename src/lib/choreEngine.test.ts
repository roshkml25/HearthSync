import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFirestoreDocumentId,
  createInitialHouseholdState,
  getAlternateDayStatus,
  getCycleIdentifier,
  getWeekendWindowStart,
  performRolloverCheck,
  resolveChoreConflict,
  safeParseHouseholdState,
  synchronizeHousehold,
  toggleChoreLocal,
  toggleSubTaskLocal,
  validateInviteCode,
  validateNewChoreInput,
} from './choreEngine';

const BASE_SATURDAY_MS = new Date(2026, 11, 26, 10, 0, 0, 0).getTime(); // Sat Dec 26 2026 10:00 AM local

test('Earlier timestamp strictly wins when both users complete same chore offline', () => {
  const state = createInitialHouseholdState(BASE_SATURDAY_MS);
  const baseChore = state.deviceA.chores.find((c) => c.id === 'vessel_wash_morning')!;

  const timeA = new Date(2026, 11, 26, 10, 5, 12, 0).getTime(); // 10:05:12 AM
  const timeB = new Date(2026, 11, 26, 10, 8, 45, 0).getTime(); // 10:08:45 AM

  const localA = toggleChoreLocal(baseChore, 'user_a', timeA);
  const localB = toggleChoreLocal(baseChore, 'user_b', timeB);

  const cycleId = getCycleIdentifier(baseChore, BASE_SATURDAY_MS);
  const { winner, conflict } = resolveChoreConflict(
    state.profile.householdId,
    cycleId,
    localB,
    localA,
    timeB + 60_000
  );

  assert.equal(winner.isCompleted, true);
  assert.equal(winner.completedByUserId, 'user_a');
  assert.equal(winner.completedAtTimestamp, timeA);
  assert.equal(winner.syncStatus, 'SYNCED');
  assert.ok(conflict);
  assert.equal(conflict.winnerUserId, 'user_a');
  assert.equal(conflict.loserUserId, 'user_b');
});

test('Exact millisecond timestamp tie resolves deterministically by userId', () => {
  const state = createInitialHouseholdState(BASE_SATURDAY_MS);
  const baseChore = state.deviceA.chores.find((c) => c.id === 'eod_sink_check')!;
  const sameTs = BASE_SATURDAY_MS + 12_345;

  const a = toggleChoreLocal(baseChore, 'user_a', sameTs);
  const b = toggleChoreLocal(baseChore, 'user_b', sameTs);

  const res1 = resolveChoreConflict('hh1', 'D-2026-12-26', a, b, sameTs + 5000);
  const res2 = resolveChoreConflict('hh1', 'D-2026-12-26', b, a, sameTs + 5000);

  assert.equal(res1.winner.completedByUserId, res2.winner.completedByUserId);
  assert.equal(res1.winner.completedByUserId, 'user_a');
});

test('Dual-device offline sync converges both devices cleanly to earlier completer', () => {
  let state = createInitialHouseholdState(BASE_SATURDAY_MS);
  state.deviceA.isOnline = false;
  state.deviceB.isOnline = false;

  const t1 = new Date(2026, 11, 26, 10, 5, 12, 0).getTime();
  const t2 = new Date(2026, 11, 26, 10, 8, 45, 0).getTime();

  state.deviceB.chores = state.deviceB.chores.map((c) =>
    c.id === 'vessel_wash_morning' ? toggleChoreLocal(c, 'user_b', t2) : c
  );
  state.deviceA.chores = state.deviceA.chores.map((c) =>
    c.id === 'vessel_wash_morning' ? toggleChoreLocal(c, 'user_a', t1) : c
  );

  // While offline, both are PENDING_UPLOAD
  assert.equal(
    state.deviceA.chores.find((c) => c.id === 'vessel_wash_morning')!.syncStatus,
    'PENDING_UPLOAD'
  );
  assert.equal(
    state.deviceB.chores.find((c) => c.id === 'vessel_wash_morning')!.syncStatus,
    'PENDING_UPLOAD'
  );

  // Reconnect both phones and synchronize
  state.deviceA.isOnline = true;
  state.deviceB.isOnline = true;
  state = synchronizeHousehold(state, t2 + 10_000);

  const aFinal = state.deviceA.chores.find((c) => c.id === 'vessel_wash_morning')!;
  const bFinal = state.deviceB.chores.find((c) => c.id === 'vessel_wash_morning')!;

  assert.equal(aFinal.completedByUserId, 'user_a');
  assert.equal(bFinal.completedByUserId, 'user_a');
  assert.equal(aFinal.completedAtTimestamp, t1);
  assert.equal(bFinal.completedAtTimestamp, t1);
  assert.equal(aFinal.syncStatus, 'SYNCED');
  assert.equal(bFinal.syncStatus, 'SYNCED');
  assert.equal(state.conflictEvents.length, 1);
});

test('Alternate-day sweeping calculates 48-hour cycle accurately', () => {
  const state = createInitialHouseholdState(BASE_SATURDAY_MS);
  const sweeping = state.deviceA.chores.find((c) => c.id === 'sweeping_house')!;

  // Initially seeded 2 days ago -> due today
  assert.equal(getAlternateDayStatus(sweeping, BASE_SATURDAY_MS).isDueToday, true);

  // Mark done today
  const doneToday = toggleChoreLocal(sweeping, 'user_a', BASE_SATURDAY_MS);
  const statusToday = getAlternateDayStatus(doneToday, BASE_SATURDAY_MS);
  assert.equal(statusToday.daysSinceLastDone, 0);
  assert.equal(statusToday.isDueToday, true);

  // Next day (Sunday) -> rest day
  const tomorrowMs = BASE_SATURDAY_MS + 86_400_000;
  const statusTomorrow = getAlternateDayStatus(doneToday, tomorrowMs);
  assert.equal(statusTomorrow.daysSinceLastDone, 1);
  assert.equal(statusTomorrow.isDueToday, false);

  // 2 days later (Monday) -> due again
  const twoDaysLaterMs = BASE_SATURDAY_MS + 2 * 86_400_000;
  const statusDueAgain = getAlternateDayStatus(doneToday, twoDaysLaterMs);
  assert.equal(statusDueAgain.daysSinceLastDone, 2);
  assert.equal(statusDueAgain.isDueToday, true);
});

test('Weekend window identifies Saturday-Sunday active cycle', () => {
  const satWin = getWeekendWindowStart(new Date(2026, 11, 26, 8, 0).getTime());
  assert.equal(satWin.isWeekendActive, true);

  const sunWin = getWeekendWindowStart(new Date(2026, 11, 27, 21, 0).getTime());
  assert.equal(sunWin.isWeekendActive, true);
  assert.equal(satWin.cycleStartMs, sunWin.cycleStartMs);

  const wedWin = getWeekendWindowStart(new Date(2026, 11, 23, 12, 0).getTime());
  assert.equal(wedWin.isWeekendActive, false);
});

test('Midnight rollover archives completed daily chores and preserves pending flag in log', () => {
  const state = createInitialHouseholdState(BASE_SATURDAY_MS);
  const modified = state.deviceA.chores.map((c) =>
    c.id === 'vessel_wash_morning' ? toggleChoreLocal(c, 'user_a', BASE_SATURDAY_MS) : c
  );

  // Advance to Sunday 12:05 AM
  const nextMidnight = new Date(2026, 11, 27, 0, 5, 0, 0).getTime();
  const { chores, archived, resetCount } = performRolloverCheck(modified, nextMidnight);

  assert.ok(resetCount >= 1);
  const morning = chores.find((c) => c.id === 'vessel_wash_morning')!;
  assert.equal(morning.isCompleted, false);
  const archivedMorning = archived.find((l) => l.choreId === 'vessel_wash_morning');
  assert.ok(archivedMorning);
  assert.equal(archivedMorning.wasPendingUpload, true);

  // Laundry pipeline should NOT be reset by midnight rollover
  const laundry = chores.find((c) => c.id === 'laundry_batch_1')!;
  assert.equal(laundry.subTasks.filter((s) => s.isCompleted).length, 2);
});

test('Laundry pipeline stages progress sequentially and complete batch at stage 5', () => {
  const state = createInitialHouseholdState(BASE_SATURDAY_MS);
  const laundry = state.deviceA.chores.find((c) => c.id === 'laundry_batch_1')!;
  assert.equal(laundry.subTasks.length, 5);

  const stage5Id = laundry.subTasks[4].id;
  const completedBatch = toggleSubTaskLocal(laundry, stage5Id, 'user_a', BASE_SATURDAY_MS + 5000);
  assert.equal(completedBatch.isCompleted, true);
  assert.equal(completedBatch.subTasks.every((s) => s.isCompleted), true);
  assert.equal(completedBatch.syncStatus, 'PENDING_UPLOAD');

  // Unchecking stage 3 clears stages 3, 4, and 5
  const stage3Id = laundry.subTasks[2].id;
  const reverted = toggleSubTaskLocal(completedBatch, stage3Id, 'user_b', BASE_SATURDAY_MS + 9000);
  assert.equal(reverted.isCompleted, false);
  assert.equal(reverted.subTasks.filter((s) => s.isCompleted).length, 2);
});

test('Deterministic Firestore document ID and input validation helpers', () => {
  assert.equal(
    buildFirestoreDocumentId('hh_123', 'vessel_wash_morning', 'D-2026-12-26'),
    'hh_123_vessel_wash_morning_D-2026-12-26'
  );
  assert.equal(validateNewChoreInput('   ').valid, false);
  assert.equal(validateNewChoreInput('  Water Balcony Plants  ').cleanTitle, 'Water Balcony Plants');
  assert.equal(validateInviteCode('h7k 4mp').normalized, 'H7K4MP');
  assert.equal(validateInviteCode('123').valid, false);
  assert.equal(safeParseHouseholdState('{broken json'), null);
});
