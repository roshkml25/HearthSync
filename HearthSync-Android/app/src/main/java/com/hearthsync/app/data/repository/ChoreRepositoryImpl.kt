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
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.first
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

    /** Seeds the 8 starter chores strictly ONCE so deleting boilerplate chores never resurrects them. */
    suspend fun ensureSeededOnce() {
        val prefs = prefsStore.prefsFlow.first()
        if (!prefs.hasSeededDefaults) {
            if (choreDao.getTotalChoreRowCount() == 0) {
                choreDao.insertMissingChores(AppDatabase.defaultChores())
            }
            prefsStore.markSeededDefaults(true)
        }
    }

    suspend fun restoreStarterChores(nowMs: Long = System.currentTimeMillis()): Result<Unit> = runCatching {
        val prefs = prefsStore.prefsFlow.first()
        val paired = prefs.householdId.isNotBlank()
        val defaults = AppDatabase.defaultChores(nowMs).map {
            it.copy(
                isDeleted = false,
                lastUpdatedTimestamp = nowMs,
                syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
            )
        }
        choreDao.upsertChores(defaults)
        prefsStore.markSeededDefaults(true)
    }

    suspend fun toggleChoreLocal(choreId: String, nowMs: Long = System.currentTimeMillis()): Result<ChoreEntity> =
        runCatching {
            val prefs = prefsStore.prefsFlow.first()
            val userId = prefs.userId.ifBlank { ensureLocalUserId() }
            val userName = prefs.displayName.ifBlank { "You" }
            val current = choreDao.getChoreById(choreId) ?: error("Chore not found: $choreId")
            val nextCompleted = !current.isCompleted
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
                    it.copy(
                        isCompleted = nextCompleted,
                        completedByUserId = if (nextCompleted) userId else null,
                        completedByName = if (nextCompleted) userName else null,
                        completedAtTimestamp = if (nextCompleted) nowMs else null
                    )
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
        val nextVal = !current.subTasks[targetIndex].isCompleted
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
            completedByUserId = if (allDone) userId else null,
            completedByName = if (allDone) userName else null,
            completedAtTimestamp = if (allDone) nowMs else null,
            lastUpdatedTimestamp = nowMs,
            lastCompletedDateKey = if (allDone) todayKey else null,
            pendingUncheck = !allDone,
            syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
        )
        choreDao.upsertChore(updated)
        val stageTitle = current.subTasks[targetIndex].title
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

    /** Soft-deletes ANY chore using a tombstone so it stays deleted and removes on partner's phone too. */
    suspend fun deleteChore(choreId: String, nowMs: Long = System.currentTimeMillis()): Result<Unit> = runCatching {
        val prefs = prefsStore.prefsFlow.first()
        val userId = prefs.userId.ifBlank { ensureLocalUserId() }
        val userName = prefs.displayName.ifBlank { "You" }
        val paired = prefs.householdId.isNotBlank()
        val existing = choreDao.getChoreById(choreId) ?: return@runCatching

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

        // 2. Push pending activity logs
        val pendingLogs = choreDao.getLogsBySyncStatus(SyncStatus.PENDING_UPLOAD)
        for (log in pendingLogs) {
            val syncedLog = log.copy(syncStatus = SyncStatus.SYNCED)
            firestore.collection("households").document(householdId)
                .collection("activityLogs").document(log.id)
                .set(FirestoreMappers.logToMap(syncedLog)).await()
            choreDao.insertLog(syncedLog)
        }

        // 3. Pull canonical live chores (only overwrite local if remote is genuinely newer or local is empty)
        val remoteSnapshots = firestore.collection("households").document(householdId)
            .collection("chores").get().await()
        for (snap in remoteSnapshots.documents) {
            val remote = FirestoreMappers.choreFromDoc(snap) ?: continue
            val local = choreDao.getChoreById(remote.id)
            val shouldUpdate = when {
                local == null -> true
                local.syncStatus == SyncStatus.SYNCED && remote.lastUpdatedTimestamp > local.lastUpdatedTimestamp -> true
                local.syncStatus == SyncStatus.PENDING_UPLOAD -> true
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

        // 4. Pull remote activity logs
        val remoteLogs = firestore.collection("households").document(householdId)
            .collection("activityLogs").limit(200).get().await()
        val parsedLogs = remoteLogs.documents.mapNotNull { FirestoreMappers.logFromDoc(it) }
        if (parsedLogs.isNotEmpty()) choreDao.insertLogs(parsedLogs)

        syncedCount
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
        // Mark all existing local chores for initial upload into the new shared household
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
        val clean = name.trim().ifBlank { "You" }
        val prefs = prefsStore.prefsFlow.first()
        val uid = prefs.userId.ifBlank { ensureLocalUserId() }
        prefsStore.saveUserIdentity(uid, clean)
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
        choreDao.insertLog(
            ChoreLogEntity(
                id = "act_${UUID.randomUUID().toString().take(12)}",
                choreId = chore.id,
                title = chore.batchLabel ?: chore.title,
                category = chore.category,
                recurrenceType = chore.recurrenceType,
                action = action.name,
                detail = detail,
                dateKey = scheduleEngine.localDateFromUtc(nowMs).toString(),
                cycleIdentifier = scheduleEngine.buildCycleIdentifier(chore, nowMs),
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
        prefsStore.saveUserIdentity(generated, "You")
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
