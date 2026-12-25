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
        get() = Configuration.Builder()
            .setWorkerFactory(workerFactory)
            .build()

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
    summary: 'Edge-to-edge Compose host with ON_RESUME midnight rollover trigger.',
    content: `package com.hearthsync.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.lifecycleScope
import com.hearthsync.app.data.repository.ChoreRepositoryImpl
import com.hearthsync.app.ui.dashboard.DashboardScreen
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

        // Safe midnight/weekend rollover check whenever app comes to foreground
        lifecycle.addObserver(LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                lifecycleScope.launch {
                    repository.runRollover()
                    SyncChoresWorker.enqueue(applicationContext)
                }
            }
        })

        setContent {
            HearthSyncTheme {
                DashboardScreen()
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
    summary: 'Curated Material 3 Forest Sage, Slate, and Partner Indigo tokens.',
    content: `package com.hearthsync.app.ui.theme

import androidx.compose.ui.graphics.Color

val SagePrimary = Color(0xFF1F6F5B)
val SagePrimaryDark = Color(0xFF4DB69A)
val SageContainerLight = Color(0xFFE7F3EF)
val SageContainerDark = Color(0xFF18332C)

val SurfaceLight = Color(0xFFF7F8F6)
val SurfaceContainerLight = Color(0xFFFFFFFF)
val OnSurfaceLight = Color(0xFF141A18)
val MutedTextLight = Color(0xFF5A6560)

val SurfaceDark = Color(0xFF0F1211)
val SurfaceContainerDark = Color(0xFF171C1A)
val OnSurfaceDark = Color(0xFFECF0EE)
val MutedTextDark = Color(0xFF9AA6A1)

val PendingAmber = Color(0xFFB45309)
val PartnerIndigo = Color(0xFF4F46E5)
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/ui/theme/Theme.kt',
    group: 'Compose UI',
    language: 'kotlin',
    summary: 'Material You dynamic color with light/dark fallback palette.',
    content: `package com.hearthsync.app.ui.theme

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext

private val LightColors = lightColorScheme(
    primary = SagePrimary,
    primaryContainer = SageContainerLight,
    background = SurfaceLight,
    surface = SurfaceContainerLight,
    onBackground = OnSurfaceLight,
    onSurface = OnSurfaceLight,
    onSurfaceVariant = MutedTextLight
)

private val DarkColors = darkColorScheme(
    primary = SagePrimaryDark,
    primaryContainer = SageContainerDark,
    background = SurfaceDark,
    surface = SurfaceContainerDark,
    onBackground = OnSurfaceDark,
    onSurface = OnSurfaceDark,
    onSurfaceVariant = MutedTextDark
)

@Composable
fun HearthSyncTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    dynamicColor: Boolean = true,
    content: @Composable () -> Unit
) {
    val context = LocalContext.current
    val colorScheme = when {
        dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        }
        darkTheme -> DarkColors
        else -> LightColors
    }

    MaterialTheme(
        colorScheme = colorScheme,
        content = content
    )
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/ui/dashboard/DashboardViewModel.kt',
    group: 'Compose UI',
    language: 'kotlin',
    summary: 'UDF StateFlow ViewModel with debounced idempotent checkbox toggles.',
    content: `package com.hearthsync.app.ui.dashboard

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.remote.NetworkMonitor
import com.hearthsync.app.data.repository.ChoreRepositoryImpl
import com.hearthsync.app.worker.SyncChoresWorker
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

data class DashboardUiState(
    val todayPriority: List<ChoreEntity> = emptyList(),
    val laundryPipelines: List<ChoreEntity> = emptyList(),
    val weekendChores: List<ChoreEntity> = emptyList(),
    val dailyProgress: Float = 0f,
    val allEodDone: Boolean = false,
    val isOnline: Boolean = true,
    val pendingUploadCount: Int = 0,
    val errorBanner: String? = null
)

@HiltViewModel
class DashboardViewModel @Inject constructor(
    @ApplicationContext private val context: Context,
    private val repository: ChoreRepositoryImpl,
    networkMonitor: NetworkMonitor
) : ViewModel() {

    private val lastTapTimeMs = mutableMapOf<String, Long>()
    private val errorState = MutableStateFlow<String?>(null)

    val uiState: StateFlow<DashboardUiState> = combine(
        repository.observeChores(),
        networkMonitor.isOnline,
        repository.observePendingUploadCount(),
        errorState
    ) { chores, online, pendingCount, error ->
        val priority = chores.filter {
            it.recurrenceType == RecurrenceType.DAILY || it.recurrenceType == RecurrenceType.ALTERNATE_DAY
        }
        val pipelines = chores.filter { it.recurrenceType == RecurrenceType.PIPELINE }
        val weekend = chores.filter { it.recurrenceType == RecurrenceType.WEEKEND }
        val dailyOnly = chores.filter { it.recurrenceType == RecurrenceType.DAILY }
        val doneCount = dailyOnly.count { it.isCompleted }
        val progress = if (dailyOnly.isEmpty()) 0f else doneCount.toFloat() / dailyOnly.size
        val eodDone = dailyOnly.filter { it.isEodRequired }.let { req ->
            req.isNotEmpty() && req.all { it.isCompleted }
        }

        if (online && pendingCount > 0) {
            SyncChoresWorker.enqueue(context)
        }

        DashboardUiState(
            todayPriority = priority,
            laundryPipelines = pipelines,
            weekendChores = weekend,
            dailyProgress = progress,
            allEodDone = eodDone,
            isOnline = online,
            pendingUploadCount = pendingCount,
            errorBanner = error
        )
    }.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5_000),
        initialValue = DashboardUiState()
    )

    fun onToggleChore(choreId: String) {
        // Debounce rapid double-taps to guarantee idempotent state flips
        val now = System.currentTimeMillis()
        val prev = lastTapTimeMs[choreId] ?: 0L
        if (now - prev < 280L) return
        lastTapTimeMs[choreId] = now

        viewModelScope.launch {
            repository.toggleChoreLocal(choreId, now)
                .onSuccess {
                    errorState.value = null
                    SyncChoresWorker.enqueue(context)
                }
                .onFailure { errorState.value = "Could not update chore locally." }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/ui/dashboard/DashboardScreen.kt',
    group: 'Compose UI',
    language: 'kotlin',
    summary: 'Material 3 dashboard with progress ring, sync status pill, haptic feedback, and laundry stepper.',
    content: `package com.hearthsync.app.ui.dashboard

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.hearthsync.app.data.local.entity.ChoreEntity

@Composable
fun DashboardScreen(viewModel: DashboardViewModel = hiltViewModel()) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val haptics = LocalHapticFeedback.current
    val animatedProgress by animateFloatAsState(state.dailyProgress, label = "daily_progress")

    Scaffold(containerColor = MaterialTheme.colorScheme.background) { innerPadding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(innerPadding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text("HearthSync", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                        val syncText = when {
                            !state.isOnline -> "Offline · Saved locally"
                            state.pendingUploadCount > 0 -> "Syncing \${state.pendingUploadCount} change(s)..."
                            else -> "Synced"
                        }
                        Text(syncText, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    CircularProgressIndicator(
                        progress = { animatedProgress },
                        modifier = Modifier.size(48.dp),
                        strokeWidth = 5.dp
                    )
                }
            }

            item {
                AnimatedVisibility(visible = state.allEodDone) {
                    Surface(
                        color = MaterialTheme.colorScheme.primaryContainer,
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "All End-of-Day chores and the sink check are complete.",
                            modifier = Modifier.padding(16.dp),
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = FontWeight.Medium
                        )
                    }
                }
            }

            item {
                Text("Today's Priority", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            }

            items(state.todayPriority, key = { it.id }) { chore ->
                ChoreCardRow(
                    chore = chore,
                    onToggle = {
                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                        viewModel.onToggleChore(chore.id)
                    }
                )
            }

            item {
                Spacer(Modifier.height(4.dp))
                Text("Laundry Pipeline", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            }

            items(state.laundryPipelines, key = { it.id }) { batch ->
                val doneStages = batch.subTasks.count { it.isCompleted }
                val totalStages = batch.subTasks.size.coerceAtLeast(1)
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = MaterialTheme.colorScheme.surface,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(batch.batchLabel ?: batch.title, fontWeight = FontWeight.SemiBold)
                        LinearProgressIndicator(
                            progress = { doneStages.toFloat() / totalStages },
                            modifier = Modifier.fillMaxWidth()
                        )
                        Text(
                            text = "$doneStages of $totalStages stages done",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            item {
                Spacer(Modifier.height(4.dp))
                Text("Weekend Checklist", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            }

            items(state.weekendChores, key = { it.id }) { chore ->
                ChoreCardRow(
                    chore = chore,
                    onToggle = {
                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                        viewModel.onToggleChore(chore.id)
                    }
                )
            }
        }
    }
}

@Composable
private fun ChoreCardRow(chore: ChoreEntity, onToggle: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Checkbox(checked = chore.isCompleted, onCheckedChange = { onToggle() })
            Column(Modifier.weight(1f)) {
                Text(
                    text = chore.title,
                    fontWeight = FontWeight.Medium,
                    textDecoration = if (chore.isCompleted) TextDecoration.LineThrough else TextDecoration.None
                )
                if (chore.description.isNotBlank()) {
                    Text(
                        text = chore.description,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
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

    private fun sampleChore(
        completed: Boolean,
        userId: String?,
        ts: Long?,
        syncStatus: SyncStatus = SyncStatus.PENDING_UPLOAD
    ) = ChoreEntity(
        id = "vessel_wash_morning",
        title = "Vessel Wash – Morning",
        category = "Kitchen",
        recurrenceType = RecurrenceType.DAILY,
        isCompleted = completed,
        completedByUserId = userId,
        completedAtTimestamp = ts,
        syncStatus = syncStatus
    )

    @Test
    fun earlierTimestampStrictlyWins_userABeatsUserB() {
        val userATime = 1_766_743_512_000L // 10:05:12 AM
        val userBTime = 1_766_743_725_000L // 10:08:45 AM

        val localB = sampleChore(true, "user_b", userBTime)
        val remoteA = sampleChore(true, "user_a", userATime)

        val result = ConflictResolver.resolve(local = localB, remote = remoteA)

        assertTrue(result.hadConflict)
        assertEquals("user_a", result.winner.completedByUserId)
        assertEquals(userATime, result.winner.completedAtTimestamp)
        assertEquals(SyncStatus.SYNCED, result.winner.syncStatus)
    }

    @Test
    fun exactTieResolvesDeterministicallyOnBothPhones() {
        val sameTs = 1_766_743_512_000L
        val a = sampleChore(true, "user_a", sameTs)
        val b = sampleChore(true, "user_b", sameTs)

        val ab = ConflictResolver.resolve(a, b)
        val ba = ConflictResolver.resolve(b, a)

        assertEquals(ab.winner.completedByUserId, ba.winner.completedByUserId)
        assertEquals("user_a", ab.winner.completedByUserId)
    }
}
`,
  },
  {
    path: 'app/src/test/java/com/hearthsync/app/ChoreScheduleEngineTest.kt',
    group: 'Unit Tests',
    language: 'kotlin',
    summary: 'JUnit tests verifying alternate-day 48h cycle, weekend Sat-Sun window, and midnight rollover.',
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
        val satMs = sat.atStartOfDay(zone).toInstant().toEpochMilli()
        val sweeping = ChoreEntity(
            id = "sweeping_house",
            title = "Sweeping the House",
            category = "Floors",
            recurrenceType = RecurrenceType.ALTERNATE_DAY,
            isCompleted = true,
            lastCompletedDateKey = sat.toString()
        )

        val sunMs = sat.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        val monMs = sat.plusDays(2).atStartOfDay(zone).toInstant().toEpochMilli()

        assertTrue(engine.isAlternateDayDue(sweeping, satMs))
        assertFalse(engine.isAlternateDayDue(sweeping, sunMs))
        assertTrue(engine.isAlternateDayDue(sweeping, monMs))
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
        assertTrue(result.archivedLogs.first().wasPendingUpload)
    }
}
`,
  },
  {
    path: 'FIREBASE_SETUP.md',
    group: 'Setup Guide',
    language: 'markdown',
    summary: 'Step-by-step zero-cost Firebase Spark plan setup, Firestore security rules, and Android Studio guide.',
    content: `# HearthSync — Zero-Cost Firebase Spark & Android Studio Setup

Everything in this project uses **100% free tiers** and open-source libraries. No billing account is required.

## 1. Create a Free Firebase Spark Project
1. Go to [console.firebase.google.com](https://console.firebase.google.com/) and click **Add project**.
2. Name it \`HearthSync\`. Leave **Spark (Free)** plan active — do **not** attach a billing card.
3. Click the **Android** icon to register your app:
   - **Android package name:** \`com.hearthsync.app\`
   - Download \`google-services.json\` and place it at \`app/google-services.json\`.

## 2. Enable Anonymous Auth (Free)
1. Open **Build -> Authentication -> Sign-in method**.
2. Enable **Anonymous** sign-in and save. (Optional: add **Google** sign-in at zero cost.)

## 3. Create Cloud Firestore & Apply Security Rules
1. Open **Build -> Firestore Database -> Create database**.
2. Start in **production mode** and select the region closest to your home.
3. Paste these rules in the **Rules** tab and click **Publish**:

\`\`\`javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /inviteCodes/{code} {
      allow read, create: if request.auth != null && code.size() == 6;
      allow update, delete: if false;
    }

    match /households/{householdId}/choreStates/{docId} {
      allow read, create, update: if request.auth != null;
      allow delete: if false;
    }
  }
}
\`\`\`

## 4. Open & Run in Android Studio
1. Extract the downloaded ZIP archive.
2. Open the root folder in **Android Studio Ladybug (2024.2+)** or newer.
3. Ensure \`app/google-services.json\` is in place.
4. Let Gradle sync (JDK 17 is bundled with Android Studio).
5. Run on two Android phones or emulators:
   - On **Phone 1**, tap **Create Household** to generate a 6-character invite code.
   - On **Phone 2**, enter that code to link both devices in real time.

## 5. Run Unit Tests
\`\`\`bash
./gradlew testDebugUnitTest
\`\`\`
`,
  },
];
