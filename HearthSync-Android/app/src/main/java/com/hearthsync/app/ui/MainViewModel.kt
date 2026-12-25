package com.hearthsync.app.ui

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.ChoreLogEntity
import com.hearthsync.app.data.local.entity.HouseholdMember
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.preferences.UserPrefs
import com.hearthsync.app.data.remote.AppReleaseInfo
import com.hearthsync.app.data.remote.AppUpdateManager
import com.hearthsync.app.data.remote.NetworkMonitor
import com.hearthsync.app.data.remote.UpdateCheckResult
import com.hearthsync.app.data.repository.ChoreRepositoryImpl
import com.hearthsync.app.worker.SyncChoresWorker
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface UpdateUiState {
    data object Idle : UpdateUiState
    data object Checking : UpdateUiState
    data object UpToDate : UpdateUiState
    data class Available(val release: AppReleaseInfo) : UpdateUiState
    data class Downloading(val message: String) : UpdateUiState
    data class Error(val message: String) : UpdateUiState
}

/** Preserves every character typed in the Add / Edit Chore window even if the user navigates back and returns. */
data class ChoreDraft(
    val editingChoreId: String? = null,
    val title: String = "",
    val category: String = "Home",
    val description: String = "",
    val subTasksRaw: String = "",
    val type: RecurrenceType = RecurrenceType.DAILY,
    val hasUserEdits: Boolean = false
)

private data class CoreDataBundle(
    val chores: List<ChoreEntity>,
    val logs: List<ChoreLogEntity>,
    val prefs: UserPrefs,
    val members: List<HouseholdMember>,
    val isOnline: Boolean
)

private data class UiControlBundle(
    val pending: Int,
    val isSyncing: Boolean,
    val toast: String?,
    val update: UpdateUiState,
    val historyMode: String
)

private data class DraftBundle(
    val choreDraft: ChoreDraft,
    val joinCodeDraft: String,
    val displayNameDraft: String,
    val prefsLoaded: Boolean
)

data class HearthSyncUiState(
    val todayPriority: List<ChoreEntity> = emptyList(),
    val laundryPipelines: List<ChoreEntity> = emptyList(),
    val weekendChores: List<ChoreEntity> = emptyList(),
    val logs: List<ChoreLogEntity> = emptyList(),
    val members: List<HouseholdMember> = emptyList(),
    val prefs: UserPrefs = UserPrefs(),
    val prefsLoaded: Boolean = false,
    val dailyDone: Int = 0,
    val dailyTotal: Int = 0,
    val weekendDone: Int = 0,
    val weekendTotal: Int = 0,
    val allEodDone: Boolean = false,
    val isOnline: Boolean = true,
    val isPaired: Boolean = false,
    val pendingUploadCount: Int = 0,
    val isSyncing: Boolean = false,
    val updateState: UpdateUiState = UpdateUiState.Idle,
    val historyMode: String = "DAY",
    val choreDraft: ChoreDraft = ChoreDraft(),
    val joinCodeDraft: String = "",
    val displayNameDraft: String = "",
    val toastMessage: String? = null
)

@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class MainViewModel @Inject constructor(
    @ApplicationContext private val context: Context,
    private val repository: ChoreRepositoryImpl,
    private val networkMonitor: NetworkMonitor,
    private val updateManager: AppUpdateManager
) : ViewModel() {

    private val lastTapMs = mutableMapOf<String, Long>()
    private val isSyncingFlow = MutableStateFlow(false)
    private val toastFlow = MutableStateFlow<String?>(null)
    private val updateFlow = MutableStateFlow<UpdateUiState>(UpdateUiState.Idle)
    private val historyModeFlow = MutableStateFlow("DAY")
    private val choreDraftFlow = MutableStateFlow(ChoreDraft())
    private val joinCodeDraftFlow = MutableStateFlow("")
    private val displayNameDraftFlow = MutableStateFlow("")
    private val prefsLoadedFlow = MutableStateFlow(false)
    private var nameInitialized = false

    private val membersFlow = repository.observePrefs()
        .map { it.householdId }
        .distinctUntilChanged()
        .flatMapLatest { hhId -> repository.observeMembers(hhId) }

    init {
        viewModelScope.launch {
            repository.observePrefs().collect { p ->
                prefsLoadedFlow.value = true
                if (!nameInitialized && p.hasSetProfileName && p.displayName.isNotBlank()) {
                    displayNameDraftFlow.value = p.displayName
                    nameInitialized = true
                }
            }
        }
        // Live real-time Firestore listeners for BOTH chores & activityLogs whenever paired!
        repository.observePrefs()
            .map { it.householdId }
            .distinctUntilChanged()
            .flatMapLatest { hhId -> repository.observeRealtimeHouseholdSync(hhId) }
            .launchIn(viewModelScope)
    }

    private val coreFlow = combine(
        repository.observeChores(),
        repository.observeAllLogs(),
        repository.observePrefs(),
        membersFlow,
        networkMonitor.isOnline
    ) { chores, logs, prefs, members, online ->
        CoreDataBundle(chores, logs, prefs, members, online)
    }

    private val controlsFlow = combine(
        repository.observePendingUploadCount(),
        isSyncingFlow,
        toastFlow,
        updateFlow,
        historyModeFlow
    ) { pending, syncing, toast, update, historyMode ->
        UiControlBundle(pending, syncing, toast, update, historyMode)
    }

    private val draftsFlow = combine(
        choreDraftFlow,
        joinCodeDraftFlow,
        displayNameDraftFlow,
        prefsLoadedFlow
    ) { draft, joinCode, nameDraft, prefsLoaded ->
        DraftBundle(draft, joinCode, nameDraft, prefsLoaded)
    }

    val uiState: StateFlow<HearthSyncUiState> = combine(coreFlow, controlsFlow, draftsFlow) { core, ctrl, drafts ->
        val priority = core.chores.filter { it.recurrenceType == RecurrenceType.DAILY || it.recurrenceType == RecurrenceType.ALTERNATE_DAY }
        val laundry = core.chores.filter { it.recurrenceType == RecurrenceType.PIPELINE }
        val weekend = core.chores.filter { it.recurrenceType == RecurrenceType.WEEKEND }
        val dailyOnly = core.chores.filter { it.recurrenceType == RecurrenceType.DAILY }
        val eodDone = dailyOnly.filter { it.isEodRequired }.let { it.isNotEmpty() && it.all { c -> c.isCompleted } }

        HearthSyncUiState(
            todayPriority = priority,
            laundryPipelines = laundry,
            weekendChores = weekend,
            logs = core.logs,
            members = core.members,
            prefs = core.prefs,
            prefsLoaded = drafts.prefsLoaded,
            dailyDone = dailyOnly.count { it.isCompleted },
            dailyTotal = dailyOnly.size,
            weekendDone = weekend.count { it.isCompleted },
            weekendTotal = weekend.size,
            allEodDone = eodDone,
            isOnline = core.isOnline,
            isPaired = core.prefs.householdId.isNotBlank(),
            pendingUploadCount = ctrl.pending,
            isSyncing = ctrl.isSyncing,
            updateState = ctrl.update,
            historyMode = ctrl.historyMode,
            choreDraft = drafts.choreDraft,
            joinCodeDraft = drafts.joinCodeDraft,
            displayNameDraft = drafts.displayNameDraft,
            toastMessage = ctrl.toast
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), HearthSyncUiState())

    fun clearToast() { toastFlow.value = null }

    fun setHistoryMode(mode: String) { historyModeFlow.value = mode }
    fun setJoinCodeDraft(code: String) { joinCodeDraftFlow.value = code.uppercase().take(6) }
    fun setDisplayNameDraft(name: String) { displayNameDraftFlow.value = name }

    fun openAddDraft(defaultType: RecurrenceType) {
        val current = choreDraftFlow.value
        // Keep unsaved new-chore draft intact if user pressed Back earlier!
        if (current.editingChoreId == null && current.hasUserEdits) {
            return
        }
        choreDraftFlow.value = ChoreDraft(type = defaultType)
    }

    fun openEditDraft(chore: ChoreEntity) {
        choreDraftFlow.value = ChoreDraft(
            editingChoreId = chore.id,
            title = if (chore.recurrenceType == RecurrenceType.PIPELINE) (chore.batchLabel ?: chore.title) else chore.title,
            category = chore.category,
            description = chore.description,
            subTasksRaw = chore.subTasks.joinToString("\n") { it.title },
            type = chore.recurrenceType,
            hasUserEdits = false
        )
    }

    fun updateChoreDraft(
        title: String? = null,
        category: String? = null,
        description: String? = null,
        subTasksRaw: String? = null,
        type: RecurrenceType? = null
    ) {
        val cur = choreDraftFlow.value
        choreDraftFlow.value = cur.copy(
            title = title ?: cur.title,
            category = category ?: cur.category,
            description = description ?: cur.description,
            subTasksRaw = subTasksRaw ?: cur.subTasksRaw,
            type = type ?: cur.type,
            hasUserEdits = true
        )
    }

    fun clearChoreDraft() {
        choreDraftFlow.value = ChoreDraft()
    }

    fun saveChoreDraft(onSuccess: () -> Unit) {
        val d = choreDraftFlow.value
        val subs = d.subTasksRaw.lines().map { it.trim() }.filter { it.isNotEmpty() }
        viewModelScope.launch {
            val result = if (d.editingChoreId == null) {
                repository.addCustomChore(d.title, d.category, d.description, d.type, subs)
            } else {
                repository.updateChore(d.editingChoreId, d.title, d.category, d.description, d.type, subs)
            }
            result.onSuccess { saved ->
                toastFlow.value = if (d.editingChoreId == null) {
                    if (d.type == RecurrenceType.PIPELINE) "Started new laundry batch." else "Added \"${d.title.trim()}\""
                } else {
                    "Updated \"${d.title.trim()}\""
                }
                choreDraftFlow.value = ChoreDraft()
                if (uiState.value.isPaired) pushOrQueue(saved.id)
                onSuccess()
            }.onFailure {
                toastFlow.value = it.message ?: "Enter a chore name."
            }
        }
    }

    fun onToggleChore(choreId: String) {
        val now = System.currentTimeMillis()
        if (now - (lastTapMs[choreId] ?: 0L) < 200L) return
        lastTapMs[choreId] = now
        viewModelScope.launch {
            repository.toggleChoreLocal(choreId, now).onSuccess {
                if (uiState.value.isPaired) pushOrQueue(choreId)
            }.onFailure { toastFlow.value = it.message ?: "Could not update chore." }
        }
    }

    fun onToggleSubTask(choreId: String, subTaskId: String) {
        val key = "${choreId}_$subTaskId"
        val now = System.currentTimeMillis()
        if (now - (lastTapMs[key] ?: 0L) < 180L) return
        lastTapMs[key] = now
        viewModelScope.launch {
            repository.toggleSubTaskLocal(choreId, subTaskId, now).onSuccess {
                if (uiState.value.isPaired) pushOrQueue(choreId)
            }.onFailure { toastFlow.value = it.message ?: "Could not update subtask." }
        }
    }

    fun onDeleteChore(choreId: String) {
        viewModelScope.launch {
            repository.deleteChore(choreId).onSuccess {
                toastFlow.value = "Chore removed."
                if (uiState.value.isPaired) pushOrQueue(choreId)
            }.onFailure { toastFlow.value = it.message ?: "Could not remove chore." }
        }
    }

    /** Push straight to Firestore right away (~200ms); fall back to WorkManager only if offline/failed. */
    private fun pushOrQueue(choreId: String) {
        viewModelScope.launch {
            repository.pushChoreImmediately(choreId)
                .onFailure { SyncChoresWorker.enqueue(context) }
        }
    }

    fun onSilentRefresh() {
        if (!uiState.value.isPaired || isSyncingFlow.value) return
        viewModelScope.launch {
            isSyncingFlow.value = true
            runCatching { repository.syncPendingAndPull() }
            isSyncingFlow.value = false
        }
    }

    fun onClearAllLogs() {
        viewModelScope.launch {
            repository.clearAllLogs()
                .onSuccess { cloudDeleted ->
                    toastFlow.value = if (cloudDeleted > 0) "Cleared all local & cloud logs ($cloudDeleted)." else "Cleared all local logs."
                }
                .onFailure {
                    toastFlow.value = "Local logs cleared; cloud delete failed (update Firestore Rules)."
                }
        }
    }

    fun onSyncNow() {
        if (!uiState.value.isPaired) {
            toastFlow.value = "Pair your household in the Household tab to sync across phones."
            return
        }
        viewModelScope.launch {
            isSyncingFlow.value = true
            repository.syncPendingAndPull()
                .onSuccess { count -> toastFlow.value = if (count > 0) "Synced $count update(s)." else "All caught up." }
                .onFailure { toastFlow.value = "Sync failed — check internet & Firestore Rules." }
            isSyncingFlow.value = false
        }
    }

    fun onCreateHousehold() {
        viewModelScope.launch {
            isSyncingFlow.value = true
            repository.createHousehold()
                .onSuccess { code -> toastFlow.value = "Household created! Code: $code" }
                .onFailure { toastFlow.value = it.message ?: "Could not create household." }
            isSyncingFlow.value = false
        }
    }

    fun onJoinHousehold() {
        val code = joinCodeDraftFlow.value
        viewModelScope.launch {
            isSyncingFlow.value = true
            repository.joinHouseholdByCode(code)
                .onSuccess {
                    joinCodeDraftFlow.value = ""
                    toastFlow.value = "Paired successfully! Syncing..."
                }
                .onFailure { toastFlow.value = it.message ?: "Could not join household." }
            isSyncingFlow.value = false
        }
    }

    fun onSaveDisplayName() {
        saveDisplayNameInternal(displayNameDraftFlow.value)
    }

    fun onSubmitProfileName(name: String) {
        saveDisplayNameInternal(name)
    }

    private fun saveDisplayNameInternal(rawName: String) {
        val name = rawName.trim()
        if (name.isBlank()) {
            toastFlow.value = "Please enter your name."
            return
        }
        displayNameDraftFlow.value = name
        nameInitialized = true
        viewModelScope.launch {
            runCatching { repository.updateDisplayName(name) }
                .onSuccess { toastFlow.value = "Profile name saved — synced to partner." }
                .onFailure { toastFlow.value = it.message ?: "Please enter your name." }
        }
    }

    fun onSetTheme(mode: String) {
        viewModelScope.launch { repository.updateThemeMode(mode) }
    }

    fun onCheckForUpdates() {
        viewModelScope.launch {
            updateFlow.value = UpdateUiState.Checking
            updateFlow.value = when (val result = updateManager.checkForUpdate()) {
                is UpdateCheckResult.UpToDate -> UpdateUiState.UpToDate
                is UpdateCheckResult.UpdateAvailable -> UpdateUiState.Available(result.release)
                is UpdateCheckResult.Error -> UpdateUiState.Error(result.message)
            }
        }
    }

    fun onDownloadUpdate(release: AppReleaseInfo) {
        updateFlow.value = UpdateUiState.Downloading("Starting download...")
        updateManager.downloadAndInstall(release) { status ->
            updateFlow.value = UpdateUiState.Downloading(status)
        }
    }
}
