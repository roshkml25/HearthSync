package com.hearthsync.app.domain.engine

import com.hearthsync.app.data.local.entity.ChoreCompletionEntity
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SubTaskItem
import com.hearthsync.app.data.local.entity.SyncStatus
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** UI-ready projection of a chore template merged with its completion record for a selected date. */
data class ResolvedChoreItem(
    val chore: ChoreEntity,
    val cycleKey: String,
    val completionId: String,
    val selectedDate: LocalDate,
    val isScheduledOnDate: Boolean,
    val nextScheduledDate: LocalDate?,
    val isCompleted: Boolean,
    val completedDateKey: String?,
    val completedByUserId: String?,
    val completedByName: String?,
    val completedAtTimestamp: Long?,
    val subTasks: List<SubTaskItem>,
    val syncStatus: SyncStatus
) {
    val id: String get() = chore.id
    val title: String get() = chore.title
    val batchLabel: String? get() = chore.batchLabel
    val category: String get() = chore.category
    val description: String get() = chore.description
    val recurrenceType: RecurrenceType get() = chore.recurrenceType
    val isEodRequired: Boolean get() = chore.isEodRequired
}

class ChoreScheduleEngine(
    private val zoneProvider: () -> ZoneId = { ZoneId.systemDefault() }
) {
    companion object {
        const val SCHEDULE_SUN_TUE_THU_SAT = "SUN,TUE,THU,SAT"
        const val SCHEDULE_MON_WED_FRI = "MON,WED,FRI"
        private val SHORT_DATE_FMT = DateTimeFormatter.ofPattern("EEE, MMM d", Locale.getDefault())
    }

    fun localDateFromUtc(utcMillis: Long): LocalDate =
        Instant.ofEpochMilli(utcMillis).atZone(zoneProvider()).toLocalDate()

    fun startOfLocalDayUtc(date: LocalDate): Long =
        date.atStartOfDay(zoneProvider()).toInstant().toEpochMilli()

    fun formatShortDate(date: LocalDate): String = date.format(SHORT_DATE_FMT)

    /** Parses CSV weekday names (e.g. "SUN,TUE,THU,SAT"), falling back safely to Sun/Tue/Thu/Sat. */
    fun parseScheduledDays(csv: String): Set<DayOfWeek> {
        val parsed = csv.split(",")
            .map { it.trim().uppercase(Locale.US) }
            .mapNotNull { token ->
                when (token) {
                    "MON", "MONDAY" -> DayOfWeek.MONDAY
                    "TUE", "TUESDAY" -> DayOfWeek.TUESDAY
                    "WED", "WEDNESDAY" -> DayOfWeek.WEDNESDAY
                    "THU", "THURSDAY" -> DayOfWeek.THURSDAY
                    "FRI", "FRIDAY" -> DayOfWeek.FRIDAY
                    "SAT", "SATURDAY" -> DayOfWeek.SATURDAY
                    "SUN", "SUNDAY" -> DayOfWeek.SUNDAY
                    else -> null
                }
            }
            .toSet()
        return parsed.ifEmpty {
            setOf(DayOfWeek.SUNDAY, DayOfWeek.TUESDAY, DayOfWeek.THURSDAY, DayOfWeek.SATURDAY)
        }
    }

    /** Formats a human-readable label for a chore's alternate-day schedule. */
    fun formatScheduleLabel(csv: String): String {
        val ordered = listOf(
            DayOfWeek.SUNDAY to "Sun",
            DayOfWeek.MONDAY to "Mon",
            DayOfWeek.TUESDAY to "Tue",
            DayOfWeek.WEDNESDAY to "Wed",
            DayOfWeek.THURSDAY to "Thu",
            DayOfWeek.FRIDAY to "Fri",
            DayOfWeek.SATURDAY to "Sat"
        )
        val days = parseScheduledDays(csv)
        return ordered.filter { it.first in days }.joinToString(", ") { it.second }
    }

    /** Saturday anchor date for any weekend cycle (Sat -> same Sat, Sun -> Sat before). */
    fun weekendCycleStartDate(date: LocalDate): LocalDate = when (date.dayOfWeek) {
        DayOfWeek.SATURDAY -> date
        DayOfWeek.SUNDAY -> date.minusDays(1)
        else -> date.plusDays((DayOfWeek.SATURDAY.value - date.dayOfWeek.value).toLong())
    }

    fun isWeekendDate(date: LocalDate): Boolean =
        date.dayOfWeek == DayOfWeek.SATURDAY || date.dayOfWeek == DayOfWeek.SUNDAY

    /** Returns true if the chore is supposed to appear on the selected calendar date. */
    fun isChoreScheduledOnDate(chore: ChoreEntity, date: LocalDate): Boolean = when (chore.recurrenceType) {
        RecurrenceType.DAILY -> true
        RecurrenceType.PIPELINE -> true
        RecurrenceType.WEEKEND -> isWeekendDate(date)
        RecurrenceType.ALTERNATE_DAY -> date.dayOfWeek in parseScheduledDays(chore.scheduledDaysCsv)
    }

    /** Computes the next upcoming date on which this chore is scheduled (after the given date). */
    fun nextScheduledDateAfter(chore: ChoreEntity, afterDate: LocalDate): LocalDate? {
        if (chore.recurrenceType == RecurrenceType.DAILY || chore.recurrenceType == RecurrenceType.PIPELINE) {
            return afterDate.plusDays(1)
        }
        for (offset in 1..7L) {
            val candidate = afterDate.plusDays(offset)
            if (isChoreScheduledOnDate(chore, candidate)) return candidate
        }
        return null
    }

    /**
     * Deterministic cycle key for a chore on a calendar date:
     * - DAILY:         "D-2026-12-28" (independent per day!)
     * - ALTERNATE_DAY: "A-2026-12-27" (independent per scheduled day!)
     * - WEEKEND:       "W-2026-12-26" (SHARED across Saturday & Sunday of the same weekend!)
     * - PIPELINE:      "P-<choreId>"  (continuous multi-stage laundry batch!)
     */
    fun cycleKeyFor(chore: ChoreEntity, date: LocalDate): String = when (chore.recurrenceType) {
        RecurrenceType.DAILY -> "D-$date"
        RecurrenceType.ALTERNATE_DAY -> "A-$date"
        RecurrenceType.WEEKEND -> "W-${weekendCycleStartDate(date)}"
        RecurrenceType.PIPELINE -> "P-${chore.id}"
    }

    /** Deterministic primary key / Firestore document ID for a chore's completion in a cycle. */
    fun completionIdFor(choreId: String, cycleKey: String): String =
        "${choreId}__${cycleKey}".replace(Regex("[^a-zA-Z0-9_-]"), "")

    /** Projects a chore template + optional completion record into a UI-ready ResolvedChoreItem for the selected date. */
    fun resolveChoreForDate(
        chore: ChoreEntity,
        completion: ChoreCompletionEntity?,
        date: LocalDate
    ): ResolvedChoreItem {
        val scheduled = isChoreScheduledOnDate(chore, date)
        val cycleKey = cycleKeyFor(chore, date)
        val compId = completionIdFor(chore.id, cycleKey)
        val nextDate = if (scheduled) null else nextScheduledDateAfter(chore, date)

        // Merge template subtasks with per-cycle completion states by subtask id
        val savedById = completion?.subTaskStates?.associateBy { it.id } ?: emptyMap()
        val mergedSubs = chore.subTasks.map { templateSub ->
            val saved = savedById[templateSub.id]
            if (saved != null) {
                templateSub.copy(
                    isCompleted = saved.isCompleted,
                    completedByUserId = saved.completedByUserId,
                    completedByName = saved.completedByName,
                    completedAtTimestamp = saved.completedAtTimestamp
                )
            } else {
                templateSub.copy(
                    isCompleted = false,
                    completedByUserId = null,
                    completedByName = null,
                    completedAtTimestamp = null
                )
            }
        }

        val isDone = completion?.isCompleted == true
        return ResolvedChoreItem(
            chore = chore,
            cycleKey = cycleKey,
            completionId = compId,
            selectedDate = date,
            isScheduledOnDate = scheduled,
            nextScheduledDate = nextDate,
            isCompleted = isDone,
            completedDateKey = completion?.completedDateKey?.takeIf { it.isNotBlank() },
            completedByUserId = if (isDone) completion?.completedByUserId else null,
            completedByName = if (isDone) completion?.completedByName else null,
            completedAtTimestamp = if (isDone) completion?.completedAtTimestamp else null,
            subTasks = mergedSubs,
            syncStatus = completion?.syncStatus ?: chore.syncStatus
        )
    }

    /** Formats a completion badge accurately, showing the date if a weekend chore was finished on Saturday while viewing Sunday. */
    fun buildCompletionBadgeDatePrefix(item: ResolvedChoreItem, viewingDate: LocalDate): String {
        val doneKey = item.completedDateKey ?: return ""
        val doneDate = runCatching { LocalDate.parse(doneKey) }.getOrNull() ?: return ""
        return if (doneDate != viewingDate) "${formatShortDate(doneDate)}, " else ""
    }
}
