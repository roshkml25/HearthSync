export type RecurrenceType = 'DAILY' | 'ALTERNATE_DAY' | 'WEEKEND' | 'PIPELINE';

export type SyncStatus = 'SYNCED' | 'PENDING_UPLOAD';

export type UserId = 'user_a' | 'user_b';

export type AppView = 'today' | 'sync_lab' | 'household' | 'drive' | 'android_code';

export interface SubTask {
  id: string;
  title: string;
  isCompleted: boolean;
  completedByUserId: UserId | null;
  completedAtTimestamp: number | null;
}

export interface ChoreEntity {
  id: string;
  title: string;
  category: string;
  description: string;
  recurrenceType: RecurrenceType;
  subTasks: SubTask[];
  isCompleted: boolean;
  completedByUserId: UserId | null;
  completedAtTimestamp: number | null;
  lastResetTimestamp: number;
  lastUpdatedTimestamp: number;
  lastCompletedDateKey: string | null;
  syncStatus: SyncStatus;
  batchLabel?: string;
  isCustom?: boolean;
  isEodRequired?: boolean;
  pendingUncheck?: boolean;
}

export interface ChoreLogEntry {
  id: string;
  choreId: string;
  title: string;
  recurrenceType: RecurrenceType;
  cycleIdentifier: string;
  completedByUserId: UserId;
  completedAtTimestamp: number;
  archivedAtTimestamp: number;
  wasPendingUpload: boolean;
}

export interface ConflictResolutionEvent {
  id: string;
  documentId: string;
  choreId: string;
  choreTitle: string;
  cycleIdentifier: string;
  winnerUserId: UserId;
  winnerTimestamp: number;
  loserUserId: UserId;
  loserTimestamp: number;
  resolvedAtTimestamp: number;
  reason: string;
}

export interface RemoteChoreDocument {
  documentId: string;
  householdId: string;
  choreId: string;
  cycleIdentifier: string;
  chore: ChoreEntity;
  serverReceivedTimestamp: number;
}

export interface DeviceReplica {
  userId: UserId;
  label: string;
  displayName: string;
  isOnline: boolean;
  lastSyncedTimestamp: number | null;
  chores: ChoreEntity[];
}

export interface HouseholdProfile {
  householdId: string;
  inviteCode: string;
  householdName: string;
  pairedAtTimestamp: number;
  isPartnerPaired: boolean;
  createdByUserId: UserId;
}

export interface HouseholdAppState {
  profile: HouseholdProfile;
  activeDevice: UserId;
  deviceA: DeviceReplica;
  deviceB: DeviceReplica;
  cloudDocs: Record<string, RemoteChoreDocument>;
  archiveLogs: ChoreLogEntry[];
  conflictEvents: ConflictResolutionEvent[];
  simulatedNowOffsetMs: number;
  lastSyncMessage: string | null;
}
