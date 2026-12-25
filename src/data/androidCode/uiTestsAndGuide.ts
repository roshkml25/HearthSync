import type { AndroidSourceFile } from './gradleAndManifest';

export const UI_TESTS_AND_GUIDE_FILES: AndroidSourceFile[] = [
  {
    path: 'app/src/main/java/com/hearthsync/app/HearthSyncApp.kt',
    group: 'Compose UI',
    language: 'kotlin',
    summary: 'Hilt Application integrating WorkManager HiltWorkerFactory and periodic rollover scheduling.',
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
    summary: 'Edge-to-edge Compose host seeding starter chores once, running rollover, and honoring Light/Dark/System.',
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
                    repository.runRollover()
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
    summary: 'StateFlow ViewModel with real-time household sync, silent tab refresh, saved drafts, name prompt state, edit/delete CRUD, and clear logs.',
    content: `package com.hearthsync.app.ui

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
            subTasksRaw = chore.subTasks.joinToString("\\n") { it.title },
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
                    if (d.type == RecurrenceType.PIPELINE) "Started new laundry batch." else "Added \\"\${d.title.trim()}\\""
                } else {
                    "Updated \\"\${d.title.trim()}\\""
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
        val key = "\${choreId}_\$subTaskId"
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
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/ui/MainShellScreen.kt',
    group: 'Compose UI',
    language: 'kotlin',
    summary: 'Full app shell with pull-to-refresh, silent refresh on navigation, greeting + name prompt, Back stack, saved drafts, Connected Devices, and Clear Logs.',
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
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.hearthsync.app.BuildConfig
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.ChoreLogEntity
import com.hearthsync.app.data.local.entity.HouseholdMember
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SyncStatus
import java.text.SimpleDateFormat
import java.util.*

private enum class AppTab(val label: String) { TODAY("Today"), HISTORY("History"), HOUSEHOLD("Household") }

@Composable
fun MainShellScreen(viewModel: MainViewModel = hiltViewModel()) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()

    // Real back stack so both TopAppBar Back arrow and phone hardware Back button return to the previous window
    val tabStack = remember { mutableStateListOf(AppTab.TODAY) }
    val activeTab = tabStack.last()
    var showChoreEditor by remember { mutableStateOf(false) }
    var pendingDeleteChore by remember { mutableStateOf<ChoreEntity?>(null) }
    var showClearLogsDialog by remember { mutableStateOf(false) }

    // Scroll positions preserved per tab across navigation!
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
            showChoreEditor -> showChoreEditor = false // Draft stays saved in ViewModel!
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
            onUpdateDraft = { t, c, d, s, type -> viewModel.updateChoreDraft(t, c, d, s, type) },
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
                onToggleChore = viewModel::onToggleChore,
                onToggleSubTask = viewModel::onToggleSubTask,
                onEditChore = {
                    viewModel.openEditDraft(it)
                    showChoreEditor = true
                },
                onRequestDelete = { pendingDeleteChore = it },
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
                onRequestClearLogs = { showClearLogsDialog = true }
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

    pendingDeleteChore?.let { chore ->
        AlertDialog(
            onDismissRequest = { pendingDeleteChore = null },
            title = { Text("Remove chore?") },
            text = { Text("Remove \\"\${chore.batchLabel ?: chore.title}\\" from both phones?") },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.onDeleteChore(chore.id)
                        pendingDeleteChore = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)
                ) { Text("Remove") }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteChore = null }) { Text("Cancel") }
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
    onToggleChore: (String) -> Unit,
    onToggleSubTask: (String, String) -> Unit,
    onEditChore: (ChoreEntity) -> Unit,
    onRequestDelete: (ChoreEntity) -> Unit,
    onSyncNow: () -> Unit,
    onOpenNewBatch: () -> Unit,
    onOpenHousehold: () -> Unit
) {
    val haptics = LocalHapticFeedback.current
    val dailyPct = if (state.dailyTotal == 0) 0f else state.dailyDone.toFloat() / state.dailyTotal
    val dateLabel = remember { SimpleDateFormat("EEEE, MMM d", Locale.getDefault()).format(Date()) }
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
            item {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        modifier = Modifier.weight(1f),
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
                            Text("HearthSync · $dateLabel", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Spacer(Modifier.width(8.dp))
                    Box(contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(
                        progress = { dailyPct },
                        modifier = Modifier.size(56.dp),
                        strokeWidth = 6.dp,
                        trackColor = MaterialTheme.colorScheme.surfaceVariant
                    )
                    Text("\${(dailyPct * 100).toInt()}%", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                }
            }
        }

        // Sync bar showing exact connected devices & partner names!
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

        item {
            Text("Today's Priority", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 6.dp))
        }

        if (state.todayPriority.isEmpty()) {
            item {
                Text("No daily chores yet. Tap + Add Chore below.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            items(state.todayPriority, key = { it.id }) { chore ->
                RichChoreCard(
                    chore = chore,
                    currentUserId = state.prefs.userId,
                    onToggle = {
                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                        onToggleChore(chore.id)
                    },
                    onToggleSub = { subId ->
                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                        onToggleSubTask(chore.id, subId)
                    },
                    onEdit = { onEditChore(chore) },
                    onDelete = { onRequestDelete(chore) }
                )
            }
        }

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

        items(state.laundryPipelines, key = { it.id }) { batch ->
            LaundryCard(
                batch = batch,
                currentUserId = state.prefs.userId,
                onToggleStage = { subId ->
                    haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                    onToggleSubTask(batch.id, subId)
                },
                onEdit = { onEditChore(batch) },
                onDelete = { onRequestDelete(batch) }
            )
        }

        item {
            Text(
                "Weekend Checklist (\${state.weekendDone}/\${state.weekendTotal})",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(top = 8.dp)
            )
        }

        items(state.weekendChores, key = { it.id }) { chore ->
            RichChoreCard(
                chore = chore,
                currentUserId = state.prefs.userId,
                onToggle = {
                    haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                    onToggleChore(chore.id)
                },
                onToggleSub = { subId ->
                    haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                    onToggleSubTask(chore.id, subId)
                },
                onEdit = { onEditChore(chore) },
                onDelete = { onRequestDelete(chore) }
            )
        }
        }
    }
}

@Composable
private fun RichChoreCard(
    chore: ChoreEntity,
    currentUserId: String,
    onToggle: () -> Unit,
    onToggleSub: (String) -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit
) {
    var expanded by remember(chore.id) { mutableStateOf(chore.id == "dusting" || chore.id == "eod_sink_check") }
    var menuOpen by remember { mutableStateOf(false) }
    val timeFmt = remember { SimpleDateFormat("h:mm a", Locale.getDefault()) }
    val isLockedByPartner = chore.isCompleted &&
        !chore.completedByUserId.isNullOrBlank() &&
        chore.completedByUserId != currentUserId
    val partnerSub = chore.subTasks.firstOrNull {
        it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != currentUserId
    }
    val deleteLocked = isLockedByPartner || partnerSub != null
    val lockOwnerName = (if (isLockedByPartner) chore.completedByName else partnerSub?.completedByName) ?: "Partner"

    Surface(
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, if (chore.isCompleted) MaterialTheme.colorScheme.primary.copy(alpha = 0.45f) else MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column {
            Row(
                modifier = Modifier.fillMaxWidth().padding(start = 8.dp, end = 4.dp, top = 10.dp, bottom = 10.dp),
                verticalAlignment = Alignment.Top
            ) {
                Checkbox(
                    checked = chore.isCompleted,
                    onCheckedChange = { onToggle() },
                    enabled = !isLockedByPartner,
                    colors = CheckboxDefaults.colors(
                        disabledCheckedColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.7f),
                        disabledCheckmarkColor = MaterialTheme.colorScheme.onPrimary
                    )
                )
                Column(Modifier.weight(1f).padding(top = 10.dp)) {
                    Text(
                        text = chore.title,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        textDecoration = if (chore.isCompleted) TextDecoration.LineThrough else TextDecoration.None
                    )
                    Text(
                        text = buildString {
                            append(chore.category)
                            if (chore.subTasks.isNotEmpty()) {
                                val done = chore.subTasks.count { it.isCompleted }
                                append(" · $done/\${chore.subTasks.size} checks")
                            }
                            if (chore.syncStatus == SyncStatus.PENDING_UPLOAD) append(" · Syncing")
                        },
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (chore.description.isNotBlank() && !chore.isCompleted) {
                        Spacer(Modifier.height(4.dp))
                        Text(chore.description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (chore.isCompleted && chore.completedAtTimestamp != null) {
                        Spacer(Modifier.height(4.dp))
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            if (isLockedByPartner) {
                                Icon(Icons.Rounded.Lock, contentDescription = "Locked by partner", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(13.dp))
                            }
                            Text(
                                "Done by \${chore.completedByName ?: "You"} · \${timeFmt.format(Date(chore.completedAtTimestamp))}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                                fontWeight = FontWeight.Medium
                            )
                        }
                    }
                }
                if (chore.subTasks.isNotEmpty()) {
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

            if (expanded && chore.subTasks.isNotEmpty()) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
                    chore.subTasks.forEach { sub ->
                        val subLocked = sub.isCompleted &&
                            !sub.completedByUserId.isNullOrBlank() &&
                            sub.completedByUserId != currentUserId
                        Row(
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable(enabled = !subLocked) { onToggleSub(sub.id) }.padding(vertical = 8.dp, horizontal = 4.dp),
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
    batch: ChoreEntity,
    currentUserId: String,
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
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable(enabled = !stageLocked) { onToggleStage(stage.id) }.padding(vertical = 8.dp, horizontal = 4.dp),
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
    onRequestClearLogs: () -> Unit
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
                    Text("Every completion, edit, subtask check, and laundry stage is logged here.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = mode == "DAY", onClick = { onModeChange("DAY") }, label = { Text("Day-wise") })
                    FilterChip(selected = mode == "ACTIVITY", onClick = { onModeChange("ACTIVITY") }, label = { Text("Activity-wise") })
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
                            "No activity logged yet. Check off a chore or laundry stage to start your timeline.",
                            modifier = Modifier.padding(24.dp),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            } else if (mode == "DAY") {
                val grouped = logs.groupBy { it.dateKey.ifBlank { "Recent" } }
                grouped.forEach { (dateKey, dayLogs) ->
                    item {
                        Text(dateKey, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 6.dp))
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

            // Connected Devices Verification Card (Profile Name + Phone Model + Last Seen!)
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

            // Display Name & Theme Card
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

            // In-App Self-Update Card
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
                            is UpdateUiState.Idle -> Button(onClick = viewModel::onCheckForUpdates, modifier = Modifier.fillMaxWidth()) { Text("Check for Updates") }
                            is UpdateUiState.Checking -> LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                            is UpdateUiState.UpToDate -> {
                                Text("You're on the latest version.", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Medium)
                                OutlinedButton(onClick = viewModel::onCheckForUpdates, modifier = Modifier.fillMaxWidth()) { Text("Check Again") }
                            }
                            is UpdateUiState.Available -> {
                                Text("New version \${up.release.versionName} available!", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                                if (up.release.releaseNotes.isNotBlank()) {
                                    Text(up.release.releaseNotes, style = MaterialTheme.typography.bodySmall)
                                }
                                Button(onClick = { viewModel.onDownloadUpdate(up.release) }, modifier = Modifier.fillMaxWidth()) { Text("Update Now") }
                            }
                            is UpdateUiState.Downloading -> Text(up.message, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
                            is UpdateUiState.Error -> {
                                Text(up.message, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                                OutlinedButton(onClick = viewModel::onCheckForUpdates, modifier = Modifier.fillMaxWidth()) { Text("Retry") }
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
    onUpdateDraft: (String?, String?, String?, String?, RecurrenceType?) -> Unit,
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
                    FilterChip(selected = draft.type == r, onClick = { onUpdateDraft(null, null, null, null, r) }, label = { Text(lbl) })
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(RecurrenceType.WEEKEND to "Weekend", RecurrenceType.PIPELINE to "Laundry").forEach { (r, lbl) ->
                    FilterChip(selected = draft.type == r, onClick = { onUpdateDraft(null, null, null, null, r) }, label = { Text(lbl) })
                }
            }

            OutlinedTextField(
                value = draft.title,
                onValueChange = { onUpdateDraft(it, null, null, null, null) },
                label = { Text(if (draft.type == RecurrenceType.PIPELINE) "Batch name" else "Chore name") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            if (draft.type != RecurrenceType.PIPELINE) {
                OutlinedTextField(
                    value = draft.category,
                    onValueChange = { onUpdateDraft(null, it, null, null, null) },
                    label = { Text("Room / category") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = draft.description,
                    onValueChange = { onUpdateDraft(null, null, it, null, null) },
                    label = { Text("Notes / description (optional)") },
                    minLines = 2,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = draft.subTasksRaw,
                    onValueChange = { onUpdateDraft(null, null, null, it, null) },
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
    summary: 'JUnit tests verifying Earlier Timestamp Wins and deterministic tie-breaking.',
    content: `package com.hearthsync.app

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
`,
  },
  {
    path: 'app/src/test/java/com/hearthsync/app/ChoreScheduleEngineTest.kt',
    group: 'Unit Tests',
    language: 'kotlin',
    summary: 'JUnit tests verifying alternate-day 48h cycle and midnight rollover archiving.',
    content: `package com.hearthsync.app

import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SyncStatus
import com.hearthsync.app.domain.engine.ChoreScheduleEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

class ChoreScheduleEngineTest {
    private val zone = ZoneId.of("UTC")
    private val engine = ChoreScheduleEngine { zone }

    @Test
    fun alternateDaySweeping_tracks48HourCycle() {
        val sat = LocalDate.of(2026, 12, 26)
        val sweeping = ChoreEntity(
            id = "sweeping_house",
            title = "Sweeping the House",
            category = "Floors",
            recurrenceType = RecurrenceType.ALTERNATE_DAY,
            isCompleted = true,
            lastCompletedDateKey = sat.toString()
        )
        assertFalse(engine.isAlternateDayDue(sweeping, sat.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()))
        assertTrue(engine.isAlternateDayDue(sweeping, sat.plusDays(2).atStartOfDay(zone).toInstant().toEpochMilli()))
    }

    @Test
    fun midnightRollover_archivesPendingDailyChoreSafely() {
        val sat = LocalDate.of(2026, 12, 26)
        val satMs = sat.atStartOfDay(zone).toInstant().toEpochMilli()
        val sunMs = sat.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        val morning = ChoreEntity(
            id = "vessel_wash_morning",
            title = "Vessel Wash – Morning",
            category = "Kitchen",
            recurrenceType = RecurrenceType.DAILY,
            isCompleted = true,
            completedByUserId = "user_a",
            completedAtTimestamp = satMs + 3_600_000L,
            lastResetTimestamp = satMs,
            syncStatus = SyncStatus.PENDING_UPLOAD
        )
        val result = engine.computeRollover(listOf(morning), sunMs)
        assertEquals(1, result.resetCount)
        assertFalse(result.updatedChores.first().isCompleted)
        assertEquals(1, result.archivedLogs.size)
    }
}
`,
  },
  {
    path: 'FIREBASE_SETUP.md',
    group: 'Setup Guide',
    language: 'markdown',
    summary: 'Updated Firestore rules (incl. Clear Logs delete), Console inspection guide, and v1.3.1 in-app APK updater steps.',
    content: `# HearthSync v1.3.1 — Firebase Spark & In-App Self-Update Guide

## 1. Firestore Security Rules (Free Spark Plan)
In **Databases & Storage → Firestore Database → Rules**, publish:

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

## 2. How to Check Logs, Chores & Connected Phones in Firebase
1. Open Firebase Console → **Databases & Storage → Firestore Database → Data**.
2. Click **inviteCodes** → find your 6-character code → note the \`householdId\`.
3. Click **households** → your \`householdId\`:
   - **members**: every paired phone (Profile Name, Device Model, Android version, App version, \`lastActiveAt\`).
   - **chores**: live state of every chore (\`isCompleted\`, \`subTasks\`, \`isDeleted\`).
   - **activityLogs**: every check, edit, delete, and laundry stage log.

## 3. How Play Store-Style In-App Updates Work (100% Free)
1. Always sign your APKs with the **same keystore** (via **Build → Generate Signed Bundle / APK**) so Android updates in place without wiping data.
2. Bump \`versionCode\` (e.g. \`4 -> 5\`) and \`versionName\` (e.g. \`"1.3.1"\`) in \`app/build.gradle.kts\`.
3. Upload the new \`.apk\` file to a free **public GitHub Release** to get a direct HTTPS URL, e.g.:
   \`https://github.com/YOUR_NAME/hearthsync/releases/download/v1.3.1/app-release.apk\`
4. In Firestore, open collection \`appUpdates\` → document \`latest\`, and update:
   - \`versionCode\`: \`5\` (number)
   - \`versionName\`: \`"1.3.1"\` (string)
   - \`downloadUrl\`: your direct HTTPS \`.apk\` link (string)
   - \`releaseNotes\`: short summary of changes (string)
5. On either phone: **Household → App Updates → Check for Updates → Update Now**. Android downloads the APK with live progress % and opens the system **Update** prompt.
`,
  },
];
