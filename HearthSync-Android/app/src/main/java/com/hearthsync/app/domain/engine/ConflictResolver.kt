package com.hearthsync.app.domain.engine

import com.hearthsync.app.data.local.entity.ChoreCompletionEntity
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.SubTaskItem
import com.hearthsync.app.data.local.entity.SyncStatus

data class ConflictResolution<T>(
    val winner: T,
    val hadConflict: Boolean,
    val explanation: String
)

object ConflictResolver {
    fun resolve(local: ChoreEntity, remote: ChoreEntity): ConflictResolution<ChoreEntity> {
        if (local.isDeleted || remote.isDeleted) {
            val latest = if (local.lastUpdatedTimestamp >= remote.lastUpdatedTimestamp) local else remote
            return ConflictResolution(
                winner = latest.copy(syncStatus = SyncStatus.SYNCED),
                hadConflict = local.isDeleted != remote.isDeleted,
                explanation = "Delete tombstone applied."
            )
        }
        val base = if (local.lastUpdatedTimestamp >= remote.lastUpdatedTimestamp) local else remote
        return ConflictResolution(
            winner = base.copy(syncStatus = SyncStatus.SYNCED, pendingUncheck = false),
            hadConflict = local.lastUpdatedTimestamp != remote.lastUpdatedTimestamp,
            explanation = "Latest template update applied."
        )
    }

    fun resolveCompletion(
        local: ChoreCompletionEntity,
        remote: ChoreCompletionEntity
    ): ConflictResolution<ChoreCompletionEntity> {
        // Both completed: strictly keep whoever finished FIRST (earliest UTC timestamp, tie-broken by userId)
        if (local.isCompleted && remote.isCompleted) {
            val localTs = local.completedAtTimestamp ?: Long.MAX_VALUE
            val remoteTs = remote.completedAtTimestamp ?: Long.MAX_VALUE
            val winner = when {
                remoteTs < localTs -> remote
                localTs < remoteTs -> local
                (remote.completedByUserId ?: "zzz") < (local.completedByUserId ?: "zzz") -> remote
                else -> local
            }
            val mergedSubs = mergeSubTaskLists(local.subTaskStates, remote.subTaskStates, local, remote)
            return ConflictResolution(
                winner = winner.copy(
                    subTaskStates = mergedSubs,
                    syncStatus = SyncStatus.SYNCED,
                    pendingUncheck = false
                ),
                hadConflict = localTs != remoteTs || local.completedByUserId != remote.completedByUserId,
                explanation = "Earlier UTC completion timestamp strictly won."
            )
        }

        // One completed, one incomplete: only allow uncheck if explicitly unchecked AFTER completion
        if (local.isCompleted != remote.isCompleted) {
            val completed = if (local.isCompleted) local else remote
            val incomplete = if (local.isCompleted) remote else local
            val completedAt = completed.completedAtTimestamp ?: 0L
            return if (incomplete.pendingUncheck && incomplete.lastUpdatedTimestamp > completedAt) {
                ConflictResolution(
                    winner = incomplete.copy(syncStatus = SyncStatus.SYNCED),
                    hadConflict = true,
                    explanation = "Unchecked after completion."
                )
            } else {
                ConflictResolution(
                    winner = completed.copy(syncStatus = SyncStatus.SYNCED, pendingUncheck = false),
                    hadConflict = false,
                    explanation = "Completed preserved."
                )
            }
        }

        // Neither fully completed: merge individual subtask / laundry stage states
        val mergedSubs = mergeSubTaskLists(local.subTaskStates, remote.subTaskStates, local, remote)
        val base = if (local.lastUpdatedTimestamp >= remote.lastUpdatedTimestamp) local else remote
        val allDone = mergedSubs.isNotEmpty() && mergedSubs.all { it.isCompleted }
        return ConflictResolution(
            winner = base.copy(
                subTaskStates = mergedSubs,
                isCompleted = allDone,
                syncStatus = SyncStatus.SYNCED,
                pendingUncheck = false
            ),
            hadConflict = false,
            explanation = "Subtasks merged."
        )
    }

    private fun mergeSubTaskLists(
        localSubs: List<SubTaskItem>,
        remoteSubs: List<SubTaskItem>,
        localParent: ChoreCompletionEntity,
        remoteParent: ChoreCompletionEntity
    ): List<SubTaskItem> {
        val allIds = (localSubs.map { it.id } + remoteSubs.map { it.id }).distinct()
        val localMap = localSubs.associateBy { it.id }
        val remoteMap = remoteSubs.associateBy { it.id }
        return allIds.mapNotNull { id ->
            val a = localMap[id]
            val b = remoteMap[id]
            when {
                a != null && b == null -> a
                a == null && b != null -> b
                a != null && b != null -> mergeSubTask(a, b, localParent, remoteParent)
                else -> null
            }
        }
    }

    private fun mergeSubTask(
        a: SubTaskItem,
        b: SubTaskItem,
        localParent: ChoreCompletionEntity,
        remoteParent: ChoreCompletionEntity
    ): SubTaskItem {
        if (a.isCompleted && b.isCompleted) {
            val aTs = a.completedAtTimestamp ?: Long.MAX_VALUE
            val bTs = b.completedAtTimestamp ?: Long.MAX_VALUE
            return if (aTs < bTs || (aTs == bTs && (a.completedByUserId ?: "zzz") <= (b.completedByUserId ?: "zzz"))) a else b
        }
        if (a.isCompleted != b.isCompleted) {
            val done = if (a.isCompleted) a else b
            val undone = if (a.isCompleted) b else a
            val undoneParent = if (a.isCompleted) remoteParent else localParent
            return if (undoneParent.pendingUncheck && undoneParent.lastUpdatedTimestamp > (done.completedAtTimestamp ?: 0L)) undone else done
        }
        return a
    }
}
