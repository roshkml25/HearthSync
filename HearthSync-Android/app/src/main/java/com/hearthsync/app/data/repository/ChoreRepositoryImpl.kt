package com.hearthsync.app.data.repository

import android.os.Build
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.ListenerRegistration
import com.hearthsync.app.BuildConfig
import com.hearthsync.app.data.local.AppDatabase
import com.hearthsync.app.data.local.dao.ChoreDao
import com.hearthsync.app.data.local.entity.ActivityAction
import com.hearthsync.app.data.local.entity.ChoreCompletionEntity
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
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import java.time.LocalDate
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
    fun observeCompletions(): Flow<List<ChoreCompletionEntity>> = choreDao.observeAllCompletions()
    fun observeAllLogs(): Flow<List<ChoreLogEntity>> = choreDao.observeAllLogs()
    fun observePrefs(): Flow<UserPrefs> = prefsStore.prefsFlow
    fun observePendingUploadCount(): Flow<Int> = combine(
        choreDao.observePendingChoresCount(),
        choreDao.observePendingCompletionsCount()
    ) { choresPending, compPending -> choresPending + compPending }

    /** Live list of every connected phone in the household. */
    fun observeMembers(householdId: String): Flow<List<HouseholdMember>> = callbackFlow {
        if (householdId.isBlank()) {
            trySend(emptyList())
            close()
            return@callbackFlow
        }
        var closed = false
        var reg: ListenerRegistration? = null
        launch(Dispatchers.IO) {
            runCatching { ensureAnonymousUser() }
            if (closed) return@launch
            reg = firestore.collection("households").document(householdId)
                .collection("members")
                .addSnapshotListener { snap, err ->
                    if (closed || err != null || snap == null) return@addSnapshotListener
                    val list = snap.documents.mapNotNull { FirestoreMappers.memberFromDoc(it) }
                        .sortedByDescending { it.lastActiveAt }
                    trySend(list)
                }
        }
        awaitClose {
            closed = true
            reg?.remove()
        }
    }

    /**
     * Real-time Firestore listeners for chores, per-date completions, and activityLogs.
     * Auto-retries if auth or network wasn't ready yet so updates arrive within ~1 second!
     */
    fun observeRealtimeHouseholdSync(householdId: String): Flow<Unit> = callbackFlow {
        if (householdId.isBlank()) {
            close()
            return@callbackFlow
        }
        var closed = false
        var retryPending = false
        var choresReg: ListenerRegistration? = null
        var completionsReg: ListenerRegistration? = null
        var logsReg: ListenerRegistration? = null

        lateinit var attachListeners: () -> Unit

        fun scheduleRetry() {
            if (closed || retryPending) return
            retryPending = true
            launch(Dispatchers.IO) {
                delay(2500L)
                retryPending = false
                runCatching { ensureAnonymousUser() }
                if (!closed) attachListeners()
            }
        }

        attachListeners = {
            if (!closed) {
                choresReg?.remove()
                completionsReg?.remove()
                logsReg?.remove()
                val hhRef = firestore.collection("households").document(householdId)

                choresReg = hhRef.collection("chores").addSnapshotListener { snap, err ->
                    if (closed) return@addSnapshotListener
                    if (err != null) {
                        scheduleRetry()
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

                completionsReg = hhRef.collection("completions").addSnapshotListener { snap, err ->
                    if (closed) return@addSnapshotListener
                    if (err != null) {
                        scheduleRetry()
                        return@addSnapshotListener
                    }
                    if (snap == null) return@addSnapshotListener
                    launch(Dispatchers.IO) {
                        for (doc in snap.documents) {
                            val remote = FirestoreMappers.completionFromDoc(doc) ?: continue
                            mergeRemoteCompletionIntoRoom(remote)
                        }
                        trySend(Unit)
                    }
                }

                logsReg = hhRef.collection("activityLogs").limit(400).addSnapshotListener { snap, err ->
                    if (closed) return@addSnapshotListener
                    if (err != null) {
                        scheduleRetry()
                        return@addSnapshotListener
                    }
                    if (snap == null) return@addSnapshotListener
                    launch(Dispatchers.IO) {
                        for (doc in snap.documents) {
                            val remote = FirestoreMappers.logFromDoc(doc) ?: continue
                            mergeRemoteLogIntoRoom(remote)
                        }
                        trySend(Unit)
                    }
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
            completionsReg?.remove()
            logsReg?.remove()
        }
    }

    /** Seeds starter chores strictly ONCE and backfills legacy v3 completions into v4 chore_completions once. */
    suspend fun ensureSeededOnce() {
        val prefs = prefsStore.prefsFlow.first()
        if (!prefs.hasSeededDefaults) {
            if (choreDao.getTotalChoreRowCount() == 0) {
                choreDao.insertMissingChores(AppDatabase.defaultChores())
            }
            prefsStore.markSeededDefaults(true)
        }
        if (!prefs.hasBackfilledCompletionsV4) {
            val all = choreDao.getAllChoresSnapshot()
            val paired = prefs.householdId.isNotBlank()
            val backfilled = mutableListOf<ChoreCompletionEntity>()
            for (c in all) {
                if (!c.isCompleted && c.subTasks.none { it.isCompleted }) continue
                val dateKey = c.lastCompletedDateKey
                    ?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
                    ?: c.completedAtTimestamp?.let { scheduleEngine.localDateFromUtc(it) }
                    ?: LocalDate.now()
                val cycleKey = scheduleEngine.cycleKeyFor(c, dateKey)
                val compId = scheduleEngine.completionIdFor(c.id, cycleKey)
                if (choreDao.getCompletionById(compId) != null) continue
                backfilled += ChoreCompletionEntity(
                    id = compId,
                    choreId = c.id,
                    cycleKey = cycleKey,
                    completedDateKey = dateKey.toString(),
                    isCompleted = c.isCompleted,
                    completedByUserId = c.completedByUserId,
                    completedByName = c.completedByName,
                    completedAtTimestamp = c.completedAtTimestamp,
                    subTaskStates = c.subTasks,
                    lastUpdatedTimestamp = c.lastUpdatedTimestamp,
                    pendingUncheck = false,
                    syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
                )
            }
            if (backfilled.isNotEmpty()) choreDao.upsertCompletions(backfilled)
            prefsStore.markBackfilledV4(true)
        }
    }

    /** Toggles a chore specifically for the selected date's cycle (Weekend shares Sat+Sun automatically!). */
    suspend fun toggleChoreForDate(
        choreId: String,
        targetDate: LocalDate,
        nowMs: Long = System.currentTimeMillis()
    ): Result<String> = runCatching {
        require(!targetDate.isAfter(LocalDate.now())) {
            "You can preview future dates, but only check off chores for today or earlier."
        }
        val prefs = prefsStore.prefsFlow.first()
        val userId = prefs.userId.ifBlank { ensureLocalUserId() }
        val userName = prefs.displayName.ifBlank { "You" }
        val chore = choreDao.getChoreById(choreId) ?: error("Chore not found.")
        require(scheduleEngine.isChoreScheduledOnDate(chore, targetDate)) {
            "This chore is not scheduled on ${scheduleEngine.formatShortDate(targetDate)}."
        }

        val cycleKey = scheduleEngine.cycleKeyFor(chore, targetDate)
        val compId = scheduleEngine.completionIdFor(chore.id, cycleKey)
        val existing = choreDao.getCompletionById(compId)
        val resolved = scheduleEngine.resolveChoreForDate(chore, existing, targetDate)
        val nextCompleted = !resolved.isCompleted

        // Ownership lock: one partner cannot uncheck work marked complete by the other partner!
        if (!nextCompleted) {
            if (!resolved.completedByUserId.isNullOrBlank() && resolved.completedByUserId != userId) {
                error("Completed by ${resolved.completedByName ?: "your partner"} — only they can uncheck it.")
            }
            val partnerSub = resolved.subTasks.firstOrNull {
                it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != userId
            }
            if (partnerSub != null) {
                error("${partnerSub.completedByName ?: "Your partner"} already completed part of this chore.")
            }
        }

        val nextSubs = resolved.subTasks.map { sub ->
            if (nextCompleted && sub.isCompleted) {
                sub // Preserve original completer on already-checked subtasks
            } else {
                sub.copy(
                    isCompleted = nextCompleted,
                    completedByUserId = if (nextCompleted) userId else null,
                    completedByName = if (nextCompleted) userName else null,
                    completedAtTimestamp = if (nextCompleted) nowMs else null
                )
            }
        }
        val paired = prefs.householdId.isNotBlank()
        val updatedComp = ChoreCompletionEntity(
            id = compId,
            choreId = chore.id,
            cycleKey = cycleKey,
            completedDateKey = if (nextCompleted) targetDate.toString() else "",
            isCompleted = nextCompleted,
            completedByUserId = if (nextCompleted) userId else null,
            completedByName = if (nextCompleted) userName else null,
            completedAtTimestamp = if (nextCompleted) nowMs else null,
            subTaskStates = nextSubs,
            lastUpdatedTimestamp = nowMs,
            pendingUncheck = !nextCompleted,
            syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
        )
        choreDao.upsertCompletion(updatedComp)

        insertActivityLog(
            chore = chore,
            cycleKey = cycleKey,
            dateKey = targetDate.toString(),
            action = if (nextCompleted) ActivityAction.COMPLETED else ActivityAction.UNCHECKED,
            detail = if (nextCompleted) "Marked complete" else "Marked incomplete",
            userId = userId,
            userName = userName,
            nowMs = nowMs,
            paired = paired
        )
        compId
    }

    /** Toggles a subtask or laundry stage specifically for the selected date's cycle. */
    suspend fun toggleSubTaskForDate(
        choreId: String,
        subTaskId: String,
        targetDate: LocalDate,
        nowMs: Long = System.currentTimeMillis()
    ): Result<String> = runCatching {
        require(!targetDate.isAfter(LocalDate.now())) {
            "You can preview future dates, but only check off chores for today or earlier."
        }
        val prefs = prefsStore.prefsFlow.first()
        val userId = prefs.userId.ifBlank { ensureLocalUserId() }
        val userName = prefs.displayName.ifBlank { "You" }
        val chore = choreDao.getChoreById(choreId) ?: error("Chore not found.")
        require(scheduleEngine.isChoreScheduledOnDate(chore, targetDate)) {
            "This chore is not scheduled on ${scheduleEngine.formatShortDate(targetDate)}."
        }

        val cycleKey = scheduleEngine.cycleKeyFor(chore, targetDate)
        val compId = scheduleEngine.completionIdFor(chore.id, cycleKey)
        val existing = choreDao.getCompletionById(compId)
        val resolved = scheduleEngine.resolveChoreForDate(chore, existing, targetDate)
        val targetIndex = resolved.subTasks.indexOfFirst { it.id == subTaskId }
        if (targetIndex == -1) return@runCatching compId
        val targetSub = resolved.subTasks[targetIndex]
        val nextVal = !targetSub.isCompleted

        // Ownership lock
        if (!nextVal) {
            if (chore.recurrenceType == RecurrenceType.PIPELINE) {
                val lockedStage = resolved.subTasks.drop(targetIndex).firstOrNull {
                    it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != userId
                }
                if (lockedStage != null) {
                    error("${lockedStage.title} was completed by ${lockedStage.completedByName ?: "your partner"} — only they can uncheck it.")
                }
            } else if (!targetSub.completedByUserId.isNullOrBlank() && targetSub.completedByUserId != userId) {
                error("Completed by ${targetSub.completedByName ?: "your partner"} — only they can uncheck it.")
            }
        }

        val nextSubs = resolved.subTasks.mapIndexed { idx, sub ->
            if (chore.recurrenceType == RecurrenceType.PIPELINE) {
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
        val paired = prefs.householdId.isNotBlank()
        val updatedComp = ChoreCompletionEntity(
            id = compId,
            choreId = chore.id,
            cycleKey = cycleKey,
            completedDateKey = if (allDone) (resolved.completedDateKey ?: targetDate.toString()) else "",
            isCompleted = allDone,
            completedByUserId = if (allDone) (resolved.completedByUserId ?: userId) else null,
            completedByName = if (allDone) (resolved.completedByName ?: userName) else null,
            completedAtTimestamp = if (allDone) (resolved.completedAtTimestamp ?: nowMs) else null,
            subTaskStates = nextSubs,
            lastUpdatedTimestamp = nowMs,
            pendingUncheck = !allDone,
            syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
        )
        choreDao.upsertCompletion(updatedComp)

        insertActivityLog(
            chore = chore,
            cycleKey = cycleKey,
            dateKey = targetDate.toString(),
            action = if (nextVal) ActivityAction.SUBTASK_COMPLETED else ActivityAction.SUBTASK_UNCHECKED,
            detail = if (nextVal) "Completed: ${targetSub.title}" else "Unchecked: ${targetSub.title}",
            userId = userId,
            userName = userName,
            nowMs = nowMs,
            paired = paired
        )
        compId
    }

    suspend fun addCustomChore(
        title: String,
        category: String,
        description: String,
        recurrenceType: RecurrenceType,
        subTaskTitles: List<String> = emptyList(),
        scheduledDaysCsv: String = ChoreScheduleEngine.SCHEDULE_SUN_TUE_THU_SAT,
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
            scheduledDaysCsv = if (recurrenceType == RecurrenceType.ALTERNATE_DAY) scheduledDaysCsv else ChoreScheduleEngine.SCHEDULE_SUN_TUE_THU_SAT,
            subTasks = subs,
            lastResetTimestamp = scheduleEngine.startOfLocalDayUtc(LocalDate.now()),
            lastUpdatedTimestamp = nowMs,
            batchLabel = if (recurrenceType == RecurrenceType.PIPELINE) cleanTitle else null,
            isCustom = true,
            isDeleted = false,
            syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
        )
        choreDao.upsertChore(entity)
        insertActivityLog(
            chore = entity,
            cycleKey = scheduleEngine.cycleKeyFor(entity, LocalDate.now()),
            dateKey = LocalDate.now().toString(),
            action = ActivityAction.CREATED,
            detail = "Added to ${recurrenceType.name.lowercase().replace('_', ' ')}",
            userId = userId,
            userName = userName,
            nowMs = nowMs,
            paired = paired
        )
        entity
    }

    suspend fun updateChore(
        choreId: String,
        title: String,
        category: String,
        description: String,
        recurrenceType: RecurrenceType,
        subTaskTitles: List<String>,
        scheduledDaysCsv: String = ChoreScheduleEngine.SCHEDULE_SUN_TUE_THU_SAT,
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
            scheduledDaysCsv = if (recurrenceType == RecurrenceType.ALTERNATE_DAY) scheduledDaysCsv else existing.scheduledDaysCsv,
            batchLabel = if (recurrenceType == RecurrenceType.PIPELINE) cleanTitle else null,
            subTasks = nextSubs,
            lastUpdatedTimestamp = nowMs,
            syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
        )
        choreDao.upsertChore(updated)
        insertActivityLog(
            chore = updated,
            cycleKey = scheduleEngine.cycleKeyFor(updated, LocalDate.now()),
            dateKey = LocalDate.now().toString(),
            action = ActivityAction.EDITED,
            detail = "Updated chore details",
            userId = userId,
            userName = userName,
            nowMs = nowMs,
            paired = paired
        )
        updated
    }

    /** Soft-deletes a chore unless the other partner completed it (or a subtask) on the selected cycle. */
    suspend fun deleteChore(
        choreId: String,
        targetDate: LocalDate = LocalDate.now(),
        nowMs: Long = System.currentTimeMillis()
    ): Result<Unit> = runCatching {
        val prefs = prefsStore.prefsFlow.first()
        val userId = prefs.userId.ifBlank { ensureLocalUserId() }
        val userName = prefs.displayName.ifBlank { "You" }
        val paired = prefs.householdId.isNotBlank()
        val existing = choreDao.getChoreById(choreId) ?: return@runCatching

        val cycleKey = scheduleEngine.cycleKeyFor(existing, targetDate)
        val comp = choreDao.getCompletionById(scheduleEngine.completionIdFor(choreId, cycleKey))
        if (comp != null) {
            if (comp.isCompleted && !comp.completedByUserId.isNullOrBlank() && comp.completedByUserId != userId) {
                error("Cannot remove a chore completed by ${comp.completedByName ?: "your partner"}.")
            }
            val partnerSub = comp.subTaskStates.firstOrNull {
                it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != userId
            }
            if (partnerSub != null) {
                error("Cannot remove — ${partnerSub.completedByName ?: "your partner"} already completed part of this chore.")
            }
        }

        val tombstone = existing.copy(
            isDeleted = true,
            lastUpdatedTimestamp = nowMs,
            syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
        )
        choreDao.upsertChore(tombstone)
        insertActivityLog(
            chore = existing,
            cycleKey = cycleKey,
            dateKey = targetDate.toString(),
            action = ActivityAction.DELETED,
            detail = "Removed chore",
            userId = userId,
            userName = userName,
            nowMs = nowMs,
            paired = paired
        )
    }

    /** Direct fast push of one chore template and/or one completion + pending logs (no WorkManager delay). */
    suspend fun pushImmediately(choreId: String? = null, completionId: String? = null): Result<Unit> = runCatching {
        val householdId = prefsStore.prefsFlow.first().householdId
        if (householdId.isBlank()) return@runCatching
        ensureAnonymousUser()
        val hhRef = firestore.collection("households").document(householdId)

        if (choreId != null) {
            val local = choreDao.getChoreById(choreId)
            if (local != null) {
                val docRef = hhRef.collection("chores").document(local.id)
                val winner = firestore.runTransaction { tx ->
                    val snap = tx.get(docRef)
                    val remote = if (snap.exists()) FirestoreMappers.choreFromDoc(snap) else null
                    val w = if (remote != null) ConflictResolver.resolve(local, remote).winner else local.copy(syncStatus = SyncStatus.SYNCED)
                    tx.set(docRef, FirestoreMappers.choreToMap(w))
                    w
                }.await()
                choreDao.upsertChore(winner)
            }
        }

        if (completionId != null) {
            val localComp = choreDao.getCompletionById(completionId)
            if (localComp != null) {
                val compRef = hhRef.collection("completions").document(localComp.id)
                val winner = firestore.runTransaction { tx ->
                    val snap = tx.get(compRef)
                    val remote = if (snap.exists()) FirestoreMappers.completionFromDoc(snap) else null
                    val w = if (remote != null) ConflictResolver.resolveCompletion(localComp, remote).winner else localComp.copy(syncStatus = SyncStatus.SYNCED)
                    tx.set(compRef, FirestoreMappers.completionToMap(w))
                    w
                }.await()
                choreDao.upsertCompletion(winner)
            }
        }

        pushPendingLogs(hhRef)
    }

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
        val hhRef = firestore.collection("households").document(householdId)
        var syncedCount = 0

        // 1. Push pending chore templates
        for (local in choreDao.getChoresBySyncStatus(SyncStatus.PENDING_UPLOAD)) {
            val docRef = hhRef.collection("chores").document(local.id)
            val winner = firestore.runTransaction { tx ->
                val snap = tx.get(docRef)
                val remote = if (snap.exists()) FirestoreMappers.choreFromDoc(snap) else null
                val w = if (remote != null) ConflictResolver.resolve(local, remote).winner else local.copy(syncStatus = SyncStatus.SYNCED)
                tx.set(docRef, FirestoreMappers.choreToMap(w))
                w
            }.await()
            choreDao.upsertChore(winner)
            syncedCount++
        }

        // 2. Push pending per-date completions
        for (local in choreDao.getCompletionsBySyncStatus(SyncStatus.PENDING_UPLOAD)) {
            val compRef = hhRef.collection("completions").document(local.id)
            val winner = firestore.runTransaction { tx ->
                val snap = tx.get(compRef)
                val remote = if (snap.exists()) FirestoreMappers.completionFromDoc(snap) else null
                val w = if (remote != null) ConflictResolver.resolveCompletion(local, remote).winner else local.copy(syncStatus = SyncStatus.SYNCED)
                tx.set(compRef, FirestoreMappers.completionToMap(w))
                w
            }.await()
            choreDao.upsertCompletion(winner)
            syncedCount++
        }

        // 3. Push pending logs
        pushPendingLogs(hhRef)

        // 4. Pull chores
        val remoteChores = hhRef.collection("chores").get().await()
        for (doc in remoteChores.documents) {
            FirestoreMappers.choreFromDoc(doc)?.let { mergeRemoteChoreIntoRoom(it) }
        }

        // 5. Pull per-date completions
        val remoteComps = hhRef.collection("completions").get().await()
        for (doc in remoteComps.documents) {
            FirestoreMappers.completionFromDoc(doc)?.let { mergeRemoteCompletionIntoRoom(it) }
        }

        // 6. Pull logs
        val remoteLogs = hhRef.collection("activityLogs").limit(400).get().await()
        for (doc in remoteLogs.documents) {
            FirestoreMappers.logFromDoc(doc)?.let { mergeRemoteLogIntoRoom(it) }
        }

        syncedCount
    }

    private suspend fun pushPendingLogs(hhRef: com.google.firebase.firestore.DocumentReference) {
        for (log in choreDao.getLogsBySyncStatus(SyncStatus.PENDING_UPLOAD)) {
            val logRef = hhRef.collection("activityLogs").document(log.id)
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
                val synced = log.copy(syncStatus = SyncStatus.SYNCED)
                logRef.set(FirestoreMappers.logToMap(synced)).await()
                synced
            }
            choreDao.insertLog(winningLog)
        }
    }

    private suspend fun mergeRemoteChoreIntoRoom(remote: ChoreEntity) {
        val local = choreDao.getChoreById(remote.id)
        val shouldUpdate = when {
            local == null -> true
            local.syncStatus == SyncStatus.PENDING_UPLOAD -> true
            local.isDeleted != remote.isDeleted && remote.isDeleted -> true
            remote.lastUpdatedTimestamp > local.lastUpdatedTimestamp -> true
            else -> false
        }
        if (shouldUpdate) {
            val merged = if (local == null || local.syncStatus == SyncStatus.SYNCED) {
                remote.copy(syncStatus = SyncStatus.SYNCED)
            } else {
                ConflictResolver.resolve(local, remote).winner
            }
            choreDao.upsertChore(merged)
        }
    }

    private suspend fun mergeRemoteCompletionIntoRoom(remote: ChoreCompletionEntity) {
        val local = choreDao.getCompletionById(remote.id)
        if (local == null) {
            choreDao.upsertCompletion(remote.copy(syncStatus = SyncStatus.SYNCED))
            return
        }
        val remoteEarlier = local.isCompleted && remote.isCompleted &&
            (remote.completedAtTimestamp ?: Long.MAX_VALUE) < (local.completedAtTimestamp ?: Long.MAX_VALUE)
        val contentChanged = local.isCompleted != remote.isCompleted ||
            local.subTaskStates != remote.subTaskStates ||
            local.completedByUserId != remote.completedByUserId ||
            local.completedDateKey != remote.completedDateKey
        val shouldUpdate = local.syncStatus == SyncStatus.PENDING_UPLOAD ||
            (contentChanged && (
                remote.lastUpdatedTimestamp > local.lastUpdatedTimestamp ||
                    remoteEarlier ||
                    (!local.isCompleted && remote.isCompleted && !local.pendingUncheck)
                ))
        if (shouldUpdate) {
            val merged = ConflictResolver.resolveCompletion(local, remote).winner
            choreDao.upsertCompletion(merged)
        }
    }

    private suspend fun mergeRemoteLogIntoRoom(remote: ChoreLogEntity) {
        val existing = choreDao.getLogById(remote.id)
        if (existing == null) {
            choreDao.insertLog(remote.copy(syncStatus = SyncStatus.SYNCED))
            return
        }
        if (remote.id.startsWith("done_") && remote.completedAtTimestamp > 0L) {
            if (remote.completedAtTimestamp < existing.completedAtTimestamp) {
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
        val existingComps = choreDao.observeAllCompletions().first()
        if (existingComps.isNotEmpty()) {
            choreDao.upsertCompletions(existingComps.map { it.copy(syncStatus = SyncStatus.PENDING_UPLOAD) })
        }
        val existingLogs = choreDao.observeAllLogs().first()
        if (existingLogs.isNotEmpty()) {
            choreDao.insertLogs(existingLogs.map { it.copy(syncStatus = SyncStatus.PENDING_UPLOAD) })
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

    private suspend fun insertActivityLog(
        chore: ChoreEntity,
        cycleKey: String,
        dateKey: String,
        action: ActivityAction,
        detail: String,
        userId: String,
        userName: String,
        nowMs: Long,
        paired: Boolean
    ) {
        val logId = if (action == ActivityAction.COMPLETED) {
            "done_${chore.id}_$cycleKey".replace(Regex("[^a-zA-Z0-9_-]"), "")
        } else {
            "act_${UUID.randomUUID().toString().take(12)}"
        }
        if (action == ActivityAction.COMPLETED) {
            val existing = choreDao.getLogById(logId)
            if (existing != null && existing.completedAtTimestamp > 0L && existing.completedAtTimestamp <= nowMs) {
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
                dateKey = dateKey,
                cycleIdentifier = cycleKey,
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
