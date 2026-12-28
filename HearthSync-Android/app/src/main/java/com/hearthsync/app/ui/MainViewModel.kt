package com.hearthsync.app.ui

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.hearthsync.app.data.local.entity.ChoreCompletionEntity
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.ChoreLogEntity
import com.hearthsync.app.data.local.entity.HouseholdMember
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.preferences.UserPrefs
import com.hearthsync.app.data.remote.AppReleaseInfo
import com.hearthsync.app.data.remote.AppUpdateManager
import com.hearthsync.app.data.remote.NetworkMonitor
import com.hearthsync.app.data.remote.UpdateCheckResult
import com.hearthsync.app.data.remote.UpdateProgressEvent
import com.hearthsync.app.data.repository.ChoreRepositoryImpl
import com.hearthsync.app.domain.engine.ChoreScheduleEngine
import com.hearthsync.app.domain.engine.ResolvedChoreItem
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
import java.io.File
import java.time.LocalDate
import javax.inject.Inject

sealed interface UpdateUiState {
    data object Idle : UpdateUiState
    data object Checking : UpdateUiState
    data object UpToDate : UpdateUiState
    data class Available(val release: AppReleaseInfo) : UpdateUiState
    data class Downloading(
        val progress: Float,
        val message: String,
        val release: AppReleaseInfo
    ) : UpdateUiState
    data class ReadyToInstall(
        val apkFile: File,
        val versionName: String,
        val needsPermission: Boolean
    ) : UpdateUiState
    data class Error(
        val message: String,
        val release: AppReleaseInfo? = null
    ) : UpdateUiState
}

/** Preserves every character typed in the Add / Edit Chore window even if the user navigates back and returns. */
data class ChoreDraft(
    val editingChoreId: String? = null,
    val title: String = "",
    val category: String = "Home",
    val description: String = "",
    val subTasksRaw: String = "",
    val type: RecurrenceType = RecurrenceType.DAILY,
    val scheduledDaysCsv: String = ChoreScheduleEngine.SCHEDULE_SUN_TUE_THU_SAT,
    val hasUserEdits: Boolean = false
)

private data class CoreDataBundle(
    val chores: List<ChoreEntity>,
    val completions: List<ChoreCompletionEntity>,
    val logs: List<ChoreLogEntity>,
    val prefs: UserPrefs,
    val members: List<HouseholdMember>
)

private data class EnvironmentBundle(
    val isOnline: Boolean,
    val selectedDate: LocalDate,
    val pending: Int,
    val isSyncing: Boolean
)

private data class UiControlBundle(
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
    val selectedDate: LocalDate = LocalDate.now(),
    val isToday: Boolean = true,
    val isFutureDate: Boolean = false,
    val dailyItems: List<ResolvedChoreItem> = emptyList(),
    val alternateItems: List<ResolvedChoreItem> = emptyList(),
    val weekendItems: List<ResolvedChoreItem> = emptyList(),
    val laundryItems: List<ResolvedChoreItem> = emptyList(),
    val unscheduledItems: List<ResolvedChoreItem> = emptyList(),
    val logs: List<ChoreLogEntity> = emptyList(),
    val members: List<HouseholdMember> = emptyList(),
    val prefs: UserPrefs = UserPrefs(),
    val prefsLoaded: Boolean = false,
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
    private val updateManager: AppUpdateManager,
    private val scheduleEngine: ChoreScheduleEngine
) : ViewModel() {

    private val lastTapMs = mutableMapOf<String, Long>()
    private val selectedDateFlow = MutableStateFlow(LocalDate.now())
    private val isSyncingFlow = MutableStateFlow(false)
    private val toastFlow = MutableStateFlow<String?>(null)
    private val updateFlow = MutableStateFlow<UpdateUiState>(UpdateUiState.Idle)
    private val historyModeFlow = MutableStateFlow("DAY")
    private val choreDraftFlow = MutableStateFlow(ChoreDraft())
    private val joinCodeDraftFlow = MutableStateFlow("")
    private val displayNameDraftFlow = MutableStateFlow("")
    private val prefsLoadedFlow = MutableStateFlow(false)
    private var nameInitialized = false
    private var lastAttemptedRelease: AppReleaseInfo? = null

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
        // Live real-time Firestore listeners for chores, per-date completions, AND activityLogs!
        repository.observePrefs()
            .map { it.householdId }
            .distinctUntilChanged()
            .flatMapLatest { hhId -> repository.observeRealtimeHouseholdSync(hhId) }
            .launchIn(viewModelScope)
    }

    private val coreFlow = combine(
        repository.observeChores(),
        repository.observeCompletions(),
        repository.observeAllLogs(),
        repository.observePrefs(),
        membersFlow
    ) { chores, completions, logs, prefs, members ->
        CoreDataBundle(chores, completions, logs, prefs, members)
    }

    private val envFlow = combine(
        networkMonitor.isOnline,
        selectedDateFlow,
        repository.observePendingUploadCount(),
        isSyncingFlow
    ) { online, selectedDate, pending, syncing ->
        EnvironmentBundle(online, selectedDate, pending, syncing)
    }

    private val controlsFlow = combine(
        toastFlow,
        updateFlow,
        historyModeFlow
    ) { toast, update, historyMode ->
        UiControlBundle(toast, update, historyMode)
    }

    private val draftsFlow = combine(
        choreDraftFlow,
        joinCodeDraftFlow,
        displayNameDraftFlow,
        prefsLoadedFlow
    ) { draft, joinCode, nameDraft, prefsLoaded ->
        DraftBundle(draft, joinCode, nameDraft, prefsLoaded)
    }

    val uiState: StateFlow<HearthSyncUiState> = combine(
        coreFlow,
        envFlow,
        controlsFlow,
        draftsFlow
    ) { core, env, ctrl, drafts ->
        val today = LocalDate.now()
        val selectedDate = env.selectedDate
        val compMap = core.completions.associateBy { it.id }

        val resolved = core.chores.map { chore ->
            val cycleKey = scheduleEngine.cycleKeyFor(chore, selectedDate)
            val compId = scheduleEngine.completionIdFor(chore.id, cycleKey)
            scheduleEngine.resolveChoreForDate(chore, compMap[compId], selectedDate)
        }

        val dailyItems = resolved.filter { it.recurrenceType == RecurrenceType.DAILY }
        val alternateItems = resolved.filter { it.recurrenceType == RecurrenceType.ALTERNATE_DAY && it.isScheduledOnDate }
        val weekendItems = resolved.filter { it.recurrenceType == RecurrenceType.WEEKEND && it.isScheduledOnDate }
        val laundryItems = resolved.filter { it.recurrenceType == RecurrenceType.PIPELINE }
        val unscheduledItems = resolved.filter { !it.isScheduledOnDate }
        val eodDone = dailyItems.filter { it.isEodRequired }.let { it.isNotEmpty() && it.all { c -> c.isCompleted } }

        HearthSyncUiState(
            selectedDate = selectedDate,
            isToday = selectedDate == today,
            isFutureDate = selectedDate.isAfter(today),
            dailyItems = dailyItems,
            alternateItems = alternateItems,
            weekendItems = weekendItems,
            laundryItems = laundryItems,
            unscheduledItems = unscheduledItems,
            logs = core.logs,
            members = core.members,
            prefs = core.prefs,
            prefsLoaded = drafts.prefsLoaded,
            allEodDone = eodDone,
            isOnline = env.isOnline,
            isPaired = core.prefs.householdId.isNotBlank(),
            pendingUploadCount = env.pending,
            isSyncing = env.isSyncing,
            updateState = ctrl.update,
            historyMode = ctrl.historyMode,
            choreDraft = drafts.choreDraft,
            joinCodeDraft = drafts.joinCodeDraft,
            displayNameDraft = drafts.displayNameDraft,
            toastMessage = ctrl.toast
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), HearthSyncUiState())

    fun formatScheduleLabel(csv: String): String = scheduleEngine.formatScheduleLabel(csv)
    fun formatShortDate(date: LocalDate): String = scheduleEngine.formatShortDate(date)
    fun completionDatePrefix(item: ResolvedChoreItem, viewingDate: LocalDate): String =
        scheduleEngine.buildCompletionBadgeDatePrefix(item, viewingDate)

    fun clearToast() { toastFlow.value = null }

    fun onPrevDate() { selectedDateFlow.value = selectedDateFlow.value.minusDays(1) }
    fun onNextDate() { selectedDateFlow.value = selectedDateFlow.value.plusDays(1) }
    fun onSelectDate(date: LocalDate) { selectedDateFlow.value = date }
    fun onJumpToToday() { selectedDateFlow.value = LocalDate.now() }
    fun onJumpToDateKey(dateKey: String) {
        val parsed = runCatching { LocalDate.parse(dateKey) }.getOrNull() ?: return
        selectedDateFlow.value = parsed
    }

    fun setHistoryMode(mode: String) { historyModeFlow.value = mode }
    fun setJoinCodeDraft(code: String) { joinCodeDraftFlow.value = code.uppercase().take(6) }
    fun setDisplayNameDraft(name: String) { displayNameDraftFlow.value = name }

    fun openAddDraft(defaultType: RecurrenceType) {
        val current = choreDraftFlow.value
        if (current.editingChoreId == null && current.hasUserEdits) return
        choreDraftFlow.value = ChoreDraft(type = defaultType)
    }

    fun openEditDraft(item: ResolvedChoreItem) {
        val chore = item.chore
        choreDraftFlow.value = ChoreDraft(
            editingChoreId = chore.id,
            title = if (chore.recurrenceType == RecurrenceType.PIPELINE) (chore.batchLabel ?: chore.title) else chore.title,
            category = chore.category,
            description = chore.description,
            subTasksRaw = chore.subTasks.joinToString("\n") { it.title },
            type = chore.recurrenceType,
            scheduledDaysCsv = chore.scheduledDaysCsv.ifBlank { ChoreScheduleEngine.SCHEDULE_SUN_TUE_THU_SAT },
            hasUserEdits = false
        )
    }

    fun updateChoreDraft(
        title: String? = null,
        category: String? = null,
        description: String? = null,
        subTasksRaw: String? = null,
        type: RecurrenceType? = null,
        scheduledDaysCsv: String? = null
    ) {
        val cur = choreDraftFlow.value
        choreDraftFlow.value = cur.copy(
            title = title ?: cur.title,
            category = category ?: cur.category,
            description = description ?: cur.description,
            subTasksRaw = subTasksRaw ?: cur.subTasksRaw,
            type = type ?: cur.type,
            scheduledDaysCsv = scheduledDaysCsv ?: cur.scheduledDaysCsv,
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
                repository.addCustomChore(
                    title = d.title,
                    category = d.category,
                    description = d.description,
                    recurrenceType = d.type,
                    subTaskTitles = subs,
                    scheduledDaysCsv = d.scheduledDaysCsv
                )
            } else {
                repository.updateChore(
                    choreId = d.editingChoreId,
                    title = d.title,
                    category = d.category,
                    description = d.description,
                    recurrenceType = d.type,
                    subTaskTitles = subs,
                    scheduledDaysCsv = d.scheduledDaysCsv
                )
            }
            result.onSuccess { saved ->
                toastFlow.value = if (d.editingChoreId == null) {
                    if (d.type == RecurrenceType.PIPELINE) "Started new laundry batch." else "Added \"${d.title.trim()}\""
                } else {
                    "Updated \"${d.title.trim()}\""
                }
                choreDraftFlow.value = ChoreDraft()
                if (uiState.value.isPaired) pushOrQueue(choreId = saved.id)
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
        val targetDate = selectedDateFlow.value
        viewModelScope.launch {
            repository.toggleChoreForDate(choreId, targetDate, now).onSuccess { compId ->
                if (uiState.value.isPaired) pushOrQueue(completionId = compId)
            }.onFailure { toastFlow.value = it.message ?: "Could not update chore." }
        }
    }

    fun onToggleSubTask(choreId: String, subTaskId: String) {
        val key = "${choreId}_$subTaskId"
        val now = System.currentTimeMillis()
        if (now - (lastTapMs[key] ?: 0L) < 180L) return
        lastTapMs[key] = now
        val targetDate = selectedDateFlow.value
        viewModelScope.launch {
            repository.toggleSubTaskForDate(choreId, subTaskId, targetDate, now).onSuccess { compId ->
                if (uiState.value.isPaired) pushOrQueue(completionId = compId)
            }.onFailure { toastFlow.value = it.message ?: "Could not update subtask." }
        }
    }

    fun onDeleteChore(choreId: String) {
        val targetDate = selectedDateFlow.value
        viewModelScope.launch {
            repository.deleteChore(choreId, targetDate).onSuccess {
                toastFlow.value = "Chore removed."
                if (uiState.value.isPaired) pushOrQueue(choreId = choreId)
            }.onFailure { toastFlow.value = it.message ?: "Could not remove chore." }
        }
    }

    /** Push straight to Firestore right away (~200ms); fall back to WorkManager only if offline/failed. */
    private fun pushOrQueue(choreId: String? = null, completionId: String? = null) {
        viewModelScope.launch {
            repository.pushImmediately(choreId = choreId, completionId = completionId)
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
                is UpdateCheckResult.UpdateAvailable -> {
                    lastAttemptedRelease = result.release
                    UpdateUiState.Available(result.release)
                }
                is UpdateCheckResult.Error -> UpdateUiState.Error(result.message, null)
            }
        }
    }

    fun onDownloadUpdate(release: AppReleaseInfo) {
        lastAttemptedRelease = release
        updateFlow.value = UpdateUiState.Downloading(0f, "Connecting to server...", release)
        updateManager.downloadAndInstall(release) { event ->
            handleUpdateEvent(event, release)
        }
    }

    fun onCancelDownload() {
        updateManager.cancelDownload()
        val rel = lastAttemptedRelease
        updateFlow.value = if (rel != null) UpdateUiState.Available(rel) else UpdateUiState.Idle
    }

    fun onInstallDownloaded(apkFile: File, versionName: String) {
        updateManager.launchInstaller(apkFile, versionName) { event ->
            handleUpdateEvent(event, lastAttemptedRelease)
        }
    }

    fun onRefreshInstallPermission() {
        val current = updateFlow.value
        if (current is UpdateUiState.ReadyToInstall && current.needsPermission && updateManager.canRequestPackageInstalls()) {
            updateFlow.value = current.copy(needsPermission = false)
        }
    }

    private fun handleUpdateEvent(event: UpdateProgressEvent, release: AppReleaseInfo?) {
        updateFlow.value = when (event) {
            is UpdateProgressEvent.Downloading -> {
                val rel = release ?: lastAttemptedRelease ?: return
                UpdateUiState.Downloading(event.progress, event.message, rel)
            }
            is UpdateProgressEvent.ReadyToInstall ->
                UpdateUiState.ReadyToInstall(event.apkFile, event.versionName, event.needsPermission)
            is UpdateProgressEvent.Failed ->
                UpdateUiState.Error(event.message, release)
            is UpdateProgressEvent.Cancelled ->
                if (release != null) UpdateUiState.Available(release) else UpdateUiState.Idle
        }
    }
}
