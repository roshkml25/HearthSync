package com.hearthsync.app.ui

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
            text = { Text("Remove \"${item.batchLabel ?: item.title}\" from both phones?") },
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
                    !state.isOnline -> "Offline · ${state.pendingUploadCount} saved locally"
                    state.isSyncing -> "Syncing with household..."
                    state.pendingUploadCount > 0 -> "Pending upload (${state.pendingUploadCount}) · Tap to sync"
                    state.members.size >= 2 -> "Synced · ${state.members.size} phones ($memberNames)"
                    else -> "Synced · Code ${state.prefs.inviteCode} (Tap to view devices)"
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
                                    "Not scheduled for $selectedHeaderLabel (${state.unscheduledItems.size})",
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
                                    val nextInfo = item.nextScheduledDate?.let { "Next: ${formatShortDate(it)}" } ?: ""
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
                                append(" · $done/${item.subTasks.size} checks")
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
                                "Done by ${item.completedByName ?: "You"} · ${completionDatePrefix}${timeFmt.format(Date(item.completedAtTimestamp))}",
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
                                text = { Text("Locked by ${partnerStage.completedByName ?: "Partner"}", color = MaterialTheme.colorScheme.onSurfaceVariant) },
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
                            Text("${idx + 1}", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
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
                            "${stage.completedByName ?: "You"} · ${timeFmt.format(Date(stage.completedAtTimestamp))}",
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
                                        "${actLogs.size} event(s) · Last by ${last?.completedByName ?: "You"}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.padding(vertical = 4.dp))
                                    actLogs.take(5).forEach { log ->
                                        Text(
                                            "${log.dateKey} · ${timeFmt.format(Date(log.completedAtTimestamp))} — ${log.detail} (${log.completedByName})",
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
                Text("${log.detail} · ${log.completedByName}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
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
                                "Connected Devices (${state.members.size})",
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
                        Text("Installed version: v${BuildConfig.VERSION_NAME} (build ${BuildConfig.VERSION_CODE})", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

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
                                Text("New version ${up.release.versionName} available!", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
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
                                        "Update ${up.versionName} downloaded! Enable 'Install unknown apps' in Settings, then return and tap Install Update."
                                    } else {
                                        "Update ${up.versionName} is ready to install."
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
                        if (member.androidVersion.isNotBlank()) append(" · ${member.androidVersion}")
                        if (member.appVersion.isNotBlank()) append(" · ${member.appVersion}")
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (member.lastActiveAt > 0L) {
                    Text(
                        "Last active ${timeFmt.format(Date(member.lastActiveAt))}",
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
