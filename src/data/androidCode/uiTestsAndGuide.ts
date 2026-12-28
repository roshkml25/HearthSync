import type { AndroidSourceFile } from './gradleAndManifest';

export const UI_TESTS_AND_GUIDE_FILES: AndroidSourceFile[] = [
  {
    path: 'app/src/main/java/com/hearthsync/app/HearthSyncApp.kt',
    group: 'Compose UI',
    language: 'kotlin',
    summary: 'Hilt Application integrating WorkManager HiltWorkerFactory and periodic background sync scheduling.',
    content: `package com.hearthsync.app

import android.app.Application
import androidx.hilt.work.HiltWorkerFactory
import androidx.work.Configuration
import com.hearthsync.app.worker.RolloverChoresWorker
import dagger.hilt.android.HiltAndroidApp
import javax.inject.Inject

@HiltAndroidApp
class HearthSyncApp : Application(), Configuration.Provider {
    @Inject lateinit var workerFactory: HiltWorkerFactory

    override val workManagerConfiguration: Configuration
        get() = Configuration.Builder().setWorkerFactory(workerFactory).build()

    override fun onCreate() {
        super.onCreate()
        runCatching { RolloverChoresWorker.schedule(this) }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/MainActivity.kt',
    group: 'Compose UI',
    language: 'kotlin',
    summary: 'Edge-to-edge Compose host seeding starter chores once, backfilling v3->v4 completions, and triggering background sync.',
    content: `package com.hearthsync.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.getValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import com.hearthsync.app.data.repository.ChoreRepositoryImpl
import com.hearthsync.app.ui.MainShellScreen
import com.hearthsync.app.ui.theme.HearthSyncTheme
import com.hearthsync.app.worker.SyncChoresWorker
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.launch
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    @Inject lateinit var repository: ChoreRepositoryImpl

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        lifecycleScope.launch {
            repository.ensureSeededOnce()
        }

        lifecycle.addObserver(LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                lifecycleScope.launch {
                    repository.ensureSeededOnce()
                    SyncChoresWorker.enqueue(applicationContext)
                }
            }
        })

        setContent {
            val prefs by repository.observePrefs().collectAsStateWithLifecycle(initialValue = null)
            val darkTheme = when (prefs?.themeMode) {
                "DARK" -> true
                "LIGHT" -> false
                else -> isSystemInDarkTheme()
            }
            HearthSyncTheme(darkTheme = darkTheme) {
                MainShellScreen()
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/ui/theme/Color.kt',
    group: 'Compose UI',
    language: 'kotlin',
    summary: 'Crisp high-contrast Forest Sage Material 3 color system (no muddy wallpaper blending).',
    content: `package com.hearthsync.app.ui.theme

import androidx.compose.ui.graphics.Color

val SagePrimary = Color(0xFF1F6F5B)
val SagePrimaryDark = Color(0xFF4DB69A)
val SageContainerLight = Color(0xFFE7F3EF)
val SageContainerDark = Color(0xFF18332C)

val CanvasLight = Color(0xFFF5F7F5)
val CardLight = Color(0xFFFFFFFF)
val CardBorderLight = Color(0xFFE1E6E2)
val TextPrimaryLight = Color(0xFF141A18)
val TextMutedLight = Color(0xFF5A6560)

val CanvasDark = Color(0xFF0E1311)
val CardDark = Color(0xFF18201D)
val CardBorderDark = Color(0xFF28342F)
val TextPrimaryDark = Color(0xFFECF1EF)
val TextMutedDark = Color(0xFF9BA8A2)

val PendingAmber = Color(0xFFD97706)
val DangerRed = Color(0xFFC62828)
val PartnerIndigo = Color(0xFF6366F1)
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/ui/theme/Theme.kt',
    group: 'Compose UI',
    language: 'kotlin',
    summary: 'Distinct high-contrast Light & Dark Material 3 themes with HearthSync brand palette.',
    content: `package com.hearthsync.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val LightColors = lightColorScheme(
    primary = SagePrimary,
    onPrimary = Color.White,
    primaryContainer = SageContainerLight,
    onPrimaryContainer = Color(0xFF0F4034),
    background = CanvasLight,
    onBackground = TextPrimaryLight,
    surface = CardLight,
    onSurface = TextPrimaryLight,
    surfaceVariant = Color(0xFFEDF1EE),
    onSurfaceVariant = TextMutedLight,
    outlineVariant = CardBorderLight,
    error = DangerRed
)

private val DarkColors = darkColorScheme(
    primary = SagePrimaryDark,
    onPrimary = Color(0xFF0E1311),
    primaryContainer = SageContainerDark,
    onPrimaryContainer = Color(0xFF9CEAD3),
    background = CanvasDark,
    onBackground = TextPrimaryDark,
    surface = CardDark,
    onSurface = TextPrimaryDark,
    surfaceVariant = Color(0xFF212B27),
    onSurfaceVariant = TextMutedDark,
    outlineVariant = CardBorderDark,
    error = Color(0xFFEF9A9A)
)

@Composable
fun HearthSyncTheme(
    darkTheme: Boolean,
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        content = content
    )
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/ui/MainViewModel.kt',
    group: 'Compose UI',
    language: 'kotlin',
    summary: 'Date-aware ViewModel projecting per-date/cycle chores, handling DatePicker navigation, real-time sync, live APK download progress, and saved drafts.',
    content: `package com.hearthsync.app.ui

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
            subTasksRaw = chore.subTasks.joinToString("\\n") { it.title },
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
                    if (d.type == RecurrenceType.PIPELINE) "Started new laundry batch." else "Added \\"\${d.title.trim()}\\""
                } else {
                    "Updated \\"\${d.title.trim()}\\""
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
        val key = "\${choreId}_\$subTaskId"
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
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/ui/MainShellScreen.kt',
    group: 'Compose UI',
    language: 'kotlin',
    summary: 'Date-navigable checklist with top-middle arrows + Material 3 DatePickerDialog, no completion %, shared Sat+Sun weekend state, partner locks, day-wise History jump, and smooth APK updater.',
    content: `package com.hearthsync.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.hearthsync.app.BuildConfig
import com.hearthsync.app.data.local.entity.ChoreLogEntity
import com.hearthsync.app.data.local.entity.HouseholdMember
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SyncStatus
import com.hearthsync.app.domain.engine.ChoreScheduleEngine
import com.hearthsync.app.domain.engine.ResolvedChoreItem
import java.text.SimpleDateFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.*

private enum class AppTab(val label: String) { TODAY("Today"), HISTORY("History"), HOUSEHOLD("Household") }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainShellScreen(viewModel: MainViewModel = hiltViewModel()) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()

    // Refresh "Install unknown apps" permission flag when returning from Android Settings
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                viewModel.onRefreshInstallPermission()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    val tabStack = remember { mutableStateListOf(AppTab.TODAY) }
    val activeTab = tabStack.last()
    var showChoreEditor by remember { mutableStateOf(false) }
    var showDatePicker by remember { mutableStateOf(false) }
    var pendingDeleteItem by remember { mutableStateOf<ResolvedChoreItem?>(null) }
    var showClearLogsDialog by remember { mutableStateOf(false) }

    val todayScroll = rememberLazyListState()
    val historyScroll = rememberLazyListState()
    val householdScroll = rememberLazyListState()
    val snackbarHostState = remember { SnackbarHostState() }

    fun navigateTo(tab: AppTab) {
        if (tabStack.last() != tab) {
            tabStack.add(tab)
        }
        if (tab == AppTab.TODAY || tab == AppTab.HISTORY) {
            viewModel.onSilentRefresh()
        }
    }

    fun navigateBack() {
        when {
            showChoreEditor -> showChoreEditor = false
            tabStack.size > 1 -> {
                tabStack.removeAt(tabStack.lastIndex)
                val dest = tabStack.last()
                if (dest == AppTab.TODAY || dest == AppTab.HISTORY) {
                    viewModel.onSilentRefresh()
                }
            }
        }
    }

    BackHandler(enabled = showChoreEditor || tabStack.size > 1) {
        navigateBack()
    }

    LaunchedEffect(state.toastMessage) {
        state.toastMessage?.let {
            snackbarHostState.showSnackbar(it)
            viewModel.clearToast()
        }
    }

    if (showChoreEditor) {
        AddEditChoreWindow(
            draft = state.choreDraft,
            onBack = { showChoreEditor = false },
            onUpdateDraft = { t, c, d, s, type, days -> viewModel.updateChoreDraft(t, c, d, s, type, days) },
            onClearDraft = viewModel::clearChoreDraft,
            onSave = { viewModel.saveChoreDraft { showChoreEditor = false } }
        )
        return
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        floatingActionButton = {
            if (activeTab == AppTab.TODAY) {
                ExtendedFloatingActionButton(
                    onClick = {
                        viewModel.openAddDraft(RecurrenceType.DAILY)
                        showChoreEditor = true
                    },
                    icon = { Icon(Icons.Rounded.Add, contentDescription = null) },
                    text = {
                        val hasDraft = state.choreDraft.editingChoreId == null && state.choreDraft.hasUserEdits
                        Text(if (hasDraft) "Resume Draft" else "Add Chore", fontWeight = FontWeight.SemiBold)
                    },
                    containerColor = MaterialTheme.colorScheme.primary,
                    contentColor = MaterialTheme.colorScheme.onPrimary
                )
            }
        },
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                NavigationBarItem(
                    selected = activeTab == AppTab.TODAY,
                    onClick = { navigateTo(AppTab.TODAY) },
                    icon = { Icon(Icons.Rounded.CheckCircle, null) },
                    label = { Text("Today") }
                )
                NavigationBarItem(
                    selected = activeTab == AppTab.HISTORY,
                    onClick = { navigateTo(AppTab.HISTORY) },
                    icon = { Icon(Icons.Rounded.History, null) },
                    label = { Text("History") }
                )
                NavigationBarItem(
                    selected = activeTab == AppTab.HOUSEHOLD,
                    onClick = { navigateTo(AppTab.HOUSEHOLD) },
                    icon = { Icon(Icons.Rounded.Home, null) },
                    label = { Text("Household") }
                )
            }
        }
    ) { padding ->
        when (activeTab) {
            AppTab.TODAY -> TodayTab(
                state = state,
                listState = todayScroll,
                padding = padding,
                canGoBack = tabStack.size > 1,
                onBack = ::navigateBack,
                onPrevDate = viewModel::onPrevDate,
                onNextDate = viewModel::onNextDate,
                onOpenDatePicker = { showDatePicker = true },
                onJumpToToday = viewModel::onJumpToToday,
                formatScheduleLabel = viewModel::formatScheduleLabel,
                formatShortDate = viewModel::formatShortDate,
                completionDatePrefix = viewModel::completionDatePrefix,
                onToggleChore = viewModel::onToggleChore,
                onToggleSubTask = viewModel::onToggleSubTask,
                onEditChore = {
                    viewModel.openEditDraft(it)
                    showChoreEditor = true
                },
                onRequestDelete = { pendingDeleteItem = it },
                onSyncNow = viewModel::onSyncNow,
                onOpenNewBatch = {
                    viewModel.openAddDraft(RecurrenceType.PIPELINE)
                    showChoreEditor = true
                },
                onOpenHousehold = { navigateTo(AppTab.HOUSEHOLD) }
            )
            AppTab.HISTORY -> HistoryTab(
                logs = state.logs,
                mode = state.historyMode,
                isSyncing = state.isSyncing,
                listState = historyScroll,
                padding = padding,
                onBack = ::navigateBack,
                onModeChange = viewModel::setHistoryMode,
                onRefresh = viewModel::onSyncNow,
                onRequestClearLogs = { showClearLogsDialog = true },
                onOpenDateInToday = { dateKey ->
                    viewModel.onJumpToDateKey(dateKey)
                    tabStack.clear()
                    tabStack.add(AppTab.TODAY)
                }
            )
            AppTab.HOUSEHOLD -> HouseholdTab(
                state = state,
                listState = householdScroll,
                padding = padding,
                onBack = ::navigateBack,
                viewModel = viewModel
            )
        }
    }

    if (showDatePicker) {
        // Material 3 DatePicker always operates on UTC midnight timestamps
        val initialUtcMillis = remember(state.selectedDate) {
            state.selectedDate.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
        }
        val datePickerState = rememberDatePickerState(initialSelectedDateMillis = initialUtcMillis)
        DatePickerDialog(
            onDismissRequest = { showDatePicker = false },
            confirmButton = {
                TextButton(
                    onClick = {
                        val pickedMillis = datePickerState.selectedDateMillis
                        if (pickedMillis != null) {
                            val pickedDate = Instant.ofEpochMilli(pickedMillis)
                                .atZone(ZoneOffset.UTC)
                                .toLocalDate()
                            viewModel.onSelectDate(pickedDate)
                        }
                        showDatePicker = false
                    }
                ) { Text("Select") }
            },
            dismissButton = {
                TextButton(onClick = { showDatePicker = false }) { Text("Cancel") }
            }
        ) {
            DatePicker(state = datePickerState)
        }
    }

    pendingDeleteItem?.let { item ->
        AlertDialog(
            onDismissRequest = { pendingDeleteItem = null },
            title = { Text("Remove chore?") },
            text = { Text("Remove \\"\${item.batchLabel ?: item.title}\\" from both phones?") },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.onDeleteChore(item.id)
                        pendingDeleteItem = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)
                ) { Text("Remove") }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteItem = null }) { Text("Cancel") }
            }
        )
    }

    if (showClearLogsDialog) {
        AlertDialog(
            onDismissRequest = { showClearLogsDialog = false },
            title = { Text("Clear all old logs?") },
            text = { Text("This removes all activity history from this phone and from your shared Firebase household.") },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.onClearAllLogs()
                        showClearLogsDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)
                ) { Text("Clear Logs") }
            },
            dismissButton = {
                TextButton(onClick = { showClearLogsDialog = false }) { Text("Cancel") }
            }
        )
    }

    // Prompt for user's profile name if not set yet (used in greeting & completed chores)
    if (state.prefsLoaded && !state.prefs.hasSetProfileName) {
        var nameInput by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = {},
            title = { Text("Welcome to HearthSync", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("What should we call you? Your name appears in your greeting and on completed chores.")
                    OutlinedTextField(
                        value = nameInput,
                        onValueChange = { nameInput = it },
                        label = { Text("Your name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = { viewModel.onSubmitProfileName(nameInput) },
                    enabled = nameInput.trim().isNotEmpty()
                ) { Text("Save Name") }
            }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TodayTab(
    state: HearthSyncUiState,
    listState: LazyListState,
    padding: PaddingValues,
    canGoBack: Boolean,
    onBack: () -> Unit,
    onPrevDate: () -> Unit,
    onNextDate: () -> Unit,
    onOpenDatePicker: () -> Unit,
    onJumpToToday: () -> Unit,
    formatScheduleLabel: (String) -> String,
    formatShortDate: (LocalDate) -> String,
    completionDatePrefix: (ResolvedChoreItem, LocalDate) -> String,
    onToggleChore: (String) -> Unit,
    onToggleSubTask: (String, String) -> Unit,
    onEditChore: (ResolvedChoreItem) -> Unit,
    onRequestDelete: (ResolvedChoreItem) -> Unit,
    onSyncNow: () -> Unit,
    onOpenNewBatch: () -> Unit,
    onOpenHousehold: () -> Unit
) {
    val haptics = LocalHapticFeedback.current
    var showUnscheduled by remember { mutableStateOf(false) }

    val selectedHeaderLabel = remember(state.selectedDate) {
        state.selectedDate.format(DateTimeFormatter.ofPattern("EEE, MMM d", Locale.getDefault()))
    }
    val selectedSubLabel = remember(state.selectedDate, state.isToday, state.isFutureDate) {
        val today = LocalDate.now()
        when {
            state.isToday -> "Today"
            state.selectedDate == today.minusDays(1) -> "Yesterday"
            state.selectedDate == today.plusDays(1) -> "Tomorrow · Preview"
            state.isFutureDate -> "Preview"
            else -> state.selectedDate.format(DateTimeFormatter.ofPattern("EEEE, yyyy", Locale.getDefault()))
        }
    }
    val greeting = remember(state.prefs.displayName) {
        val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        val part = when (hour) {
            in 4..11 -> "Good Morning"
            in 12..16 -> "Good Afternoon"
            in 17..21 -> "Good Evening"
            else -> "Good Night"
        }
        val cleanName = state.prefs.displayName.trim()
        if (cleanName.isNotBlank() && cleanName != "You") "$part, $cleanName" else part
    }
    val memberNames = remember(state.members) {
        state.members.map { it.displayName }.distinct().take(3).joinToString(", ")
    }

    PullToRefreshBox(
        isRefreshing = state.isSyncing,
        onRefresh = onSyncNow,
        modifier = Modifier.fillMaxSize().padding(padding)
    ) {
        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Greeting header (no completion percentage ring!)
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (canGoBack) {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                        }
                    }
                    Box(
                        modifier = Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(MaterialTheme.colorScheme.primary),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.Rounded.Home, contentDescription = null, tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(24.dp))
                    }
                    Column(Modifier.weight(1f)) {
                        Text(greeting, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        Text("HearthSync household checklist", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }

            // Top-middle date navigator with backward/forward arrows + clickable DatePicker trigger
            item {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            IconButton(onClick = onPrevDate) {
                                Icon(Icons.Rounded.ChevronLeft, contentDescription = "Previous day")
                            }
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.65f),
                                modifier = Modifier.clickable { onOpenDatePicker() }
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Icon(
                                        Icons.Rounded.CalendarMonth,
                                        contentDescription = "Pick date",
                                        tint = MaterialTheme.colorScheme.onPrimaryContainer,
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                        Text(
                                            selectedHeaderLabel,
                                            style = MaterialTheme.typography.titleSmall,
                                            fontWeight = FontWeight.Bold,
                                            color = MaterialTheme.colorScheme.onPrimaryContainer
                                        )
                                        Text(
                                            selectedSubLabel,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onPrimaryContainer.copy(alpha = 0.8f)
                                        )
                                    }
                                }
                            }
                            IconButton(onClick = onNextDate) {
                                Icon(Icons.Rounded.ChevronRight, contentDescription = "Next day")
                            }
                        }
                        if (!state.isToday) {
                            TextButton(
                                onClick = onJumpToToday,
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp)
                            ) {
                                Icon(Icons.Rounded.Today, contentDescription = null, modifier = Modifier.size(15.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Jump to Today", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }

            // Future date read-only preview banner
            if (state.isFutureDate) {
                item {
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(Icons.Rounded.Visibility, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                            Text(
                                "Preview mode — future dates cannot be checked off yet.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                fontWeight = FontWeight.Medium
                            )
                        }
                    }
                }
            }

            // Sync status bar
            item {
                val statusText = when {
                    !state.isPaired -> "Local mode · Tap to pair your partner's phone"
                    !state.isOnline -> "Offline · \${state.pendingUploadCount} saved locally"
                    state.isSyncing -> "Syncing with household..."
                    state.pendingUploadCount > 0 -> "Pending upload (\${state.pendingUploadCount}) · Tap to sync"
                    state.members.size >= 2 -> "Synced · \${state.members.size} phones ($memberNames)"
                    else -> "Synced · Code \${state.prefs.inviteCode} (Tap to view devices)"
                }
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth().clickable {
                        if (!state.isPaired) onOpenHousehold() else onSyncNow()
                    }
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = if (!state.isOnline) Icons.Rounded.CloudOff else if (state.isPaired) Icons.Rounded.CloudDone else Icons.Rounded.PhonelinkSetup,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(18.dp)
                        )
                        Text(statusText, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                        if (state.isPaired) {
                            TextButton(onClick = onOpenHousehold, contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp)) {
                                Text("Devices", style = MaterialTheme.typography.labelSmall)
                            }
                        }
                    }
                }
            }

            item {
                AnimatedVisibility(visible = state.allEodDone) {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = MaterialTheme.colorScheme.primaryContainer,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Icon(Icons.Rounded.Verified, null, tint = MaterialTheme.colorScheme.onPrimaryContainer)
                            Text(
                                "Evening wrap-up complete — sink check verified!",
                                color = MaterialTheme.colorScheme.onPrimaryContainer,
                                style = MaterialTheme.typography.bodyMedium,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }

            // Daily Checklist
            item {
                Text(
                    if (state.isToday) "Daily Checklist" else "Daily Checklist · $selectedHeaderLabel",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(top = 6.dp)
                )
            }
            if (state.dailyItems.isEmpty()) {
                item {
                    Text("No daily chores yet. Tap + Add Chore below.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            } else {
                items(state.dailyItems, key = { it.id }) { item ->
                    RichChoreCard(
                        item = item,
                        currentUserId = state.prefs.userId,
                        isFutureDate = state.isFutureDate,
                        scheduleTag = null,
                        completionDatePrefix = completionDatePrefix(item, state.selectedDate),
                        onToggle = {
                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                            onToggleChore(item.id)
                        },
                        onToggleSub = { subId ->
                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                            onToggleSubTask(item.id, subId)
                        },
                        onEdit = { onEditChore(item) },
                        onDelete = { onRequestDelete(item) }
                    )
                }
            }

            // Alternate-Day Checklist (only shows chores scheduled on selected date!)
            if (state.alternateItems.isNotEmpty()) {
                item {
                    Text(
                        "Alternate Day",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(top = 8.dp)
                    )
                }
                items(state.alternateItems, key = { it.id }) { item ->
                    RichChoreCard(
                        item = item,
                        currentUserId = state.prefs.userId,
                        isFutureDate = state.isFutureDate,
                        scheduleTag = formatScheduleLabel(item.chore.scheduledDaysCsv),
                        completionDatePrefix = completionDatePrefix(item, state.selectedDate),
                        onToggle = {
                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                            onToggleChore(item.id)
                        },
                        onToggleSub = { subId ->
                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                            onToggleSubTask(item.id, subId)
                        },
                        onEdit = { onEditChore(item) },
                        onDelete = { onRequestDelete(item) }
                    )
                }
            }

            // Weekend Checklist (only shown on Sat & Sun; shares completion across both days!)
            if (state.weekendItems.isNotEmpty()) {
                item {
                    Column(modifier = Modifier.padding(top = 8.dp)) {
                        Text("Weekend Checklist", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Text(
                            "Shared across Saturday & Sunday — marking done on Saturday keeps it checked on Sunday.",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                items(state.weekendItems, key = { it.id }) { item ->
                    RichChoreCard(
                        item = item,
                        currentUserId = state.prefs.userId,
                        isFutureDate = state.isFutureDate,
                        scheduleTag = "Sat & Sun",
                        completionDatePrefix = completionDatePrefix(item, state.selectedDate),
                        onToggle = {
                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                            onToggleChore(item.id)
                        },
                        onToggleSub = { subId ->
                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                            onToggleSubTask(item.id, subId)
                        },
                        onEdit = { onEditChore(item) },
                        onDelete = { onRequestDelete(item) }
                    )
                }
            }

            // Laundry Pipeline
            item {
                Row(
                    Modifier.fillMaxWidth().padding(top = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Laundry Pipeline", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    TextButton(onClick = onOpenNewBatch) {
                        Icon(Icons.Rounded.Add, null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("New Batch")
                    }
                }
            }
            items(state.laundryItems, key = { it.id }) { batch ->
                LaundryCard(
                    batch = batch,
                    currentUserId = state.prefs.userId,
                    isFutureDate = state.isFutureDate,
                    onToggleStage = { subId ->
                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                        onToggleSubTask(batch.id, subId)
                    },
                    onEdit = { onEditChore(batch) },
                    onDelete = { onRequestDelete(batch) }
                )
            }

            // Collapsible "Not scheduled for <date>" card so users can still inspect or edit off-day chores
            if (state.unscheduledItems.isNotEmpty()) {
                item {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = MaterialTheme.colorScheme.surface,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth().padding(top = 6.dp)
                    ) {
                        Column {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { showUnscheduled = !showUnscheduled }
                                    .padding(horizontal = 14.dp, vertical = 12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    "Not scheduled for $selectedHeaderLabel (\${state.unscheduledItems.size})",
                                    style = MaterialTheme.typography.labelLarge,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.weight(1f)
                                )
                                Icon(
                                    if (showUnscheduled) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                                    contentDescription = "Toggle off-day chores",
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            if (showUnscheduled) {
                                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                state.unscheduledItems.forEach { item ->
                                    val scheduleInfo = when (item.recurrenceType) {
                                        RecurrenceType.ALTERNATE_DAY -> formatScheduleLabel(item.chore.scheduledDaysCsv)
                                        RecurrenceType.WEEKEND -> "Sat & Sun"
                                        else -> ""
                                    }
                                    val nextInfo = item.nextScheduledDate?.let { "Next: \${formatShortDate(it)}" } ?: ""
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable { onEditChore(item) }
                                            .padding(horizontal = 14.dp, vertical = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Column(Modifier.weight(1f)) {
                                            Text(item.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                                            Text(
                                                listOf(scheduleInfo, nextInfo).filter { it.isNotBlank() }.joinToString(" · "),
                                                style = MaterialTheme.typography.labelSmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                            )
                                        }
                                        Icon(Icons.Rounded.Edit, contentDescription = "Edit schedule", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RichChoreCard(
    item: ResolvedChoreItem,
    currentUserId: String,
    isFutureDate: Boolean,
    scheduleTag: String?,
    completionDatePrefix: String,
    onToggle: () -> Unit,
    onToggleSub: (String) -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit
) {
    var expanded by remember(item.id) { mutableStateOf(item.id == "dusting" || item.id == "eod_sink_check") }
    var menuOpen by remember { mutableStateOf(false) }
    val timeFmt = remember { SimpleDateFormat("h:mm a", Locale.getDefault()) }
    val isLockedByPartner = item.isCompleted &&
        !item.completedByUserId.isNullOrBlank() &&
        item.completedByUserId != currentUserId
    val partnerSub = item.subTasks.firstOrNull {
        it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != currentUserId
    }
    val deleteLocked = isLockedByPartner || partnerSub != null
    val lockOwnerName = (if (isLockedByPartner) item.completedByName else partnerSub?.completedByName) ?: "Partner"

    Surface(
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, if (item.isCompleted) MaterialTheme.colorScheme.primary.copy(alpha = 0.45f) else MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column {
            Row(
                modifier = Modifier.fillMaxWidth().padding(start = 8.dp, end = 4.dp, top = 10.dp, bottom = 10.dp),
                verticalAlignment = Alignment.Top
            ) {
                Checkbox(
                    checked = item.isCompleted,
                    onCheckedChange = { onToggle() },
                    enabled = !isLockedByPartner && !isFutureDate,
                    colors = CheckboxDefaults.colors(
                        disabledCheckedColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.7f),
                        checkmarkColor = MaterialTheme.colorScheme.onPrimary
                    )
                )
                Column(Modifier.weight(1f).padding(top = 10.dp)) {
                    Text(
                        text = item.title,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        textDecoration = if (item.isCompleted) TextDecoration.LineThrough else TextDecoration.None
                    )
                    Text(
                        text = buildString {
                            append(item.category)
                            if (!scheduleTag.isNullOrBlank()) append(" · $scheduleTag")
                            if (item.subTasks.isNotEmpty()) {
                                val done = item.subTasks.count { it.isCompleted }
                                append(" · $done/\${item.subTasks.size} checks")
                            }
                            if (item.syncStatus == SyncStatus.PENDING_UPLOAD) append(" · Syncing")
                        },
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (item.description.isNotBlank() && !item.isCompleted) {
                        Spacer(Modifier.height(4.dp))
                        Text(item.description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (item.isCompleted && item.completedAtTimestamp != null) {
                        Spacer(Modifier.height(4.dp))
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            if (isLockedByPartner) {
                                Icon(Icons.Rounded.Lock, contentDescription = "Locked by partner", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(13.dp))
                            }
                            Text(
                                "Done by \${item.completedByName ?: "You"} · \${completionDatePrefix}\${timeFmt.format(Date(item.completedAtTimestamp))}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                                fontWeight = FontWeight.Medium
                            )
                        }
                    }
                }
                if (item.subTasks.isNotEmpty()) {
                    IconButton(onClick = { expanded = !expanded }) {
                        Icon(if (expanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore, contentDescription = "Toggle checklist")
                    }
                }
                Box {
                    IconButton(onClick = { menuOpen = true }) {
                        Icon(Icons.Rounded.MoreVert, contentDescription = "Edit or remove chore")
                    }
                    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                        DropdownMenuItem(
                            text = { Text("Edit chore") },
                            leadingIcon = { Icon(Icons.Rounded.Edit, null) },
                            onClick = { menuOpen = false; onEdit() }
                        )
                        if (deleteLocked) {
                            DropdownMenuItem(
                                text = { Text("Locked by $lockOwnerName", color = MaterialTheme.colorScheme.onSurfaceVariant) },
                                leadingIcon = { Icon(Icons.Rounded.Lock, null, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                                enabled = false,
                                onClick = { menuOpen = false }
                            )
                        } else {
                            DropdownMenuItem(
                                text = { Text("Remove chore", color = MaterialTheme.colorScheme.error) },
                                leadingIcon = { Icon(Icons.Rounded.DeleteOutline, null, tint = MaterialTheme.colorScheme.error) },
                                onClick = { menuOpen = false; onDelete() }
                            )
                        }
                    }
                }
            }

            if (expanded && item.subTasks.isNotEmpty()) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
                    item.subTasks.forEach { sub ->
                        val subLocked = sub.isCompleted &&
                            !sub.completedByUserId.isNullOrBlank() &&
                            sub.completedByUserId != currentUserId
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .clickable(enabled = !subLocked && !isFutureDate) { onToggleSub(sub.id) }
                                .padding(vertical = 8.dp, horizontal = 4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                if (sub.isCompleted) Icons.Rounded.CheckBox else Icons.Rounded.CheckBoxOutlineBlank,
                                contentDescription = null,
                                tint = if (sub.isCompleted) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(Modifier.width(10.dp))
                            Text(
                                sub.title,
                                style = MaterialTheme.typography.bodySmall,
                                modifier = Modifier.weight(1f),
                                textDecoration = if (sub.isCompleted) TextDecoration.LineThrough else TextDecoration.None
                            )
                            if (subLocked) {
                                Icon(Icons.Rounded.Lock, contentDescription = "Locked", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(14.dp))
                                Spacer(Modifier.width(4.dp))
                            }
                            if (sub.isCompleted && sub.completedAtTimestamp != null) {
                                Text(timeFmt.format(Date(sub.completedAtTimestamp)), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LaundryCard(
    batch: ResolvedChoreItem,
    currentUserId: String,
    isFutureDate: Boolean,
    onToggleStage: (String) -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit
) {
    val done = batch.subTasks.count { it.isCompleted }
    val total = batch.subTasks.size.coerceAtLeast(1)
    val timeFmt = remember { SimpleDateFormat("h:mm a", Locale.getDefault()) }
    var menuOpen by remember { mutableStateOf(false) }
    val partnerStage = batch.subTasks.firstOrNull {
        it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != currentUserId
    }

    Surface(
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(batch.batchLabel ?: batch.title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    Text("$done of $total stages complete", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Box {
                    IconButton(onClick = { menuOpen = true }) {
                        Icon(Icons.Rounded.MoreVert, contentDescription = "Batch options")
                    }
                    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                        DropdownMenuItem(
                            text = { Text("Rename batch") },
                            leadingIcon = { Icon(Icons.Rounded.Edit, null) },
                            onClick = { menuOpen = false; onEdit() }
                        )
                        if (partnerStage != null) {
                            DropdownMenuItem(
                                text = { Text("Locked by \${partnerStage.completedByName ?: "Partner"}", color = MaterialTheme.colorScheme.onSurfaceVariant) },
                                leadingIcon = { Icon(Icons.Rounded.Lock, null, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                                enabled = false,
                                onClick = { menuOpen = false }
                            )
                        } else {
                            DropdownMenuItem(
                                text = { Text("Remove batch", color = MaterialTheme.colorScheme.error) },
                                leadingIcon = { Icon(Icons.Rounded.DeleteOutline, null, tint = MaterialTheme.colorScheme.error) },
                                onClick = { menuOpen = false; onDelete() }
                            )
                        }
                    }
                }
            }
            LinearProgressIndicator(
                progress = { done.toFloat() / total },
                modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp))
            )
            batch.subTasks.forEachIndexed { idx, stage ->
                val stageLocked = stage.isCompleted &&
                    !stage.completedByUserId.isNullOrBlank() &&
                    stage.completedByUserId != currentUserId
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .clickable(enabled = !stageLocked && !isFutureDate) { onToggleStage(stage.id) }
                        .padding(vertical = 8.dp, horizontal = 4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier.size(24.dp).clip(CircleShape).background(
                            if (stage.isCompleted) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant
                        ),
                        contentAlignment = Alignment.Center
                    ) {
                        if (stage.isCompleted) {
                            Icon(Icons.Rounded.Check, null, tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(14.dp))
                        } else {
                            Text("\${idx + 1}", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                        }
                    }
                    Spacer(Modifier.width(12.dp))
                    Text(stage.title, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f), fontWeight = FontWeight.Medium)
                    if (stageLocked) {
                        Icon(Icons.Rounded.Lock, contentDescription = "Locked", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(14.dp))
                        Spacer(Modifier.width(4.dp))
                    }
                    if (stage.isCompleted && stage.completedAtTimestamp != null) {
                        Text(
                            "\${stage.completedByName ?: "You"} · \${timeFmt.format(Date(stage.completedAtTimestamp))}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HistoryTab(
    logs: List<ChoreLogEntity>,
    mode: String,
    isSyncing: Boolean,
    listState: LazyListState,
    padding: PaddingValues,
    onBack: () -> Unit,
    onModeChange: (String) -> Unit,
    onRefresh: () -> Unit,
    onRequestClearLogs: () -> Unit,
    onOpenDateInToday: (String) -> Unit
) {
    val timeFmt = remember { SimpleDateFormat("h:mm a", Locale.getDefault()) }

    Column(Modifier.fillMaxSize().padding(padding)) {
        TopAppBar(
            title = { Text("Activity History", fontWeight = FontWeight.Bold) },
            navigationIcon = {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                }
            },
            actions = {
                if (logs.isNotEmpty()) {
                    TextButton(onClick = onRequestClearLogs) {
                        Text("Clear Logs", color = MaterialTheme.colorScheme.error)
                    }
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
        )

        PullToRefreshBox(
            isRefreshing = isSyncing,
            onRefresh = onRefresh,
            modifier = Modifier.fillMaxSize()
        ) {
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                item {
                    Column {
                        Text("Every completion, edit, subtask check, and laundry stage is saved day-wise.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Spacer(Modifier.height(10.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilterChip(selected = mode == "DAY", onClick = { onModeChange("DAY") }, label = { Text("Day-wise") })
                            FilterChip(selected = mode == "ACTIVITY", onClick = { onModeChange("ACTIVITY") }, label = { Text("Activity-wise") })
                        }
                    }
                }

                if (logs.isEmpty()) {
                    item {
                        Surface(
                            shape = RoundedCornerShape(18.dp),
                            color = MaterialTheme.colorScheme.surface,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                "No activity logged yet. Check off a chore or laundry stage to start your day-wise timeline.",
                                modifier = Modifier.padding(24.dp),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                } else if (mode == "DAY") {
                    val grouped = logs
                        .groupBy { it.dateKey.ifBlank { "Recent" } }
                        .toSortedMap(compareByDescending { it })
                    grouped.forEach { (dateKey, dayLogs) ->
                        val parsedDate = runCatching { LocalDate.parse(dateKey) }.getOrNull()
                        val displayDate = parsedDate?.format(DateTimeFormatter.ofPattern("EEE, MMM d, yyyy", Locale.getDefault())) ?: dateKey
                        item {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(displayDate, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                                if (parsedDate != null) {
                                    TextButton(
                                        onClick = { onOpenDateInToday(dateKey) },
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp)
                                    ) {
                                        Text("View day", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold)
                                    }
                                }
                            }
                        }
                        items(dayLogs, key = { it.id }) { log ->
                            LogRowCard(log = log, timeText = timeFmt.format(Date(log.completedAtTimestamp)))
                        }
                    }
                } else {
                    val grouped = logs.groupBy { it.title }
                    grouped.forEach { (title, actLogs) ->
                        item {
                            val last = actLogs.maxByOrNull { it.completedAtTimestamp }
                            Surface(
                                shape = RoundedCornerShape(18.dp),
                                color = MaterialTheme.colorScheme.surface,
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                                    Text(
                                        "\${actLogs.size} event(s) · Last by \${last?.completedByName ?: "You"}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.padding(vertical = 4.dp))
                                    actLogs.take(5).forEach { log ->
                                        Text(
                                            "\${log.dateKey} · \${timeFmt.format(Date(log.completedAtTimestamp))} — \${log.detail} (\${log.completedByName})",
                                            style = MaterialTheme.typography.bodySmall
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LogRowCard(log: ChoreLogEntity, timeText: String) {
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(log.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                Text("\${log.detail} · \${log.completedByName}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(timeText, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Medium, color = MaterialTheme.colorScheme.primary)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HouseholdTab(
    state: HearthSyncUiState,
    listState: LazyListState,
    padding: PaddingValues,
    onBack: () -> Unit,
    viewModel: MainViewModel
) {
    val clipboard = LocalClipboardManager.current

    Column(Modifier.fillMaxSize().padding(padding)) {
        TopAppBar(
            title = { Text("Household & Settings", fontWeight = FontWeight.Bold) },
            navigationIcon = {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
        )

        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Two-Phone Pairing Card
            item {
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Two-Phone Pairing", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        if (state.isPaired) {
                            Text("Connected! Share this 6-character code with your partner:", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Text(state.prefs.inviteCode, fontFamily = FontFamily.Monospace, fontSize = 24.sp, fontWeight = FontWeight.Bold, letterSpacing = 4.sp)
                                OutlinedButton(onClick = { clipboard.setText(AnnotatedString(state.prefs.inviteCode)) }) { Text("Copy") }
                            }
                            Button(onClick = viewModel::onSyncNow, modifier = Modifier.fillMaxWidth()) { Text("Sync Now") }
                        } else {
                            Text("Create a household code on Phone 1, then enter it on Phone 2.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Button(onClick = viewModel::onCreateHousehold, modifier = Modifier.fillMaxWidth()) { Text("Create Household Code") }
                            HorizontalDivider()
                            OutlinedTextField(
                                value = state.joinCodeDraft,
                                onValueChange = viewModel::setJoinCodeDraft,
                                label = { Text("Enter partner's 6-char code") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            OutlinedButton(
                                onClick = viewModel::onJoinHousehold,
                                modifier = Modifier.fillMaxWidth(),
                                enabled = state.joinCodeDraft.length == 6
                            ) { Text("Join Household") }
                        }
                    }
                }
            }

            // Connected Devices Verification Card
            if (state.isPaired) {
                item {
                    Surface(
                        shape = RoundedCornerShape(20.dp),
                        color = MaterialTheme.colorScheme.surface,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(
                                "Connected Devices (\${state.members.size})",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold
                            )
                            if (state.members.isEmpty()) {
                                Text("Tap Sync Now to register this phone and see connected devices.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            } else {
                                state.members.forEach { member ->
                                    ConnectedDeviceRow(
                                        member = member,
                                        isYou = member.userId == state.prefs.userId
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Profile & Appearance Card
            item {
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Profile & Appearance", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(
                                value = state.displayNameDraft,
                                onValueChange = viewModel::setDisplayNameDraft,
                                label = { Text("Your profile name") },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                            Button(onClick = viewModel::onSaveDisplayName) { Text("Save") }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf("LIGHT" to "Light", "DARK" to "Dark", "SYSTEM" to "System").forEach { (key, lbl) ->
                                FilterChip(selected = state.prefs.themeMode == key, onClick = { viewModel.onSetTheme(key) }, label = { Text(lbl) })
                            }
                        }
                    }
                }
            }

            // Smooth Direct-Streaming In-App Self-Update Card
            item {
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("App Updates", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Text("Installed version: v\${BuildConfig.VERSION_NAME} (build \${BuildConfig.VERSION_CODE})", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

                        when (val up = state.updateState) {
                            is UpdateUiState.Idle ->
                                Button(onClick = viewModel::onCheckForUpdates, modifier = Modifier.fillMaxWidth()) {
                                    Text("Check for Updates")
                                }
                            is UpdateUiState.Checking -> {
                                LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                                Text("Checking latest release...", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            is UpdateUiState.UpToDate -> {
                                Text("You're on the latest version.", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Medium)
                                OutlinedButton(onClick = viewModel::onCheckForUpdates, modifier = Modifier.fillMaxWidth()) { Text("Check Again") }
                            }
                            is UpdateUiState.Available -> {
                                Text("New version \${up.release.versionName} available!", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                                if (up.release.releaseNotes.isNotBlank()) {
                                    Text(up.release.releaseNotes, style = MaterialTheme.typography.bodySmall)
                                }
                                Button(onClick = { viewModel.onDownloadUpdate(up.release) }, modifier = Modifier.fillMaxWidth()) {
                                    Text("Download & Update")
                                }
                            }
                            is UpdateUiState.Downloading -> {
                                if (up.progress > 0f) {
                                    LinearProgressIndicator(
                                        progress = { up.progress },
                                        modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp))
                                    )
                                } else {
                                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)))
                                }
                                Text(up.message, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Medium)
                                OutlinedButton(onClick = viewModel::onCancelDownload, modifier = Modifier.fillMaxWidth()) {
                                    Text("Cancel Download")
                                }
                            }
                            is UpdateUiState.ReadyToInstall -> {
                                Text(
                                    if (up.needsPermission) {
                                        "Update \${up.versionName} downloaded! Enable 'Install unknown apps' in Settings, then return and tap Install Update."
                                    } else {
                                        "Update \${up.versionName} is ready to install."
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.primary,
                                    fontWeight = FontWeight.Medium
                                )
                                Button(
                                    onClick = { viewModel.onInstallDownloaded(up.apkFile, up.versionName) },
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text(if (up.needsPermission) "Allow & Install Update" else "Install Update")
                                }
                            }
                            is UpdateUiState.Error -> {
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = MaterialTheme.colorScheme.error.copy(alpha = 0.08f),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text(
                                        up.message,
                                        modifier = Modifier.padding(12.dp),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.error
                                    )
                                }
                                if (up.release != null) {
                                    Button(onClick = { viewModel.onDownloadUpdate(up.release) }, modifier = Modifier.fillMaxWidth()) {
                                        Text("Retry Download")
                                    }
                                    OutlinedButton(onClick = viewModel::onCheckForUpdates, modifier = Modifier.fillMaxWidth()) {
                                        Text("Check Again")
                                    }
                                } else {
                                    OutlinedButton(onClick = viewModel::onCheckForUpdates, modifier = Modifier.fillMaxWidth()) {
                                        Text("Retry")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ConnectedDeviceRow(member: HouseholdMember, isYou: Boolean) {
    val timeFmt = remember { SimpleDateFormat("MMM d, h:mm a", Locale.getDefault()) }
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Box(
                modifier = Modifier.size(38.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primaryContainer),
                contentAlignment = Alignment.Center
            ) {
                Icon(Icons.Rounded.PhoneAndroid, contentDescription = null, tint = MaterialTheme.colorScheme.onPrimaryContainer, modifier = Modifier.size(20.dp))
            }
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(member.displayName, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Bold)
                    if (isYou) {
                        Text("You", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
                    }
                }
                Text(
                    buildString {
                        append(member.deviceName)
                        if (member.androidVersion.isNotBlank()) append(" · \${member.androidVersion}")
                        if (member.appVersion.isNotBlank()) append(" · \${member.appVersion}")
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (member.lastActiveAt > 0L) {
                    Text(
                        "Last active \${timeFmt.format(Date(member.lastActiveAt))}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddEditChoreWindow(
    draft: ChoreDraft,
    onBack: () -> Unit,
    onUpdateDraft: (String?, String?, String?, String?, RecurrenceType?, String?) -> Unit,
    onClearDraft: () -> Unit,
    onSave: () -> Unit
) {
    val isEditing = draft.editingChoreId != null
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        when {
                            isEditing -> "Edit Chore"
                            draft.type == RecurrenceType.PIPELINE -> "New Laundry Batch"
                            else -> "Add Household Chore"
                        },
                        fontWeight = FontWeight.Bold
                    )
                },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back (keeps draft)")
                    }
                },
                actions = {
                    if (!isEditing && draft.hasUserEdits) {
                        TextButton(onClick = onClearDraft) { Text("Clear") }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (!isEditing && draft.hasUserEdits) {
                Text(
                    "Going back saves this draft automatically.",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.primary
                )
            }
            Text("Schedule", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(RecurrenceType.DAILY to "Daily", RecurrenceType.ALTERNATE_DAY to "Alt Day").forEach { (r, lbl) ->
                    FilterChip(selected = draft.type == r, onClick = { onUpdateDraft(null, null, null, null, r, null) }, label = { Text(lbl) })
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(RecurrenceType.WEEKEND to "Weekend", RecurrenceType.PIPELINE to "Laundry").forEach { (r, lbl) ->
                    FilterChip(selected = draft.type == r, onClick = { onUpdateDraft(null, null, null, null, r, null) }, label = { Text(lbl) })
                }
            }

            if (draft.type == RecurrenceType.ALTERNATE_DAY) {
                Text("Alternate Day Pattern", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = draft.scheduledDaysCsv == ChoreScheduleEngine.SCHEDULE_SUN_TUE_THU_SAT,
                        onClick = { onUpdateDraft(null, null, null, null, null, ChoreScheduleEngine.SCHEDULE_SUN_TUE_THU_SAT) },
                        label = { Text("Sun, Tue, Thu, Sat") }
                    )
                    FilterChip(
                        selected = draft.scheduledDaysCsv == ChoreScheduleEngine.SCHEDULE_MON_WED_FRI,
                        onClick = { onUpdateDraft(null, null, null, null, null, ChoreScheduleEngine.SCHEDULE_MON_WED_FRI) },
                        label = { Text("Mon, Wed, Fri") }
                    )
                }
            }

            OutlinedTextField(
                value = draft.title,
                onValueChange = { onUpdateDraft(it, null, null, null, null, null) },
                label = { Text(if (draft.type == RecurrenceType.PIPELINE) "Batch name" else "Chore name") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            if (draft.type != RecurrenceType.PIPELINE) {
                OutlinedTextField(
                    value = draft.category,
                    onValueChange = { onUpdateDraft(null, it, null, null, null, null) },
                    label = { Text("Room / category") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = draft.description,
                    onValueChange = { onUpdateDraft(null, null, it, null, null, null) },
                    label = { Text("Notes / description (optional)") },
                    minLines = 2,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = draft.subTasksRaw,
                    onValueChange = { onUpdateDraft(null, null, null, it, null, null) },
                    label = { Text("Subtasks (one per line)") },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth()
                )
            }
            Spacer(Modifier.height(8.dp))
            Button(
                onClick = onSave,
                enabled = draft.title.trim().isNotEmpty(),
                modifier = Modifier.fillMaxWidth().height(50.dp)
            ) {
                Text(if (isEditing) "Save Changes" else "Add Chore", fontWeight = FontWeight.SemiBold)
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/test/java/com/hearthsync/app/ConflictResolverTest.kt',
    group: 'Unit Tests',
    language: 'kotlin',
    summary: 'JUnit tests verifying Earlier Timestamp Wins on per-date completions and subtask merging.',
    content: `package com.hearthsync.app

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
`,
  },
  {
    path: 'app/src/test/java/com/hearthsync/app/ChoreScheduleEngineTest.kt',
    group: 'Unit Tests',
    language: 'kotlin',
    summary: 'JUnit tests verifying Sun/Tue/Thu/Sat alternate schedule, shared Sat+Sun weekend cycles across year boundaries, and daily independence.',
    content: `package com.hearthsync.app

import com.hearthsync.app.data.local.entity.ChoreCompletionEntity
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.domain.engine.ChoreScheduleEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

class ChoreScheduleEngineTest {
    private val engine = ChoreScheduleEngine { ZoneId.of("UTC") }

    @Test
    fun alternateDay_defaultPatternIsSunTueThuSat() {
        val sweeping = ChoreEntity(
            id = "sweeping_house",
            title = "Sweeping the House",
            recurrenceType = RecurrenceType.ALTERNATE_DAY,
            scheduledDaysCsv = ChoreScheduleEngine.SCHEDULE_SUN_TUE_THU_SAT
        )
        // Dec 2026: Sun 27, Mon 28, Tue 29, Wed 30, Thu 31, Fri Jan 1, Sat Jan 2
        assertTrue(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2026, 12, 27)))
        assertFalse(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2026, 12, 28)))
        assertTrue(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2026, 12, 29)))
        assertFalse(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2026, 12, 30)))
        assertTrue(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2026, 12, 31)))
        assertFalse(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2027, 1, 1)))
        assertTrue(engine.isChoreScheduledOnDate(sweeping, LocalDate.of(2027, 1, 2)))
    }

    @Test
    fun weekendCycle_sharesSaturdayAndSundayAcrossYearBoundary() {
        val sat = LocalDate.of(2022, 12, 31)
        val sun = LocalDate.of(2023, 1, 1)
        val dusting = ChoreEntity(
            id = "dusting",
            title = "Dusting",
            recurrenceType = RecurrenceType.WEEKEND
        )
        assertTrue(engine.isChoreScheduledOnDate(dusting, sat))
        assertTrue(engine.isChoreScheduledOnDate(dusting, sun))
        assertFalse(engine.isChoreScheduledOnDate(dusting, LocalDate.of(2023, 1, 2)))
        assertEquals("W-2022-12-31", engine.cycleKeyFor(dusting, sat))
        assertEquals("W-2022-12-31", engine.cycleKeyFor(dusting, sun))

        val completedOnSat = ChoreCompletionEntity(
            id = engine.completionIdFor("dusting", "W-2022-12-31"),
            choreId = "dusting",
            cycleKey = "W-2022-12-31",
            completedDateKey = "2022-12-31",
            isCompleted = true,
            completedByUserId = "user_a",
            completedByName = "Roshan",
            completedAtTimestamp = 1000L
        )
        val sunView = engine.resolveChoreForDate(dusting, completedOnSat, sun)
        assertTrue(sunView.isCompleted)
        assertTrue(engine.buildCompletionBadgeDatePrefix(sunView, sun).isNotEmpty())
        assertEquals("", engine.buildCompletionBadgeDatePrefix(sunView, sat))
    }

    @Test
    fun dailyChores_haveIndependentCycleKeysPerDate() {
        val wash = ChoreEntity(
            id = "vessel_wash_morning",
            title = "Vessel Wash – Morning",
            recurrenceType = RecurrenceType.DAILY
        )
        assertEquals("D-2026-12-27", engine.cycleKeyFor(wash, LocalDate.of(2026, 12, 27)))
        assertEquals("D-2026-12-28", engine.cycleKeyFor(wash, LocalDate.of(2026, 12, 28)))
    }
}
`,
  },
  {
    path: 'FIREBASE_SETUP.md',
    group: 'Setup Guide',
    language: 'markdown',
    summary: 'Updated Firestore rules, per-date completions subcollection notes, and v1.4.0 direct-streaming APK updater guide.',
    content: `# HearthSync v1.4.0 — Firebase Spark & In-App Self-Update Guide

## 1. Firestore Security Rules (Free Spark Plan)
In **Databases & Storage → Firestore Database → Rules**, publish (no changes needed if you already published v1.3.x rules!):

\`\`\`javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /inviteCodes/{code} {
      allow read, create: if request.auth != null && code.size() == 6;
      allow update, delete: if false;
    }

    match /households/{householdId}/activityLogs/{logId} {
      allow read, create, update, delete: if request.auth != null;
    }

    match /households/{householdId}/{sub=**}/{docId} {
      allow read, create, update: if request.auth != null;
      allow delete: if false;
    }

    // In-app update metadata (read-only for phones; edit in Firebase Console)
    match /appUpdates/latest {
      allow read: if true;
      allow write: if false;
    }
  }
}
\`\`\`

## 2. Firestore Collections (v1.4.0)
Inside **households → \`<householdId>\`**:
- **members**: every paired phone (Profile Name, Device Model, Android version, App version, \`lastActiveAt\`).
- **chores**: chore templates & schedules (incl. \`scheduledDaysCsv\`, e.g. \`"SUN,TUE,THU,SAT"\`).
- **completions**: per-date / per-cycle completion records (\`D-YYYY-MM-DD\`, \`A-YYYY-MM-DD\`, shared \`W-YYYY-MM-DD\` for Sat & Sun, \`P-<choreId>\` for laundry). Covered automatically by the existing \`{sub=**}\` rule!
- **activityLogs**: day-wise activity timeline (completed, unchecked, subtask, created, edited, deleted).

## 3. Smooth In-App Updates (v1.4.0, 100% Free)
v1.4.0 replaces Android \`DownloadManager\` with a direct streaming HTTPS downloader featuring live \`%\` + MB progress, Cancel button, APK verification, and clear error messages.

1. Always sign APKs with the **same keystore** (**Build → Generate Signed Bundle / APK**) so Android updates in place without losing data.
2. Bump \`versionCode\` (\`6\`) and \`versionName\` (\`"1.4.0"\`) — already set in \`app/build.gradle.kts\`.
3. Create a **Public GitHub Release** tagged \`v1.4.0\` and upload \`app-release.apk\` to get a direct link like:
   \`https://github.com/YOUR_NAME/YOUR_REPO/releases/download/v1.4.0/app-release.apk\`
   *(Make sure the GitHub repo is **Public**, otherwise the downloader returns HTTP 404/403.)*
4. In Firestore, open \`appUpdates\` → \`latest\`, and update:
   - \`versionCode\`: \`6\` (number)
   - \`versionName\`: \`"1.4.0"\` (string)
   - \`downloadUrl\`: your direct HTTPS \`.apk\` release URL (string)
   - \`releaseNotes\`: short summary (string)
5. On either phone: **Household → App Updates → Check for Updates → Download & Update**.
`,
  },
];
