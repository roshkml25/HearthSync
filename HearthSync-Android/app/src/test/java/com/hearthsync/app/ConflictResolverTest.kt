package com.hearthsync.app

import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SyncStatus
import com.hearthsync.app.domain.engine.ConflictResolver
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ConflictResolverTest {
    private fun sampleChore(completed: Boolean, userId: String?, ts: Long?) = ChoreEntity(
        id = "vessel_wash_morning",
        title = "Vessel Wash – Morning",
        category = "Kitchen",
        recurrenceType = RecurrenceType.DAILY,
        isCompleted = completed,
        completedByUserId = userId,
        completedAtTimestamp = ts,
        syncStatus = SyncStatus.PENDING_UPLOAD
    )

    @Test
    fun earlierTimestampStrictlyWins_userABeatsUserB() {
        val result = ConflictResolver.resolve(
            local = sampleChore(true, "user_b", 1_766_743_725_000L),
            remote = sampleChore(true, "user_a", 1_766_743_512_000L)
        )
        assertTrue(result.hadConflict)
        assertEquals("user_a", result.winner.completedByUserId)
        assertEquals(SyncStatus.SYNCED, result.winner.syncStatus)
    }
}
