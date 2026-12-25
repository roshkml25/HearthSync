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
            text = { Text("Remove \"${chore.batchLabel ?: chore.title}\" from both phones?") },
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
                    Text("${(dailyPct * 100).toInt()}%", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                }
            }
        }

        // Sync bar showing exact connected devices & partner names!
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
                "Weekend Checklist (${state.weekendDone}/${state.weekendTotal})",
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
                                append(" · $done/${chore.subTasks.size} checks")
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
                                "Done by ${chore.completedByName ?: "You"} · ${timeFmt.format(Date(chore.completedAtTimestamp))}",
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
                        Text("Installed version: v${BuildConfig.VERSION_NAME} (build ${BuildConfig.VERSION_CODE})", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

                        when (val up = state.updateState) {
                            is UpdateUiState.Idle -> Button(onClick = viewModel::onCheckForUpdates, modifier = Modifier.fillMaxWidth()) { Text("Check for Updates") }
                            is UpdateUiState.Checking -> LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                            is UpdateUiState.UpToDate -> {
                                Text("You're on the latest version.", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Medium)
                                OutlinedButton(onClick = viewModel::onCheckForUpdates, modifier = Modifier.fillMaxWidth()) { Text("Check Again") }
                            }
                            is UpdateUiState.Available -> {
                                Text("New version ${up.release.versionName} available!", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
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
