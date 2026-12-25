package com.hearthsync.app.data.repository

import android.os.Build
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.hearthsync.app.BuildConfig
import com.hearthsync.app.data.local.AppDatabase
import com.hearthsync.app.data.local.dao.ChoreDao
import com.hearthsync.app.data.local.entity.ActivityAction
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.ChoreLogEntity
import com.hearthsync.app.data.local.entity.HouseholdMember
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SubTaskItem
import com.hearthsync.app.data.local.entity.SyncStatus
import com.hearthsync.app.data.local.preferences.UserPreferencesStore
import com.hearthsync.app.data.local.preferences.UserPrefs
import com.hearthsync.app.data.remote.FirestoreMappers
import com.hearthsync.app.domain.engine.ChoreScheduleEngine
import com.hearthsync.app.domain.engine.ConflictResolver
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class ChoreRepositoryImpl @Inject constructor(
    private val choreDao: ChoreDao,
    private val prefsStore: UserPreferencesStore,
    private val firestore: FirebaseFirestore,
    private val auth: FirebaseAuth,
    private val scheduleEngine: ChoreScheduleEngine
) {
    fun observeChores(): Flow<List<ChoreEntity>> = choreDao.observeActiveChores()
    fun observeAllLogs(): Flow<List<ChoreLogEntity>> = choreDao.observeAllLogs()
    fun observePrefs(): Flow<UserPrefs> = prefsStore.prefsFlow
    fun observePendingUploadCount(): Flow<Int> = choreDao.observeCountBySyncStatus(SyncStatus.PENDING_UPLOAD)

    /** Live list of every connected phone in the household (Name, Phone Model, Android version, Last seen). */
    fun observeMembers(householdId: String): Flow<List<HouseholdMember>> = callbackFlow {
        if (householdId.isBlank()) {
            trySend(emptyList())
            close()
            return@callbackFlow
        }
        val reg = firestore.collection("households").document(householdId)
            .collection("members")
            .addSnapshotListener { snap, err ->
                if (err != null || snap == null) return@addSnapshotListener
                val list = snap.documents.mapNotNull { FirestoreMappers.memberFromDoc(it) }
                    .sortedByDescending { it.lastActiveAt }
                trySend(list)
            }
        awaitClose { reg.remove() }
    }

    /**
     * Real-time Firestore sync listeners for BOTH chores and activityLogs.
     * Automatically retries if auth isn't ready yet so changes arrive within ~1 second!
     */
    fun observeRealtimeHouseholdSync(householdId: String): Flow<Unit> = callbackFlow {
        if (householdId.isBlank()) {
            close()
            return@callbackFlow
        }
        var closed = false
        var choresReg: com.google.firebase.firestore.ListenerRegistration? = null
        var logsReg: com.google.firebase.firestore.ListenerRegistration? = null

        fun attachListeners() {
            if (closed) return
            choresReg?.remove()
            logsReg?.remove()
            val hhRef = firestore.collection("households").document(householdId)

            choresReg = hhRef.collection("chores").addSnapshotListener { snap, err ->
                if (closed) return@addSnapshotListener
                if (err != null) {
                    launch(Dispatchers.IO) {
                        kotlinx.coroutines.delay(2500L)
                        runCatching { ensureAnonymousUser() }
                        if (!closed) attachListeners()
                    }
                    return@addSnapshotListener
                }
                if (snap == null) return@addSnapshotListener
                launch(Dispatchers.IO) {
                    for (doc in snap.documents) {
                        val remote = FirestoreMappers.choreFromDoc(doc) ?: continue
                        mergeRemoteChoreIntoRoom(remote)
                    }
                    trySend(Unit)
                }
            }

            logsReg = hhRef.collection("activityLogs").limit(250).addSnapshotListener { snap, err ->
                if (closed || err != null || snap == null) return@addSnapshotListener
                launch(Dispatchers.IO) {
                    for (doc in snap.documents) {
                        val remote = FirestoreMappers.logFromDoc(doc) ?: continue
                        mergeRemoteLogIntoRoom(remote)
                    }
                    trySend(Unit)
                }
            }
        }

        launch(Dispatchers.IO) {
            runCatching { ensureAnonymousUser() }
            attachListeners()
        }

        awaitClose {
            closed = true
            choresReg?.remove()
            logsReg?.remove()
        }
    }

    /** Seeds the 8 starter chores strictly ONCE so deleting chores never resurrects them. */
    suspend fun ensureSeededOnce() {
        val prefs = prefsStore.prefsFlow.first()
        if (!prefs.hasSeededDefaults) {
            if (choreDao.getTotalChoreRowCount() == 0) {
                choreDao.insertMissingChores(AppDatabase.defaultChores())
            }
            prefsStore.markSeededDefaults(true)
        }
    }

    suspend fun toggleChoreLocal(choreId: String, nowMs: Long = System.currentTimeMillis()): Result<ChoreEntity> =
        runCatching {
            val prefs = prefsStore.prefsFlow.first()
            val userId = prefs.userId.ifBlank { ensureLocalUserId() }
            val userName = prefs.displayName.ifBlank { "You" }
            val current = choreDao.getChoreById(choreId) ?: error("Chore not found: $choreId")
            val nextCompleted = !current.isCompleted

            // Ownership lock: one partner cannot uncheck work marked complete by the other partner!
            if (!nextCompleted) {
                if (!current.completedByUserId.isNullOrBlank() && current.completedByUserId != userId) {
                    error("Completed by ${current.completedByName ?: "your partner"} — only they can uncheck it.")
                }
                val partnerSub = current.subTasks.firstOrNull {
                    it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != userId
                }
                if (partnerSub != null) {
                    error("${partnerSub.completedByName ?: "Your partner"} already completed part of this chore.")
                }
            }

            val todayKey = scheduleEngine.localDateFromUtc(nowMs).toString()
            val paired = prefs.householdId.isNotBlank()

            val updated = current.copy(
                isCompleted = nextCompleted,
                completedByUserId = if (nextCompleted) userId else null,
                completedByName = if (nextCompleted) userName else null,
                completedAtTimestamp = if (nextCompleted) nowMs else null,
                lastUpdatedTimestamp = nowMs,
                lastCompletedDateKey = if (nextCompleted) todayKey else if (current.lastCompletedDateKey == todayKey) null else current.lastCompletedDateKey,
                pendingUncheck = !nextCompleted,
                syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED,
                subTasks = current.subTasks.map {
                    if (nextCompleted && it.isCompleted) {
                        it // Preserve original completer on already-checked subtasks
                    } else {
                        it.copy(
                            isCompleted = nextCompleted,
                            completedByUserId = if (nextCompleted) userId else null,
                            completedByName = if (nextCompleted) userName else null,
                            completedAtTimestamp = if (nextCompleted) nowMs else null
                        )
                    }
                }
            )
            choreDao.upsertChore(updated)
            insertActivityLog(
                chore = updated,
                action = if (nextCompleted) ActivityAction.COMPLETED else ActivityAction.UNCHECKED,
                detail = if (nextCompleted) "Marked complete" else "Marked incomplete",
                userId = userId,
                userName = userName,
                nowMs = nowMs,
                paired = paired
            )
            updated
        }

    suspend fun toggleSubTaskLocal(
        choreId: String,
        subTaskId: String,
        nowMs: Long = System.currentTimeMillis()
    ): Result<ChoreEntity> = runCatching {
        val prefs = prefsStore.prefsFlow.first()
        val userId = prefs.userId.ifBlank { ensureLocalUserId() }
        val userName = prefs.displayName.ifBlank { "You" }
        val current = choreDao.getChoreById(choreId) ?: error("Chore not found: $choreId")
        val targetIndex = current.subTasks.indexOfFirst { it.id == subTaskId }
        if (targetIndex == -1) return@runCatching current
        val targetSub = current.subTasks[targetIndex]
        val nextVal = !targetSub.isCompleted

        // Ownership lock: one partner cannot uncheck a subtask/stage completed by the other!
        if (!nextVal) {
            if (current.recurrenceType == RecurrenceType.PIPELINE) {
                val lockedStage = current.subTasks.drop(targetIndex).firstOrNull {
                    it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != userId
                }
                if (lockedStage != null) {
                    error("${lockedStage.title} was completed by ${lockedStage.completedByName ?: "your partner"} — only they can uncheck it.")
                }
            } else if (!targetSub.completedByUserId.isNullOrBlank() && targetSub.completedByUserId != userId) {
                error("Completed by ${targetSub.completedByName ?: "your partner"} — only they can uncheck it.")
            }
        }

        val todayKey = scheduleEngine.localDateFromUtc(nowMs).toString()
        val paired = prefs.householdId.isNotBlank()

        val nextSubs = current.subTasks.mapIndexed { idx, sub ->
            if (current.recurrenceType == RecurrenceType.PIPELINE) {
                when {
                    nextVal && idx <= targetIndex && !sub.isCompleted -> sub.copy(
                        isCompleted = true, completedByUserId = userId, completedByName = userName, completedAtTimestamp = nowMs
                    )
                    !nextVal && idx >= targetIndex -> sub.copy(
                        isCompleted = false, completedByUserId = null, completedByName = null, completedAtTimestamp = null
                    )
                    else -> sub
                }
            } else if (sub.id == subTaskId) {
                sub.copy(
                    isCompleted = nextVal,
                    completedByUserId = if (nextVal) userId else null,
                    completedByName = if (nextVal) userName else null,
                    completedAtTimestamp = if (nextVal) nowMs else null
                )
            } else sub
        }

        val allDone = nextSubs.isNotEmpty() && nextSubs.all { it.isCompleted }
        val updated = current.copy(
            subTasks = nextSubs,
            isCompleted = allDone,
            completedByUserId = if (allDone) (current.completedByUserId ?: userId) else null,
            completedByName = if (allDone) (current.completedByName ?: userName) else null,
            completedAtTimestamp = if (allDone) (current.completedAtTimestamp ?: nowMs) else null,
            lastUpdatedTimestamp = nowMs,
            lastCompletedDateKey = if (allDone) todayKey else null,
            pendingUncheck = !allDone,
            syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
        )
        choreDao.upsertChore(updated)
        val stageTitle = targetSub.title
        insertActivityLog(
            chore = updated,
            action = if (nextVal) ActivityAction.SUBTASK_COMPLETED else ActivityAction.SUBTASK_UNCHECKED,
            detail = if (nextVal) "Completed: $stageTitle" else "Unchecked: $stageTitle",
            userId = userId,
            userName = userName,
            nowMs = nowMs,
            paired = paired
        )
        updated
    }

    suspend fun addCustomChore(
        title: String,
        category: String,
        description: String,
        recurrenceType: RecurrenceType,
        subTaskTitles: List<String> = emptyList(),
        nowMs: Long = System.currentTimeMillis()
    ): Result<ChoreEntity> = runCatching {
        val cleanTitle = title.trim()
        require(cleanTitle.isNotBlank()) { "Chore name cannot be empty." }
        val prefs = prefsStore.prefsFlow.first()
        val userId = prefs.userId.ifBlank { ensureLocalUserId() }
        val userName = prefs.displayName.ifBlank { "You" }
        val paired = prefs.householdId.isNotBlank()
        val suffix = UUID.randomUUID().toString().take(6)
        val id = if (recurrenceType == RecurrenceType.PIPELINE) "laundry_$suffix" else "custom_$suffix"

        val subs = if (recurrenceType == RecurrenceType.PIPELINE) {
            listOf("Loading", "Drying", "Folding", "Giving for Iron", "Putting in Wardrobe").mapIndexed { i, stage ->
                SubTaskItem("${id}_stage_${i + 1}", stage)
            }
        } else {
            subTaskTitles.map { it.trim() }.filter { it.isNotEmpty() }.mapIndexed { i, st ->
                SubTaskItem("${id}_sub_${i + 1}", st)
            }
        }

        val entity = ChoreEntity(
            id = id,
            title = if (recurrenceType == RecurrenceType.PIPELINE) "Clothes Management" else cleanTitle,
            category = if (recurrenceType == RecurrenceType.PIPELINE) "Laundry" else category.trim().ifBlank { "Home" },
            description = description.trim(),
            recurrenceType = recurrenceType,
            subTasks = subs,
            lastResetTimestamp = scheduleEngine.startOfLocalDayUtc(scheduleEngine.localDateFromUtc(nowMs)),
            lastUpdatedTimestamp = nowMs,
            batchLabel = if (recurrenceType == RecurrenceType.PIPELINE) cleanTitle else null,
            isCustom = true,
            isDeleted = false,
            syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
        )
        choreDao.upsertChore(entity)
        insertActivityLog(
            chore = entity,
            action = ActivityAction.CREATED,
            detail = "Added to ${recurrenceType.name.lowercase().replace('_', ' ')}",
            userId = userId,
            userName = userName,
            nowMs = nowMs,
            paired = paired
        )
        entity
    }

    /** Edits ANY chore (boilerplate starter chores OR custom chores / laundry batches). */
    suspend fun updateChore(
        choreId: String,
        title: String,
        category: String,
        description: String,
        recurrenceType: RecurrenceType,
        subTaskTitles: List<String>,
        nowMs: Long = System.currentTimeMillis()
    ): Result<ChoreEntity> = runCatching {
        val cleanTitle = title.trim()
        require(cleanTitle.isNotBlank()) { "Chore name cannot be empty." }
        val prefs = prefsStore.prefsFlow.first()
        val userId = prefs.userId.ifBlank { ensureLocalUserId() }
        val userName = prefs.displayName.ifBlank { "You" }
        val paired = prefs.householdId.isNotBlank()
        val existing = choreDao.getChoreById(choreId) ?: error("Chore not found.")

        val oldSubsByTitle = existing.subTasks.associateBy { it.title.trim().lowercase() }
        val nextSubs = if (recurrenceType == RecurrenceType.PIPELINE && existing.recurrenceType != RecurrenceType.PIPELINE) {
            listOf("Loading", "Drying", "Folding", "Giving for Iron", "Putting in Wardrobe").mapIndexed { i, stage ->
                SubTaskItem("${choreId}_stage_${i + 1}", stage)
            }
        } else if (recurrenceType == RecurrenceType.PIPELINE) {
            existing.subTasks
        } else {
            subTaskTitles.map { it.trim() }.filter { it.isNotEmpty() }.mapIndexed { i, st ->
                val prev = oldSubsByTitle[st.lowercase()]
                prev?.copy(title = st) ?: SubTaskItem("${choreId}_sub_${UUID.randomUUID().toString().take(4)}_$i", st)
            }
        }

        val updated = existing.copy(
            title = if (recurrenceType == RecurrenceType.PIPELINE) "Clothes Management" else cleanTitle,
            category = if (recurrenceType == RecurrenceType.PIPELINE) "Laundry" else category.trim().ifBlank { "Home" },
            description = description.trim(),
            recurrenceType = recurrenceType,
            batchLabel = if (recurrenceType == RecurrenceType.PIPELINE) cleanTitle else null,
            subTasks = nextSubs,
            lastUpdatedTimestamp = nowMs,
            syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
        )
        choreDao.upsertChore(updated)
        insertActivityLog(
            chore = updated,
            action = ActivityAction.EDITED,
            detail = "Updated chore details",
            userId = userId,
            userName = userName,
            nowMs = nowMs,
            paired = paired
        )
        updated
    }

    /** Soft-deletes a chore unless the other partner already completed it (or any of its subtasks). */
    suspend fun deleteChore(choreId: String, nowMs: Long = System.currentTimeMillis()): Result<Unit> = runCatching {
        val prefs = prefsStore.prefsFlow.first()
        val userId = prefs.userId.ifBlank { ensureLocalUserId() }
        val userName = prefs.displayName.ifBlank { "You" }
        val paired = prefs.householdId.isNotBlank()
        val existing = choreDao.getChoreById(choreId) ?: return@runCatching

        if (existing.isCompleted && !existing.completedByUserId.isNullOrBlank() && existing.completedByUserId != userId) {
            error("Cannot remove a chore completed by ${existing.completedByName ?: "your partner"}.")
        }
        val partnerSub = existing.subTasks.firstOrNull {
            it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != userId
        }
        if (partnerSub != null) {
            error("Cannot remove — ${partnerSub.completedByName ?: "your partner"} already completed part of this chore.")
        }

        val tombstone = existing.copy(
            isDeleted = true,
            lastUpdatedTimestamp = nowMs,
            syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
        )
        choreDao.upsertChore(tombstone)
        insertActivityLog(
            chore = existing,
            action = ActivityAction.DELETED,
            detail = "Removed chore",
            userId = userId,
            userName = userName,
            nowMs = nowMs,
            paired = paired
        )
    }

    /** Fast direct Firestore push right after any local tap so partner sees updates in <0.5s (no WorkManager delay!). */
    suspend fun pushChoreImmediately(choreId: String): Result<Unit> = runCatching {
        val householdId = prefsStore.prefsFlow.first().householdId
        if (householdId.isBlank()) return@runCatching
        ensureAnonymousUser()

        val local = choreDao.getChoreById(choreId) ?: return@runCatching
        val docRef = firestore.collection("households").document(householdId)
            .collection("chores").document(local.id)

        val resolvedWinner = firestore.runTransaction { tx ->
            val snapshot = tx.get(docRef)
            val winner = if (!snapshot.exists()) {
                local.copy(syncStatus = SyncStatus.SYNCED)
            } else {
                val remote = FirestoreMappers.choreFromDoc(snapshot)
                if (remote != null) ConflictResolver.resolve(local, remote).winner else local.copy(syncStatus = SyncStatus.SYNCED)
            }
            tx.set(docRef, FirestoreMappers.choreToMap(winner))
            winner
        }.await()
        choreDao.upsertChore(resolvedWinner)

        val pendingLogs = choreDao.getLogsBySyncStatus(SyncStatus.PENDING_UPLOAD)
        for (log in pendingLogs) {
            val logRef = firestore.collection("households").document(householdId)
                .collection("activityLogs").document(log.id)
            val winningLog = if (log.action == ActivityAction.COMPLETED.name && log.id.startsWith("done_")) {
                firestore.runTransaction { tx ->
                    val snap = tx.get(logRef)
                    val remote = if (snap.exists()) FirestoreMappers.logFromDoc(snap) else null
                    val winner = if (remote != null && remote.completedAtTimestamp > 0L && remote.completedAtTimestamp <= log.completedAtTimestamp) {
                        remote.copy(syncStatus = SyncStatus.SYNCED)
                    } else {
                        log.copy(syncStatus = SyncStatus.SYNCED)
                    }
                    tx.set(logRef, FirestoreMappers.logToMap(winner))
                    winner
                }.await()
            } else {
                val syncedLog = log.copy(syncStatus = SyncStatus.SYNCED)
                logRef.set(FirestoreMappers.logToMap(syncedLog)).await()
                syncedLog
            }
            choreDao.insertLog(winningLog)
        }
    }

    /** Permanently clears all old activity logs locally AND in Firebase (when paired). */
    suspend fun clearAllLogs(): Result<Int> = runCatching {
        choreDao.deleteAllLogs()
        val householdId = prefsStore.prefsFlow.first().householdId
        var deletedCloud = 0
        if (householdId.isNotBlank()) {
            ensureAnonymousUser()
            val snaps = firestore.collection("households").document(householdId)
                .collection("activityLogs").get().await()
            val batch = firestore.batch()
            for (doc in snaps.documents) {
                batch.delete(doc.reference)
                deletedCloud++
            }
            if (deletedCloud > 0) batch.commit().await()
        }
        deletedCloud
    }

    suspend fun syncPendingAndPull(nowMs: Long = System.currentTimeMillis()): Result<Int> = runCatching {
        val prefs = prefsStore.prefsFlow.first()
        val householdId = prefs.householdId
        if (householdId.isBlank()) return@runCatching 0

        val uid = ensureAnonymousUser()
        registerMemberHeartbeat(householdId, uid, prefs.displayName, nowMs)

        // 1. Push pending chore updates to canonical path: households/{hh}/chores/{choreId}
        val pending = choreDao.getChoresBySyncStatus(SyncStatus.PENDING_UPLOAD)
        var syncedCount = 0

        for (local in pending) {
            val docRef = firestore.collection("households").document(householdId)
                .collection("chores").document(local.id)

            val resolvedWinner = firestore.runTransaction { tx ->
                val snapshot = tx.get(docRef)
                val winner = if (!snapshot.exists()) {
                    local.copy(syncStatus = SyncStatus.SYNCED)
                } else {
                    val remote = FirestoreMappers.choreFromDoc(snapshot)
                    if (remote != null) ConflictResolver.resolve(local, remote).winner else local.copy(syncStatus = SyncStatus.SYNCED)
                }
                tx.set(docRef, FirestoreMappers.choreToMap(winner))
                winner
            }.await()

            choreDao.upsertChore(resolvedWinner)
            syncedCount++
        }

        // 2. Push pending activity logs (strict Earlier Timestamp Wins for COMPLETED logs so duplicates never appear!)
        val pendingLogs = choreDao.getLogsBySyncStatus(SyncStatus.PENDING_UPLOAD)
        for (log in pendingLogs) {
            val logRef = firestore.collection("households").document(householdId)
                .collection("activityLogs").document(log.id)

            val winningLog = if (log.action == ActivityAction.COMPLETED.name && log.id.startsWith("done_")) {
                firestore.runTransaction { tx ->
                    val snap = tx.get(logRef)
                    val remote = if (snap.exists()) FirestoreMappers.logFromDoc(snap) else null
                    val winner = if (remote != null && remote.completedAtTimestamp > 0L && remote.completedAtTimestamp <= log.completedAtTimestamp) {
                        remote.copy(syncStatus = SyncStatus.SYNCED)
                    } else {
                        log.copy(syncStatus = SyncStatus.SYNCED)
                    }
                    tx.set(logRef, FirestoreMappers.logToMap(winner))
                    winner
                }.await()
            } else {
                val syncedLog = log.copy(syncStatus = SyncStatus.SYNCED)
                logRef.set(FirestoreMappers.logToMap(syncedLog)).await()
                syncedLog
            }
            choreDao.insertLog(winningLog)
        }

        // 3. Pull canonical live chores
        val remoteSnapshots = firestore.collection("households").document(householdId)
            .collection("chores").get().await()
        for (snap in remoteSnapshots.documents) {
            val remote = FirestoreMappers.choreFromDoc(snap) ?: continue
            mergeRemoteChoreIntoRoom(remote)
        }

        // 4. Pull remote activity logs (keeping only earliest completion per chore+cycle)
        val remoteLogs = firestore.collection("households").document(householdId)
            .collection("activityLogs").limit(250).get().await()
        for (snap in remoteLogs.documents) {
            val remote = FirestoreMappers.logFromDoc(snap) ?: continue
            mergeRemoteLogIntoRoom(remote)
        }

        syncedCount
    }

    private suspend fun mergeRemoteChoreIntoRoom(remote: ChoreEntity) {
        val local = choreDao.getChoreById(remote.id)
        val remoteCompletedEarlier = local != null && local.isCompleted && remote.isCompleted &&
            (remote.completedAtTimestamp ?: Long.MAX_VALUE) < (local.completedAtTimestamp ?: Long.MAX_VALUE)
        val contentChanged = local == null ||
            local.isCompleted != remote.isCompleted ||
            local.isDeleted != remote.isDeleted ||
            local.subTasks != remote.subTasks ||
            local.title != remote.title ||
            local.description != remote.description ||
            local.completedByUserId != remote.completedByUserId ||
            local.completedByName != remote.completedByName
        val remoteNewlyCompleted = local != null && !local.isCompleted && remote.isCompleted && !local.pendingUncheck
        val remoteNewlyDeleted = local != null && !local.isDeleted && remote.isDeleted
        val shouldUpdate = when {
            local == null -> true
            local.syncStatus == SyncStatus.PENDING_UPLOAD -> true
            !contentChanged -> false
            local.syncStatus == SyncStatus.SYNCED && (
                remote.lastUpdatedTimestamp > local.lastUpdatedTimestamp ||
                    remoteCompletedEarlier ||
                    remoteNewlyCompleted ||
                    remoteNewlyDeleted
                ) -> true
            else -> false
        }
        if (shouldUpdate) {
            val merged = if (local == null || local.syncStatus == SyncStatus.SYNCED) {
                if (local != null && remoteCompletedEarlier) {
                    ConflictResolver.resolve(local, remote).winner
                } else {
                    remote.copy(syncStatus = SyncStatus.SYNCED)
                }
            } else {
                ConflictResolver.resolve(local, remote).winner
            }
            choreDao.upsertChore(merged)
        }
    }

    private suspend fun mergeRemoteLogIntoRoom(remote: ChoreLogEntity) {
        val existing = choreDao.getLogById(remote.id)
        if (existing == null) {
            choreDao.insertLog(remote.copy(syncStatus = SyncStatus.SYNCED))
            return
        }
        // For deterministic COMPLETED logs ("done_..."), strictly keep whichever timestamp happened FIRST!
        if (remote.id.startsWith("done_") && remote.completedAtTimestamp > 0L) {
            if (remote.completedAtTimestamp < existing.completedAtTimestamp) {
                choreDao.insertLog(remote.copy(syncStatus = SyncStatus.SYNCED))
            } else if (existing.syncStatus == SyncStatus.PENDING_UPLOAD && existing.completedAtTimestamp > remote.completedAtTimestamp) {
                choreDao.insertLog(remote.copy(syncStatus = SyncStatus.SYNCED))
            }
        }
    }

    suspend fun createHousehold(): Result<String> = runCatching {
        val uid = ensureAnonymousUser()
        val chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        val code = (1..6).map { chars.random() }.joinToString("")
        val householdId = "hh_${UUID.randomUUID().toString().take(12)}"
        firestore.collection("inviteCodes").document(code).set(
            mapOf("householdId" to householdId, "createdAt" to System.currentTimeMillis())
        ).await()
        val name = prefsStore.prefsFlow.first().displayName
        prefsStore.saveHousehold(householdId, code)
        val active = choreDao.getAllChoresSnapshot()
        if (active.isNotEmpty()) {
            choreDao.upsertChores(active.map { it.copy(syncStatus = SyncStatus.PENDING_UPLOAD) })
        }
        registerMemberHeartbeat(householdId, uid, name, System.currentTimeMillis())
        syncPendingAndPull()
        code
    }

    suspend fun joinHouseholdByCode(rawCode: String): Result<String> = runCatching {
        val code = rawCode.trim().uppercase()
        require(code.length == 6) { "Enter a valid 6-character invite code." }
        val uid = ensureAnonymousUser()
        val doc = firestore.collection("inviteCodes").document(code).get().await()
        val householdId = doc.getString("householdId") ?: error("Invite code not found.")
        val name = prefsStore.prefsFlow.first().displayName
        prefsStore.saveHousehold(householdId, code)
        registerMemberHeartbeat(householdId, uid, name, System.currentTimeMillis())
        syncPendingAndPull()
        householdId
    }

    suspend fun updateDisplayName(name: String) {
        val clean = name.trim()
        require(clean.isNotBlank()) { "Please enter your name." }
        val prefs = prefsStore.prefsFlow.first()
        val uid = prefs.userId.ifBlank { ensureLocalUserId() }
        prefsStore.saveUserIdentity(uid, clean, markNameSet = true)
        if (prefs.householdId.isNotBlank()) {
            runCatching {
                val authUid = ensureAnonymousUser()
                registerMemberHeartbeat(prefs.householdId, authUid, clean, System.currentTimeMillis())
            }
        }
    }

    suspend fun updateThemeMode(mode: String) {
        prefsStore.saveThemeMode(mode)
    }

    suspend fun runRollover(nowMs: Long = System.currentTimeMillis()): Result<Int> = runCatching {
        val all = choreDao.getAllChoresSnapshot()
        val result = scheduleEngine.computeRollover(all, nowMs)
        if (result.resetCount > 0) choreDao.applyRollover(result.updatedChores, result.archivedLogs)
        result.resetCount
    }

    private suspend fun insertActivityLog(
        chore: ChoreEntity,
        action: ActivityAction,
        detail: String,
        userId: String,
        userName: String,
        nowMs: Long,
        paired: Boolean
    ) {
        val cycleId = scheduleEngine.buildCycleIdentifier(chore, nowMs)
        // Deterministic ID for COMPLETED logs so two phones finishing the same task produce ONLY ONE (earliest) log!
        val logId = if (action == ActivityAction.COMPLETED) {
            "done_${chore.id}_$cycleId".replace(Regex("[^a-zA-Z0-9_-]"), "")
        } else {
            "act_${UUID.randomUUID().toString().take(12)}"
        }

        if (action == ActivityAction.COMPLETED) {
            val existing = choreDao.getLogById(logId)
            if (existing != null && existing.completedAtTimestamp > 0L && existing.completedAtTimestamp <= nowMs) {
                // Earlier completion already recorded — do NOT overwrite with a later duplicate!
                return
            }
        }

        choreDao.insertLog(
            ChoreLogEntity(
                id = logId,
                choreId = chore.id,
                title = chore.batchLabel ?: chore.title,
                category = chore.category,
                recurrenceType = chore.recurrenceType,
                action = action.name,
                detail = detail,
                dateKey = scheduleEngine.localDateFromUtc(nowMs).toString(),
                cycleIdentifier = cycleId,
                completedByUserId = userId,
                completedByName = userName,
                completedAtTimestamp = nowMs,
                archivedAtTimestamp = nowMs,
                wasPendingUpload = paired,
                syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
            )
        )
    }

    private suspend fun registerMemberHeartbeat(
        householdId: String,
        userId: String,
        displayName: String,
        nowMs: Long
    ) {
        val manufacturer = Build.MANUFACTURER.orEmpty().replaceFirstChar { it.uppercase() }
        val model = Build.MODEL.orEmpty()
        val deviceName = if (model.startsWith(manufacturer, ignoreCase = true)) model else "$manufacturer $model".trim()
        val member = HouseholdMember(
            userId = userId,
            displayName = displayName.ifBlank { "Member" },
            deviceName = deviceName.ifBlank { "Android phone" },
            androidVersion = "Android ${Build.VERSION.RELEASE ?: ""}".trim(),
            appVersion = "v${BuildConfig.VERSION_NAME}",
            lastActiveAt = nowMs
        )
        runCatching {
            firestore.collection("households").document(householdId)
                .collection("members").document(userId)
                .set(FirestoreMappers.memberToMap(member)).await()
        }
    }

    private suspend fun ensureLocalUserId(): String {
        val existing = prefsStore.prefsFlow.first().userId
        if (existing.isNotBlank()) return existing
        val generated = auth.currentUser?.uid ?: "user_${UUID.randomUUID().toString().take(8)}"
        prefsStore.saveUserIdentity(generated, "")
        return generated
    }

    private suspend fun ensureAnonymousUser(): String {
        val existing = auth.currentUser?.uid
        if (existing != null) return existing
        val result = auth.signInAnonymously().await()
        val uid = result.user?.uid ?: "local_${UUID.randomUUID().toString().take(8)}"
        val currentName = prefsStore.prefsFlow.first().displayName
        prefsStore.saveUserIdentity(uid, currentName)
        return uid
    }
}
