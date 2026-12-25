package com.hearthsync.app.domain.engine

import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.SubTaskItem
import com.hearthsync.app.data.local.entity.SyncStatus

data class ConflictResolution(
    val winner: ChoreEntity,
    val hadConflict: Boolean,
    val explanation: String
)

object ConflictResolver {
    fun resolve(local: ChoreEntity, remote: ChoreEntity): ConflictResolution {
        // Tombstone deletion always wins if deleted more recently or simultaneously
        if (local.isDeleted || remote.isDeleted) {
            val latest = if (local.lastUpdatedTimestamp >= remote.lastUpdatedTimestamp) local else remote
            return ConflictResolution(
                winner = latest.copy(syncStatus = SyncStatus.SYNCED),
                hadConflict = local.isDeleted != remote.isDeleted,
                explanation = "Delete tombstone applied."
            )
        }

        if (local.isCompleted && remote.isCompleted) {
            val localTs = local.completedAtTimestamp ?: Long.MAX_VALUE
            val remoteTs = remote.completedAtTimestamp ?: Long.MAX_VALUE
            if (localTs == remoteTs && local.completedByUserId == remote.completedByUserId) {
                val fresher = if (local.lastUpdatedTimestamp >= remote.lastUpdatedTimestamp) local else remote
                return ConflictResolution(
                    winner = fresher.copy(syncStatus = SyncStatus.SYNCED, pendingUncheck = false),
                    hadConflict = false,
                    explanation = "Records identical."
                )
            }
            val winner = when {
                remoteTs < localTs -> remote
                localTs < remoteTs -> local
                (remote.completedByUserId ?: "zzz") < (local.completedByUserId ?: "zzz") -> remote
                else -> local
            }
            return ConflictResolution(
                winner = winner.copy(syncStatus = SyncStatus.SYNCED, pendingUncheck = false),
                hadConflict = true,
                explanation = "Earlier UTC completion timestamp strictly won."
            )
        }

        if (local.isCompleted != remote.isCompleted) {
            val completed = if (local.isCompleted) local else remote
            val incomplete = if (local.isCompleted) remote else local
            val completedAt = completed.completedAtTimestamp ?: 0L
            return if (incomplete.pendingUncheck && incomplete.lastUpdatedTimestamp > completedAt) {
                ConflictResolution(incomplete.copy(syncStatus = SyncStatus.SYNCED), true, "Unchecked after completion.")
            } else {
                ConflictResolution(completed.copy(syncStatus = SyncStatus.SYNCED, pendingUncheck = false), false, "Completed preserved.")
            }
        }

        val allIds = (local.subTasks.map { it.id } + remote.subTasks.map { it.id }).distinct()
        val localMap = local.subTasks.associateBy { it.id }
        val remoteMap = remote.subTasks.associateBy { it.id }
        val mergedSubs = allIds.mapNotNull { id ->
            val a = localMap[id]
            val b = remoteMap[id]
            when {
                a != null && b == null -> a
                a == null && b != null -> b
                a != null && b != null -> mergeSubTask(a, b, local, remote)
                else -> null
            }
        }

        val base = if (local.lastUpdatedTimestamp >= remote.lastUpdatedTimestamp) local else remote
        val allDone = mergedSubs.isNotEmpty() && mergedSubs.all { it.isCompleted }
        return ConflictResolution(
            winner = base.copy(
                subTasks = mergedSubs,
                isCompleted = allDone,
                syncStatus = SyncStatus.SYNCED,
                pendingUncheck = false
            ),
            hadConflict = false,
            explanation = "Subtasks merged."
        )
    }

    private fun mergeSubTask(
        a: SubTaskItem,
        b: SubTaskItem,
        localParent: ChoreEntity,
        remoteParent: ChoreEntity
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
