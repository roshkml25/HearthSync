package com.hearthsync.app

import com.hearthsync.app.data.local.entity.ChoreCompletionEntity
import com.hearthsync.app.data.local.entity.SubTaskItem
import com.hearthsync.app.data.local.entity.SyncStatus
import com.hearthsync.app.domain.engine.ConflictResolver
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ConflictResolverTest {
    private fun sampleCompletion(
        completed: Boolean,
        userId: String?,
        ts: Long?,
        subs: List<SubTaskItem> = emptyList()
    ) = ChoreCompletionEntity(
        id = "vessel_wash_morning__D-2026-12-28",
        choreId = "vessel_wash_morning",
        cycleKey = "D-2026-12-28",
        completedDateKey = if (completed) "2026-12-28" else "",
        isCompleted = completed,
        completedByUserId = userId,
        completedByName = userId,
        completedAtTimestamp = ts,
        subTaskStates = subs,
        lastUpdatedTimestamp = ts ?: 0L,
        syncStatus = SyncStatus.PENDING_UPLOAD
    )

    @Test
    fun earlierTimestampStrictlyWins_userABeatsUserB() {
        val result = ConflictResolver.resolveCompletion(
            local = sampleCompletion(true, "user_b", 1_766_743_725_000L),
            remote = sampleCompletion(true, "user_a", 1_766_743_512_000L)
        )
        assertTrue(result.hadConflict)
        assertEquals("user_a", result.winner.completedByUserId)
        assertEquals(SyncStatus.SYNCED, result.winner.syncStatus)
    }

    @Test
    fun subtasksMergeIndependentChecks() {
        val local = sampleCompletion(
            completed = false,
            userId = null,
            ts = 100L,
            subs = listOf(
                SubTaskItem("s1", "Fans", true, "user_a", "A", 100L),
                SubTaskItem("s2", "Monitor", false)
            )
        )
        val remote = sampleCompletion(
            completed = false,
            userId = null,
            ts = 200L,
            subs = listOf(
                SubTaskItem("s1", "Fans", false),
                SubTaskItem("s2", "Monitor", true, "user_b", "B", 200L)
            )
        )
        val result = ConflictResolver.resolveCompletion(local, remote)
        assertTrue(result.winner.isCompleted)
        assertEquals("user_a", result.winner.subTaskStates.first { it.id == "s1" }.completedByUserId)
        assertEquals("user_b", result.winner.subTaskStates.first { it.id == "s2" }.completedByUserId)
    }
}
