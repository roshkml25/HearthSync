package com.hearthsync.app.domain.engine

import com.hearthsync.app.data.local.entity.ActivityAction
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.ChoreLogEntity
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SyncStatus
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

data class RolloverResult(
    val updatedChores: List<ChoreEntity>,
    val archivedLogs: List<ChoreLogEntity>,
    val resetCount: Int
)

class ChoreScheduleEngine(
    private val zoneProvider: () -> ZoneId = { ZoneId.systemDefault() }
) {
    fun localDateFromUtc(utcMillis: Long): LocalDate =
        Instant.ofEpochMilli(utcMillis).atZone(zoneProvider()).toLocalDate()

    fun startOfLocalDayUtc(date: LocalDate): Long =
        date.atStartOfDay(zoneProvider()).toInstant().toEpochMilli()

    fun weekendCycleStartDate(nowMs: Long): LocalDate {
        val today = localDateFromUtc(nowMs)
        return when (today.dayOfWeek) {
            DayOfWeek.SATURDAY -> today
            DayOfWeek.SUNDAY -> today.minusDays(1)
            else -> today.plusDays((DayOfWeek.SATURDAY.value - today.dayOfWeek.value).toLong())
        }
    }

    fun isWeekendActive(nowMs: Long): Boolean {
        val dow = localDateFromUtc(nowMs).dayOfWeek
        return dow == DayOfWeek.SATURDAY || dow == DayOfWeek.SUNDAY
    }

    fun isAlternateDayDue(chore: ChoreEntity, nowMs: Long): Boolean {
        val lastKey = chore.lastCompletedDateKey ?: return true
        val lastDate = runCatching { LocalDate.parse(lastKey) }.getOrNull() ?: return true
        val today = localDateFromUtc(nowMs)
        val days = ChronoUnit.DAYS.between(lastDate, today)
        return days <= 0L || days >= 2L
    }

    fun buildCycleIdentifier(chore: ChoreEntity, nowMs: Long): String {
        val today = localDateFromUtc(nowMs)
        return when (chore.recurrenceType) {
            RecurrenceType.DAILY -> "D-$today"
            RecurrenceType.ALTERNATE_DAY -> {
                val lastDate = chore.lastCompletedDateKey?.let {
                    runCatching { LocalDate.parse(it) }.getOrNull()
                }
                if (lastDate != null && ChronoUnit.DAYS.between(lastDate, today) <= 1L) {
                    "A-$lastDate"
                } else {
                    "A-$today"
                }
            }
            RecurrenceType.WEEKEND -> "W-${weekendCycleStartDate(nowMs)}"
            RecurrenceType.PIPELINE -> "P-${chore.id}"
        }
    }

    fun buildDocumentId(householdId: String, choreId: String, cycleId: String): String =
        "${householdId}_${choreId}_${cycleId}".replace(Regex("[^a-zA-Z0-9_-]"), "")

    fun computeRollover(chores: List<ChoreEntity>, nowMs: Long): RolloverResult {
        val today = localDateFromUtc(nowMs)
        val startOfTodayMs = startOfLocalDayUtc(today)
        val weekendStartMs = startOfLocalDayUtc(weekendCycleStartDate(nowMs))
        val weekendActive = isWeekendActive(nowMs)

        val updated = mutableListOf<ChoreEntity>()
        val logs = mutableListOf<ChoreLogEntity>()
        var resets = 0

        for (chore in chores) {
            if (chore.isDeleted || chore.recurrenceType == RecurrenceType.PIPELINE) continue

            val shouldResetDaily =
                chore.recurrenceType == RecurrenceType.DAILY && chore.lastResetTimestamp < startOfTodayMs
            val shouldResetWeekend =
                chore.recurrenceType == RecurrenceType.WEEKEND &&
                    weekendActive &&
                    chore.lastResetTimestamp < weekendStartMs
            val shouldResetAlt =
                chore.recurrenceType == RecurrenceType.ALTERNATE_DAY &&
                    chore.isCompleted &&
                    isAlternateDayDue(chore, nowMs) &&
                    chore.lastCompletedDateKey != today.toString()

            if (shouldResetDaily || shouldResetWeekend || shouldResetAlt) {
                if (chore.isCompleted && chore.completedAtTimestamp != null) {
                    val doneDateKey = localDateFromUtc(chore.completedAtTimestamp).toString()
                    logs += ChoreLogEntity(
                        id = "rollover_${chore.id}_${chore.lastResetTimestamp}",
                        choreId = chore.id,
                        title = chore.title,
                        category = chore.category,
                        recurrenceType = chore.recurrenceType,
                        action = ActivityAction.ROLLOVER_ARCHIVE.name,
                        detail = "Archived on cycle rollover",
                        dateKey = doneDateKey,
                        cycleIdentifier = buildCycleIdentifier(chore, chore.completedAtTimestamp),
                        completedByUserId = chore.completedByUserId ?: "unknown",
                        completedByName = chore.completedByName ?: "You",
                        completedAtTimestamp = chore.completedAtTimestamp,
                        archivedAtTimestamp = nowMs,
                        wasPendingUpload = chore.syncStatus == SyncStatus.PENDING_UPLOAD,
                        syncStatus = SyncStatus.PENDING_UPLOAD
                    )
                }
                updated += chore.copy(
                    isCompleted = false,
                    completedByUserId = null,
                    completedByName = null,
                    completedAtTimestamp = null,
                    lastResetTimestamp = if (shouldResetWeekend) weekendStartMs else startOfTodayMs,
                    lastUpdatedTimestamp = nowMs,
                    pendingUncheck = false,
                    syncStatus = SyncStatus.SYNCED,
                    subTasks = chore.subTasks.map {
                        it.copy(
                            isCompleted = false,
                            completedByUserId = null,
                            completedByName = null,
                            completedAtTimestamp = null
                        )
                    }
                )
                resets++
            }
        }

        return RolloverResult(updated, logs, resets)
    }
}
