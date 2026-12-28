package com.hearthsync.app.data.local.entity

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import kotlinx.serialization.Serializable

enum class RecurrenceType {
    DAILY,
    ALTERNATE_DAY,
    WEEKEND,
    PIPELINE
}

enum class SyncStatus {
    SYNCED,
    PENDING_UPLOAD
}

enum class ActivityAction {
    COMPLETED,
    UNCHECKED,
    SUBTASK_COMPLETED,
    SUBTASK_UNCHECKED,
    CREATED,
    EDITED,
    DELETED,
    ROLLOVER_ARCHIVE
}

@Serializable
data class SubTaskItem(
    val id: String = "",
    val title: String = "",
    val isCompleted: Boolean = false,
    val completedByUserId: String? = null,
    val completedByName: String? = null,
    val completedAtTimestamp: Long? = null
)

@Entity(
    tableName = "chores",
    indices = [
        Index(value = ["recurrenceType"]),
        Index(value = ["syncStatus"]),
        Index(value = ["isDeleted"])
    ]
)
data class ChoreEntity(
    @PrimaryKey val id: String = "",
    val title: String = "",
    val category: String = "Home",
    val description: String = "",
    val recurrenceType: RecurrenceType = RecurrenceType.DAILY,
    val subTasks: List<SubTaskItem> = emptyList(),
    val isCompleted: Boolean = false,
    val completedByUserId: String? = null,
    val completedByName: String? = null,
    val completedAtTimestamp: Long? = null,
    val lastResetTimestamp: Long = 0L,
    val lastUpdatedTimestamp: Long = 0L,
    val lastCompletedDateKey: String? = null,
    val batchLabel: String? = null,
    val isEodRequired: Boolean = false,
    val isCustom: Boolean = false,
    val isDeleted: Boolean = false,
    val pendingUncheck: Boolean = false,
    val syncStatus: SyncStatus = SyncStatus.SYNCED,
    /** Explicit weekday CSV for ALTERNATE_DAY chores (default: "SUN,TUE,THU,SAT"). */
    val scheduledDaysCsv: String = "SUN,TUE,THU,SAT"
)

/**
 * Per-date / per-cycle completion record stored in Room & Firestore.
 * - DAILY:         cycleKey = "D-2026-12-28"
 * - ALTERNATE_DAY: cycleKey = "A-2026-12-27"
 * - WEEKEND:       cycleKey = "W-2026-12-26" (shared by BOTH Saturday & Sunday!)
 * - PIPELINE:      cycleKey = "P-<choreId>"
 */
@Entity(
    tableName = "chore_completions",
    indices = [
        Index(value = ["choreId"]),
        Index(value = ["cycleKey"]),
        Index(value = ["completedDateKey"]),
        Index(value = ["syncStatus"])
    ]
)
data class ChoreCompletionEntity(
    @PrimaryKey val id: String = "",
    val choreId: String = "",
    val cycleKey: String = "",
    val completedDateKey: String = "",
    val isCompleted: Boolean = false,
    val completedByUserId: String? = null,
    val completedByName: String? = null,
    val completedAtTimestamp: Long? = null,
    val subTaskStates: List<SubTaskItem> = emptyList(),
    val lastUpdatedTimestamp: Long = 0L,
    val pendingUncheck: Boolean = false,
    val syncStatus: SyncStatus = SyncStatus.SYNCED
)

@Entity(
    tableName = "chore_logs",
    indices = [
        Index(value = ["dateKey"]),
        Index(value = ["choreId"])
    ]
)
data class ChoreLogEntity(
    @PrimaryKey val id: String = "",
    val choreId: String = "",
    val title: String = "",
    val category: String = "Home",
    val recurrenceType: RecurrenceType = RecurrenceType.DAILY,
    val action: String = ActivityAction.COMPLETED.name,
    val detail: String = "",
    val dateKey: String = "",
    val cycleIdentifier: String = "",
    val completedByUserId: String = "",
    val completedByName: String = "You",
    val completedAtTimestamp: Long = 0L,
    val archivedAtTimestamp: Long = 0L,
    val wasPendingUpload: Boolean = false,
    val syncStatus: SyncStatus = SyncStatus.PENDING_UPLOAD
)

data class HouseholdMember(
    val userId: String = "",
    val displayName: String = "Member",
    val deviceName: String = "Android phone",
    val androidVersion: String = "",
    val appVersion: String = "",
    val lastActiveAt: Long = 0L
)
