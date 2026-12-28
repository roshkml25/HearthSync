package com.hearthsync.app

import com.hearthsync.app.data.local.entity.ChoreCompletionEntity
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.domain.engine.ChoreScheduleEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

class ChoreScheduleEngineTest {
    private val engine = ChoreScheduleEngine { ZoneId.of("UTC") }

    @Test
    fun alternateDay_defaultPatternIsSunTueThuSat() {
        val sweeping = ChoreEntity(
            id = "sweeping_house",
            title = "Sweeping the House",
            recurrenceType = RecurrenceType.ALTERNATE_DAY,
            scheduledDaysCsv = ChoreScheduleEngine.SCHEDULE_SUN_TUE_THU_SAT
        )
        // Dec 2026: Sun 27, Mon 28, Tue 29, Wed 30, Thu 31, Fri Jan 1, Sat Jan 2
        assertTrue(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2026, 12, 27)))
        assertFalse(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2026, 12, 28)))
        assertTrue(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2026, 12, 29)))
        assertFalse(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2026, 12, 30)))
        assertTrue(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2026, 12, 31)))
        assertFalse(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2027, 1, 1)))
        assertTrue(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2027, 1, 2)))
    }

    @Test
    fun weekendCycle_sharesSaturdayAndSundayAcrossYearBoundary() {
        val sat = LocalDate.of(2022, 12, 31)
        val sun = LocalDate.of(2023, 1, 1)
        val dusting = ChoreEntity(
            id = "dusting",
            title = "Dusting",
            recurrenceType = RecurrenceType.WEEKEND
        )
        assertTrue(engine.isChoreScheduledOnDate(dusting, sat))
        assertTrue(engine.isChoreScheduledOnDate(dusting, sun))
        assertFalse(engine.isChoreScheduledOnDate(dusting, LocalDate.of(2023, 1, 2)))
        assertEquals("W-2022-12-31", engine.cycleKeyFor(dusting, sat))
        assertEquals("W-2022-12-31", engine.cycleKeyFor(dusting, sun))

        val completedOnSat = ChoreCompletionEntity(
            id = engine.completionIdFor("dusting", "W-2022-12-31"),
            choreId = "dusting",
            cycleKey = "W-2022-12-31",
            completedDateKey = "2022-12-31",
            isCompleted = true,
            completedByUserId = "user_a",
            completedByName = "Roshan",
            completedAtTimestamp = 1000L
        )
        val sunView = engine.resolveChoreForDate(dusting, completedOnSat, sun)
        assertTrue(sunView.isCompleted)
        assertTrue(engine.buildCompletionBadgeDatePrefix(sunView, sun).isNotEmpty())
        assertEquals("", engine.buildCompletionBadgeDatePrefix(sunView, sat))
    }

    @Test
    fun dailyChores_haveIndependentCycleKeysPerDate() {
        val wash = ChoreEntity(
            id = "vessel_wash_morning",
            title = "Vessel Wash – Morning",
            recurrenceType = RecurrenceType.DAILY
        )
        assertEquals("D-2026-12-27", engine.cycleKeyFor(wash, LocalDate.of(2026, 12, 27)))
        assertEquals("D-2026-12-28", engine.cycleKeyFor(wash, LocalDate.of(2026, 12, 28)))
    }
}
