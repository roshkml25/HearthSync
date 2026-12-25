package com.hearthsync.app

import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SyncStatus
import com.hearthsync.app.domain.engine.ChoreScheduleEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

class ChoreScheduleEngineTest {
    private val zone = ZoneId.of("UTC")
    private val engine = ChoreScheduleEngine { zone }

    @Test
    fun alternateDaySweeping_tracks48HourCycle() {
        val sat = LocalDate.of(2026, 12, 26)
        val sweeping = ChoreEntity(
            id = "sweeping_house",
            title = "Sweeping the House",
            category = "Floors",
            recurrenceType = RecurrenceType.ALTERNATE_DAY,
            isCompleted = true,
            lastCompletedDateKey = sat.toString()
        )
        assertFalse(engine.isAlternateDayDue(sweeping, sat.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()))
        assertTrue(engine.isAlternateDayDue(sweeping, sat.plusDays(2).atStartOfDay(zone).toInstant().toEpochMilli()))
    }

    @Test
    fun midnightRollover_archivesPendingDailyChoreSafely() {
        val sat = LocalDate.of(2026, 12, 26)
        val satMs = sat.atStartOfDay(zone).toInstant().toEpochMilli()
        val sunMs = sat.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        val morning = ChoreEntity(
            id = "vessel_wash_morning",
            title = "Vessel Wash – Morning",
            category = "Kitchen",
            recurrenceType = RecurrenceType.DAILY,
            isCompleted = true,
            completedByUserId = "user_a",
            completedAtTimestamp = satMs + 3_600_000L,
            lastResetTimestamp = satMs,
            syncStatus = SyncStatus.PENDING_UPLOAD
        )
        val result = engine.computeRollover(listOf(morning), sunMs)
        assertEquals(1, result.resetCount)
        assertFalse(result.updatedChores.first().isCompleted)
        assertEquals(1, result.archivedLogs.size)
    }
}
