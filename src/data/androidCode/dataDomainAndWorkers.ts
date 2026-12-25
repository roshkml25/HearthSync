import type { AndroidSourceFile } from './gradleAndManifest';

export const DATA_DOMAIN_AND_WORKER_FILES: AndroidSourceFile[] = [
  {
    path: 'app/src/main/java/com/hearthsync/app/data/local/entity/ChoreEntity.kt',
    group: 'Room & Data',
    language: 'kotlin',
    summary: 'Extensible Room entity with JSON subtasks, UTC timestamps, and sync queue state.',
    content: `package com.hearthsync.app.data.local.entity

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import kotlinx.serialization.Serializable

enum class RecurrenceType {
    DAILY,
    ALTERNATE_DAY,
    WEEKEND,
    PIPELINE
}

enum class SyncStatus {
    SYNCED,
    PENDING_UPLOAD
}

@Serializable
data class SubTaskItem(
    val id: String,
    val title: String,
    val isCompleted: Boolean = false,
    val completedByUserId: String? = null,
    val completedAtTimestamp: Long? = null
)

@Entity(
    tableName = "chores",
    indices = [
        Index(value = ["recurrenceType"]),
        Index(value = ["syncStatus"])
    ]
)
data class ChoreEntity(
    @PrimaryKey val id: String,
    val title: String,
    val category: String,
    val description: String = "",
    val recurrenceType: RecurrenceType,
    val subTasks: List<SubTaskItem> = emptyList(),
    val isCompleted: Boolean = false,
    val completedByUserId: String? = null,
    val completedAtTimestamp: Long? = null, // UTC epoch millis
    val lastResetTimestamp: Long = 0L,      // UTC epoch millis
    val lastUpdatedTimestamp: Long = 0L,    // UTC epoch millis
    val lastCompletedDateKey: String? = null, // Local yyyy-MM-dd for 48h alternate-day calc
    val batchLabel: String? = null,         // Supports multiple concurrent laundry batches
    val isEodRequired: Boolean = false,
    val pendingUncheck: Boolean = false,
    val syncStatus: SyncStatus = SyncStatus.SYNCED
)

@Entity(tableName = "chore_logs")
data class ChoreLogEntity(
    @PrimaryKey val id: String,
    val choreId: String,
    val title: String,
    val recurrenceType: RecurrenceType,
    val cycleIdentifier: String,
    val completedByUserId: String,
    val completedAtTimestamp: Long,
    val archivedAtTimestamp: Long,
    val wasPendingUpload: Boolean
)
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/data/local/converter/ChoreTypeConverters.kt',
    group: 'Room & Data',
    language: 'kotlin',
    summary: 'Safe kotlinx.serialization TypeConverters guarded against corrupt JSON.',
    content: `package com.hearthsync.app.data.local.converter

import androidx.room.TypeConverter
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SubTaskItem
import com.hearthsync.app.data.local.entity.SyncStatus
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

class ChoreTypeConverters {
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        isLenient = true
    }

    @TypeConverter
    fun fromSubTaskList(items: List<SubTaskItem>): String =
        runCatching { json.encodeToString(items) }.getOrDefault("[]")

    @TypeConverter
    fun toSubTaskList(raw: String?): List<SubTaskItem> {
        if (raw.isNullOrBlank()) return emptyList()
        return runCatching { json.decodeFromString<List<SubTaskItem>>(raw) }
            .getOrDefault(emptyList())
    }

    @TypeConverter
    fun fromRecurrenceType(type: RecurrenceType): String = type.name

    @TypeConverter
    fun toRecurrenceType(raw: String?): RecurrenceType =
        runCatching { RecurrenceType.valueOf(raw.orEmpty()) }
            .getOrDefault(RecurrenceType.DAILY)

    @TypeConverter
    fun fromSyncStatus(status: SyncStatus): String = status.name

    @TypeConverter
    fun toSyncStatus(raw: String?): SyncStatus =
        runCatching { SyncStatus.valueOf(raw.orEmpty()) }
            .getOrDefault(SyncStatus.SYNCED)
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/data/local/dao/ChoreDao.kt',
    group: 'Room & Data',
    language: 'kotlin',
    summary: 'Reactive Flow queries and atomic upsert/archive operations.',
    content: `package com.hearthsync.app.data.local.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.ChoreLogEntity
import com.hearthsync.app.data.local.entity.SyncStatus
import kotlinx.coroutines.flow.Flow

@Dao
interface ChoreDao {
    @Query("SELECT * FROM chores ORDER BY recurrenceType ASC, id ASC")
    fun observeAllChores(): Flow<List<ChoreEntity>>

    @Query("SELECT * FROM chore_logs ORDER BY archivedAtTimestamp DESC LIMIT 60")
    fun observeRecentLogs(): Flow<List<ChoreLogEntity>>

    @Query("SELECT COUNT(*) FROM chores WHERE syncStatus = :status")
    fun observeCountBySyncStatus(status: SyncStatus): Flow<Int>

    @Query("SELECT * FROM chores WHERE id = :id LIMIT 1")
    suspend fun getChoreById(id: String): ChoreEntity?

    @Query("SELECT * FROM chores WHERE syncStatus = :status")
    suspend fun getChoresBySyncStatus(status: SyncStatus): List<ChoreEntity>

    @Query("SELECT * FROM chores")
    suspend fun getAllChoresSnapshot(): List<ChoreEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertChore(chore: ChoreEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertChores(chores: List<ChoreEntity>)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insertMissingChores(chores: List<ChoreEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertLogs(logs: List<ChoreLogEntity>)

    @Transaction
    suspend fun applyRollover(updatedChores: List<ChoreEntity>, logs: List<ChoreLogEntity>) {
        if (logs.isNotEmpty()) insertLogs(logs)
        if (updatedChores.isNotEmpty()) upsertChores(updatedChores)
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/data/local/AppDatabase.kt',
    group: 'Room & Data',
    language: 'kotlin',
    summary: 'Room database with safe first-launch pre-population of all 8 default chores.',
    content: `package com.hearthsync.app.data.local

import androidx.room.Database
import androidx.room.RoomDatabase
import androidx.room.TypeConverters
import com.hearthsync.app.data.local.converter.ChoreTypeConverters
import com.hearthsync.app.data.local.dao.ChoreDao
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.ChoreLogEntity
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SubTaskItem
import java.time.LocalDate
import java.time.ZoneId

@Database(
    entities = [ChoreEntity::class, ChoreLogEntity::class],
    version = 1,
    exportSchema = true
)
@TypeConverters(ChoreTypeConverters::class)
abstract class AppDatabase : RoomDatabase() {
    abstract fun choreDao(): ChoreDao

    companion object {
        const val DATABASE_NAME = "hearthsync.db"

        fun defaultChores(nowMs: Long = System.currentTimeMillis()): List<ChoreEntity> {
            val today = LocalDate.now()
            val startOfDay = today.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
            val twoDaysAgoKey = today.minusDays(2).toString()

            return listOf(
                ChoreEntity(
                    id = "vessel_wash_morning",
                    title = "Vessel Wash – Morning",
                    category = "Kitchen",
                    description = "Wash breakfast utensils, cooker vessels, and wipe the stove counter.",
                    recurrenceType = RecurrenceType.DAILY,
                    subTasks = listOf(SubTaskItem("vwm_1", "Morning vessels washed & racked")),
                    lastResetTimestamp = startOfDay,
                    lastUpdatedTimestamp = nowMs,
                    isEodRequired = true
                ),
                ChoreEntity(
                    id = "vessel_wash_evening",
                    title = "Vessel Wash – Evening",
                    category = "Kitchen",
                    description = "Clear dinner plates, pans, and tea cups before winding down.",
                    recurrenceType = RecurrenceType.DAILY,
                    subTasks = listOf(SubTaskItem("vwe_1", "Evening vessels washed & dried")),
                    lastResetTimestamp = startOfDay,
                    lastUpdatedTimestamp = nowMs,
                    isEodRequired = true
                ),
                ChoreEntity(
                    id = "eod_sink_check",
                    title = "EOD Sink Check",
                    category = "Kitchen",
                    description = "Confirm the kitchen sink is completely clean and empty by End of Day.",
                    recurrenceType = RecurrenceType.DAILY,
                    subTasks = listOf(
                        SubTaskItem("eod_1", "Zero dishes left inside sink"),
                        SubTaskItem("eod_2", "Drain catcher emptied & basin rinsed")
                    ),
                    lastResetTimestamp = startOfDay,
                    lastUpdatedTimestamp = nowMs,
                    isEodRequired = true
                ),
                ChoreEntity(
                    id = "sweeping_house",
                    title = "Sweeping the House",
                    category = "Floors",
                    description = "Sweep all rooms every alternate day (48-hour cycle).",
                    recurrenceType = RecurrenceType.ALTERNATE_DAY,
                    lastResetTimestamp = startOfDay,
                    lastUpdatedTimestamp = nowMs,
                    lastCompletedDateKey = twoDaysAgoKey
                ),
                ChoreEntity(
                    id = "clean_toilets_basins",
                    title = "Clean Toilets & Wash Basins",
                    category = "Bathrooms",
                    description = "Scrub bowls, disinfect seats, wipe mirrors, and rinse wash basins.",
                    recurrenceType = RecurrenceType.WEEKEND,
                    lastResetTimestamp = startOfDay,
                    lastUpdatedTimestamp = nowMs
                ),
                ChoreEntity(
                    id = "dusting",
                    title = "Dusting",
                    category = "Living Space",
                    description = "Dust high surfaces before mopping floors.",
                    recurrenceType = RecurrenceType.WEEKEND,
                    subTasks = listOf(
                        SubTaskItem("dust_fans", "Ceiling / table fans"),
                        SubTaskItem("dust_computer", "Computer / monitor"),
                        SubTaskItem("dust_speakers", "Speakers"),
                        SubTaskItem("dust_surfaces", "General surfaces & shelves")
                    ),
                    lastResetTimestamp = startOfDay,
                    lastUpdatedTimestamp = nowMs
                ),
                ChoreEntity(
                    id = "mopping_house",
                    title = "Mopping the House",
                    category = "Floors",
                    description = "Wet-mop all rooms after sweeping and dusting are complete.",
                    recurrenceType = RecurrenceType.WEEKEND,
                    lastResetTimestamp = startOfDay,
                    lastUpdatedTimestamp = nowMs
                ),
                ChoreEntity(
                    id = "laundry_batch_1",
                    title = "Clothes Management",
                    category = "Laundry",
                    description = "Progressive 5-stage laundry pipeline.",
                    recurrenceType = RecurrenceType.PIPELINE,
                    batchLabel = "Batch 1 · Everyday Wear",
                    subTasks = listOf(
                        SubTaskItem("l1_1", "Loading"),
                        SubTaskItem("l1_2", "Drying"),
                        SubTaskItem("l1_3", "Folding"),
                        SubTaskItem("l1_4", "Giving for Iron"),
                        SubTaskItem("l1_5", "Putting in Wardrobe")
                    ),
                    lastResetTimestamp = startOfDay,
                    lastUpdatedTimestamp = nowMs
                )
            )
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/data/local/preferences/UserPreferencesStore.kt',
    group: 'Room & Data',
    language: 'kotlin',
    summary: 'Jetpack DataStore holding household pairing code, user ID, and theme preference.',
    content: `package com.hearthsync.app.data.local.preferences

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.map
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

private val Context.dataStore by preferencesDataStore(name = "hearthsync_prefs")

data class UserPrefs(
    val userId: String = "",
    val displayName: String = "You",
    val partnerName: String = "Partner",
    val householdId: String = "",
    val inviteCode: String = "",
    val themeMode: String = "SYSTEM"
)

@Singleton
class UserPreferencesStore @Inject constructor(
    @ApplicationContext private val context: Context
) {
    private object Keys {
        val USER_ID = stringPreferencesKey("user_id")
        val DISPLAY_NAME = stringPreferencesKey("display_name")
        val PARTNER_NAME = stringPreferencesKey("partner_name")
        val HOUSEHOLD_ID = stringPreferencesKey("household_id")
        val INVITE_CODE = stringPreferencesKey("invite_code")
        val THEME_MODE = stringPreferencesKey("theme_mode")
    }

    val prefsFlow: Flow<UserPrefs> = context.dataStore.data
        .catch { ex ->
            if (ex is IOException) emit(emptyPreferences()) else throw ex
        }
        .map { p ->
            UserPrefs(
                userId = p[Keys.USER_ID].orEmpty(),
                displayName = p[Keys.DISPLAY_NAME] ?: "You",
                partnerName = p[Keys.PARTNER_NAME] ?: "Partner",
                householdId = p[Keys.HOUSEHOLD_ID].orEmpty(),
                inviteCode = p[Keys.INVITE_CODE].orEmpty(),
                themeMode = p[Keys.THEME_MODE] ?: "SYSTEM"
            )
        }

    suspend fun saveHousehold(householdId: String, inviteCode: String) {
        runCatching {
            context.dataStore.edit { p ->
                p[Keys.HOUSEHOLD_ID] = householdId
                p[Keys.INVITE_CODE] = inviteCode
            }
        }
    }

    suspend fun saveUserIdentity(userId: String, displayName: String) {
        runCatching {
            context.dataStore.edit { p ->
                p[Keys.USER_ID] = userId
                p[Keys.DISPLAY_NAME] = displayName
            }
        }
    }

    suspend fun saveThemeMode(mode: String) {
        runCatching {
            context.dataStore.edit { p -> p[Keys.THEME_MODE] = mode }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/domain/engine/ChoreScheduleEngine.kt',
    group: 'Domain & Sync',
    language: 'kotlin',
    summary: 'Timezone-safe Daily 12 AM, Alternate-Day 48h, and Weekend Sat-Sun calculations.',
    content: `package com.hearthsync.app.domain.engine

import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.ChoreLogEntity
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SyncStatus
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

data class RolloverResult(
    val updatedChores: List<ChoreEntity>,
    val archivedLogs: List<ChoreLogEntity>,
    val resetCount: Int
)

class ChoreScheduleEngine(
    private val zoneProvider: () -> ZoneId = { ZoneId.systemDefault() }
) {
    fun localDateFromUtc(utcMillis: Long): LocalDate =
        Instant.ofEpochMilli(utcMillis).atZone(zoneProvider()).toLocalDate()

    fun startOfLocalDayUtc(date: LocalDate): Long =
        date.atStartOfDay(zoneProvider()).toInstant().toEpochMilli()

    /** Saturday 12:00 AM anchor for the weekend cycle containing [nowMs]. */
    fun weekendCycleStartDate(nowMs: Long): LocalDate {
        val today = localDateFromUtc(nowMs)
        return when (today.dayOfWeek) {
            DayOfWeek.SATURDAY -> today
            DayOfWeek.SUNDAY -> today.minusDays(1)
            else -> today.plusDays((DayOfWeek.SATURDAY.value - today.dayOfWeek.value).toLong())
        }
    }

    fun isWeekendActive(nowMs: Long): Boolean {
        val dow = localDateFromUtc(nowMs).dayOfWeek
        return dow == DayOfWeek.SATURDAY || dow == DayOfWeek.SUNDAY
    }

    fun isAlternateDayDue(chore: ChoreEntity, nowMs: Long): Boolean {
        val lastKey = chore.lastCompletedDateKey ?: return true
        val lastDate = runCatching { LocalDate.parse(lastKey) }.getOrNull() ?: return true
        val today = localDateFromUtc(nowMs)
        val days = ChronoUnit.DAYS.between(lastDate, today)
        return days <= 0L || days >= 2L
    }

    fun nextAlternateDueDate(chore: ChoreEntity, nowMs: Long): LocalDate {
        val today = localDateFromUtc(nowMs)
        val lastKey = chore.lastCompletedDateKey ?: return today
        val lastDate = runCatching { LocalDate.parse(lastKey) }.getOrNull() ?: return today
        val candidate = lastDate.plusDays(2)
        return if (candidate.isBefore(today)) today else candidate
    }

    fun buildCycleIdentifier(chore: ChoreEntity, nowMs: Long): String {
        val today = localDateFromUtc(nowMs)
        return when (chore.recurrenceType) {
            RecurrenceType.DAILY -> "D-$today"
            RecurrenceType.ALTERNATE_DAY -> {
                val lastDate = chore.lastCompletedDateKey?.let {
                    runCatching { LocalDate.parse(it) }.getOrNull()
                }
                if (lastDate != null && ChronoUnit.DAYS.between(lastDate, today) <= 1L) {
                    "A-$lastDate"
                } else {
                    "A-$today"
                }
            }
            RecurrenceType.WEEKEND -> "W-\${weekendCycleStartDate(nowMs)}"
            RecurrenceType.PIPELINE -> "P-\${chore.id}"
        }
    }

    fun buildDocumentId(householdId: String, choreId: String, cycleId: String): String =
        "\${householdId}_\${choreId}_\${cycleId}".replace(Regex("[^a-zA-Z0-9_-]"), "")

    /**
     * Archives completed tasks across midnight / weekend boundaries while recording
     * whether an entry had not yet been uploaded (preserving audit safety offline).
     */
    fun computeRollover(chores: List<ChoreEntity>, nowMs: Long): RolloverResult {
        val today = localDateFromUtc(nowMs)
        val startOfTodayMs = startOfLocalDayUtc(today)
        val weekendStartMs = startOfLocalDayUtc(weekendCycleStartDate(nowMs))
        val weekendActive = isWeekendActive(nowMs)

        val updated = mutableListOf<ChoreEntity>()
        val logs = mutableListOf<ChoreLogEntity>()
        var resets = 0

        for (chore in chores) {
            if (chore.recurrenceType == RecurrenceType.PIPELINE) continue

            val shouldResetDaily =
                chore.recurrenceType == RecurrenceType.DAILY && chore.lastResetTimestamp < startOfTodayMs
            val shouldResetWeekend =
                chore.recurrenceType == RecurrenceType.WEEKEND &&
                    weekendActive &&
                    chore.lastResetTimestamp < weekendStartMs
            val shouldResetAlt =
                chore.recurrenceType == RecurrenceType.ALTERNATE_DAY &&
                    chore.isCompleted &&
                    isAlternateDayDue(chore, nowMs) &&
                    chore.lastCompletedDateKey != today.toString()

            if (shouldResetDaily || shouldResetWeekend || shouldResetAlt) {
                if (chore.isCompleted && chore.completedAtTimestamp != null) {
                    logs += ChoreLogEntity(
                        id = "log_\${chore.id}_\${chore.lastResetTimestamp}",
                        choreId = chore.id,
                        title = chore.title,
                        recurrenceType = chore.recurrenceType,
                        cycleIdentifier = buildCycleIdentifier(chore, chore.lastResetTimestamp.coerceAtLeast(1L)),
                        completedByUserId = chore.completedByUserId ?: "unknown",
                        completedAtTimestamp = chore.completedAtTimestamp,
                        archivedAtTimestamp = nowMs,
                        wasPendingUpload = chore.syncStatus == SyncStatus.PENDING_UPLOAD
                    )
                }
                updated += chore.copy(
                    isCompleted = false,
                    completedByUserId = null,
                    completedAtTimestamp = null,
                    lastResetTimestamp = if (shouldResetWeekend) weekendStartMs else startOfTodayMs,
                    lastUpdatedTimestamp = nowMs,
                    pendingUncheck = false,
                    syncStatus = SyncStatus.SYNCED,
                    subTasks = chore.subTasks.map {
                        it.copy(isCompleted = false, completedByUserId = null, completedAtTimestamp = null)
                    }
                )
                resets++
            }
        }

        return RolloverResult(updated, logs, resets)
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/domain/engine/ConflictResolver.kt',
    group: 'Domain & Sync',
    language: 'kotlin',
    summary: 'Deterministic Earlier Timestamp Wins merge engine for dual-device offline conflicts.',
    content: `package com.hearthsync.app.domain.engine

import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.SubTaskItem
import com.hearthsync.app.data.local.entity.SyncStatus

data class ConflictResolution(
    val winner: ChoreEntity,
    val hadConflict: Boolean,
    val explanation: String
)

object ConflictResolver {

    /**
     * Deterministic rule:
     * 1. If both devices completed the chore offline -> STRICTLY EARLIER completedAtTimestamp wins.
     * 2. Exact millisecond tie -> lexicographically smaller userId wins so all phones converge identically.
     * 3. One completed vs one incomplete -> completed wins unless the incomplete record explicitly
     *    unchecked the chore at a timestamp strictly later than the completion.
     * 4. Both incomplete -> merge sub-tasks individually using the earlier completion timestamp.
     */
    fun resolve(local: ChoreEntity, remote: ChoreEntity): ConflictResolution {
        if (local.isCompleted && remote.isCompleted) {
            val localTs = local.completedAtTimestamp ?: Long.MAX_VALUE
            val remoteTs = remote.completedAtTimestamp ?: Long.MAX_VALUE

            if (localTs == remoteTs && local.completedByUserId == remote.completedByUserId) {
                return ConflictResolution(
                    winner = local.copy(syncStatus = SyncStatus.SYNCED, pendingUncheck = false),
                    hadConflict = false,
                    explanation = "Records already identical."
                )
            }

            val winner = when {
                remoteTs < localTs -> remote
                localTs < remoteTs -> local
                (remote.completedByUserId ?: "zzz") < (local.completedByUserId ?: "zzz") -> remote
                else -> local
            }

            val reason = if (localTs == remoteTs) {
                "Timestamp tie resolved deterministically by user ID."
            } else {
                "Earlier UTC completion timestamp strictly won."
            }

            return ConflictResolution(
                winner = winner.copy(syncStatus = SyncStatus.SYNCED, pendingUncheck = false),
                hadConflict = true,
                explanation = reason
            )
        }

        if (local.isCompleted != remote.isCompleted) {
            val completed = if (local.isCompleted) local else remote
            val incomplete = if (local.isCompleted) remote else local
            val completedAt = completed.completedAtTimestamp ?: 0L

            return if (incomplete.pendingUncheck && incomplete.lastUpdatedTimestamp > completedAt) {
                ConflictResolution(
                    winner = incomplete.copy(syncStatus = SyncStatus.SYNCED),
                    hadConflict = true,
                    explanation = "Explicit uncheck occurred after completion."
                )
            } else {
                ConflictResolution(
                    winner = completed.copy(syncStatus = SyncStatus.SYNCED, pendingUncheck = false),
                    hadConflict = false,
                    explanation = "Completed state preserved over stale incomplete copy."
                )
            }
        }

        // Merge subtasks when parent is still incomplete
        val allIds = (local.subTasks.map { it.id } + remote.subTasks.map { it.id }).distinct()
        val localMap = local.subTasks.associateBy { it.id }
        val remoteMap = remote.subTasks.associateBy { it.id }
        var subConflict = false

        val mergedSubs = allIds.mapNotNull { id ->
            val a = localMap[id]
            val b = remoteMap[id]
            when {
                a != null && b == null -> a
                a == null && b != null -> b
                a != null && b != null -> mergeSubTask(a, b, local, remote).also {
                    if (a.isCompleted && b.isCompleted &&
                        (a.completedAtTimestamp != b.completedAtTimestamp ||
                            a.completedByUserId != b.completedByUserId)
                    ) {
                        subConflict = true
                    }
                }
                else -> null
            }
        }

        val base = if (local.lastUpdatedTimestamp >= remote.lastUpdatedTimestamp) local else remote
        val allDone = mergedSubs.isNotEmpty() && mergedSubs.all { it.isCompleted }

        return ConflictResolution(
            winner = base.copy(
                subTasks = mergedSubs,
                isCompleted = allDone,
                syncStatus = SyncStatus.SYNCED,
                pendingUncheck = false
            ),
            hadConflict = subConflict,
            explanation = if (subConflict) "Earlier subtask timestamp won." else "Subtasks merged."
        )
    }

    private fun mergeSubTask(
        a: SubTaskItem,
        b: SubTaskItem,
        localParent: ChoreEntity,
        remoteParent: ChoreEntity
    ): SubTaskItem {
        if (a.isCompleted && b.isCompleted) {
            val aTs = a.completedAtTimestamp ?: Long.MAX_VALUE
            val bTs = b.completedAtTimestamp ?: Long.MAX_VALUE
            return when {
                aTs < bTs -> a
                bTs < aTs -> b
                (a.completedByUserId ?: "zzz") <= (b.completedByUserId ?: "zzz") -> a
                else -> b
            }
        }
        if (a.isCompleted != b.isCompleted) {
            val done = if (a.isCompleted) a else b
            val undone = if (a.isCompleted) b else a
            val undoneParent = if (a.isCompleted) remoteParent else localParent
            return if (
                undoneParent.pendingUncheck &&
                undoneParent.lastUpdatedTimestamp > (done.completedAtTimestamp ?: 0L)
            ) undone else done
        }
        return a
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/data/remote/NetworkMonitor.kt',
    group: 'Domain & Sync',
    language: 'kotlin',
    summary: 'ConnectivityManager callback checking NET_CAPABILITY_VALIDATED to avoid captive portals.',
    content: `package com.hearthsync.app.data.remote

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class NetworkMonitor @Inject constructor(
    @ApplicationContext private val context: Context
) {
    private val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    fun isCurrentlyValidatedOnline(): Boolean = runCatching {
        val active = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(active) ?: return false
        caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }.getOrDefault(false)

    val isOnline: Flow<Boolean> = callbackFlow {
        trySend(isCurrentlyValidatedOnline())

        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                trySend(isCurrentlyValidatedOnline())
            }

            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                val validated = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                    caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                trySend(validated)
            }

            override fun onLost(network: Network) {
                trySend(isCurrentlyValidatedOnline())
            }
        }

        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()

        runCatching { cm.registerNetworkCallback(request, callback) }
        awaitClose { runCatching { cm.unregisterNetworkCallback(callback) } }
    }.distinctUntilChanged()
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/data/repository/ChoreRepositoryImpl.kt',
    group: 'Domain & Sync',
    language: 'kotlin',
    summary: 'Local-first Room writes, Firestore Transaction Earlier-Timestamp-Wins sync, and 6-char Household Pairing.',
    content: `package com.hearthsync.app.data.repository

import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.hearthsync.app.data.local.dao.ChoreDao
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SubTaskItem
import com.hearthsync.app.data.local.entity.SyncStatus
import com.hearthsync.app.data.local.preferences.UserPreferencesStore
import com.hearthsync.app.domain.engine.ChoreScheduleEngine
import com.hearthsync.app.domain.engine.ConflictResolver
import kotlinx.coroutines.flow.Flow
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
    fun observeChores(): Flow<List<ChoreEntity>> = choreDao.observeAllChores()

    fun observePendingUploadCount(): Flow<Int> =
        choreDao.observeCountBySyncStatus(SyncStatus.PENDING_UPLOAD)

    /** Instantaneous local-first write to Room (<50ms regardless of network state). */
    suspend fun toggleChoreLocal(choreId: String, nowMs: Long = System.currentTimeMillis()): Result<ChoreEntity> =
        runCatching {
            val prefs = prefsStore.prefsFlow.first()
            val userId = prefs.userId.ifBlank { ensureAnonymousUser() }
            val current = choreDao.getChoreById(choreId)
                ?: error("Chore not found: $choreId")
            val nextCompleted = !current.isCompleted
            val todayKey = scheduleEngine.localDateFromUtc(nowMs).toString()

            val updated = current.copy(
                isCompleted = nextCompleted,
                completedByUserId = if (nextCompleted) userId else null,
                completedAtTimestamp = if (nextCompleted) nowMs else null,
                lastUpdatedTimestamp = nowMs,
                lastCompletedDateKey = if (nextCompleted) todayKey else null,
                pendingUncheck = !nextCompleted,
                syncStatus = SyncStatus.PENDING_UPLOAD,
                subTasks = current.subTasks.map {
                    it.copy(
                        isCompleted = nextCompleted,
                        completedByUserId = if (nextCompleted) userId else null,
                        completedAtTimestamp = if (nextCompleted) nowMs else null
                    )
                }
            )
            choreDao.upsertChore(updated)
            updated
        }

    /** Push PENDING_UPLOAD records using Firestore Transactions + deterministic doc IDs. */
    suspend fun syncPendingAndPull(nowMs: Long = System.currentTimeMillis()): Result<Int> = runCatching {
        val prefs = prefsStore.prefsFlow.first()
        val householdId = prefs.householdId
        if (householdId.isBlank()) return@runCatching 0

        ensureAnonymousUser()
        val pending = choreDao.getChoresBySyncStatus(SyncStatus.PENDING_UPLOAD)
        var syncedCount = 0

        for (local in pending) {
            val cycleId = scheduleEngine.buildCycleIdentifier(local, nowMs)
            val docId = scheduleEngine.buildDocumentId(householdId, local.id, cycleId)
            val docRef = firestore.collection("households")
                .document(householdId)
                .collection("choreStates")
                .document(docId)

            val resolvedWinner = firestore.runTransaction { tx ->
                val snapshot = tx.get(docRef)
                val winner = if (!snapshot.exists()) {
                    local.copy(syncStatus = SyncStatus.SYNCED)
                } else {
                    val remote = snapshot.toObject(ChoreEntity::class.java)
                    if (remote != null) {
                        ConflictResolver.resolve(local, remote).winner
                    } else {
                        local.copy(syncStatus = SyncStatus.SYNCED)
                    }
                }
                tx.set(docRef, winner)
                winner
            }.await()

            choreDao.upsertChore(resolvedWinner)
            syncedCount++
        }

        // Pull remote updates for this household
        val remoteSnapshots = firestore.collection("households")
            .document(householdId)
            .collection("choreStates")
            .get()
            .await()

        for (snap in remoteSnapshots.documents) {
            val remote = snap.toObject(ChoreEntity::class.java) ?: continue
            val local = choreDao.getChoreById(remote.id)
            val merged = if (local == null || local.syncStatus == SyncStatus.SYNCED) {
                remote.copy(syncStatus = SyncStatus.SYNCED)
            } else {
                ConflictResolver.resolve(local, remote).winner
            }
            choreDao.upsertChore(merged)
        }
        syncedCount
    }

    /** Creates a 6-character Household Invite Code in Firestore Spark (zero cost). */
    suspend fun createHousehold(): Result<String> = runCatching {
        ensureAnonymousUser()
        val chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        val code = (1..6).map { chars.random() }.joinToString("")
        val householdId = "hh_\${UUID.randomUUID().toString().take(12)}"

        firestore.collection("inviteCodes").document(code).set(
            mapOf(
                "householdId" to householdId,
                "createdAt" to System.currentTimeMillis()
            )
        ).await()

        prefsStore.saveHousehold(householdId, code)
        code
    }

    /** Joins an existing household using Partner's 6-character Invite Code. */
    suspend fun joinHouseholdByCode(rawCode: String): Result<String> = runCatching {
        val code = rawCode.trim().uppercase()
        require(code.length == 6) { "Enter a valid 6-character invite code." }
        ensureAnonymousUser()

        val doc = firestore.collection("inviteCodes").document(code).get().await()
        val householdId = doc.getString("householdId")
            ?: error("Invite code not found.")
        prefsStore.saveHousehold(householdId, code)
        householdId
    }

    suspend fun runRollover(nowMs: Long = System.currentTimeMillis()): Result<Int> = runCatching {
        val all = choreDao.getAllChoresSnapshot()
        val result = scheduleEngine.computeRollover(all, nowMs)
        if (result.resetCount > 0) {
            choreDao.applyRollover(result.updatedChores, result.archivedLogs)
        }
        result.resetCount
    }

    private suspend fun ensureAnonymousUser(): String {
        val existing = auth.currentUser?.uid
        if (existing != null) return existing
        val result = auth.signInAnonymously().await()
        val uid = result.user?.uid ?: "local_\${UUID.randomUUID().toString().take(8)}"
        prefsStore.saveUserIdentity(uid, "You")
        return uid
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/worker/SyncChoresWorker.kt',
    group: 'Workers & DI',
    language: 'kotlin',
    summary: 'WorkManager worker that automatically pushes PENDING_UPLOAD queue when connectivity returns.',
    content: `package com.hearthsync.app.worker

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.hearthsync.app.data.repository.ChoreRepositoryImpl
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import java.util.concurrent.TimeUnit

@HiltWorker
class SyncChoresWorker @AssistedInject constructor(
    @Assisted context: Context,
    @Assisted params: WorkerParameters,
    private val repository: ChoreRepositoryImpl
) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        return repository.syncPendingAndPull()
            .fold(
                onSuccess = { Result.success() },
                onFailure = {
                    if (runAttemptCount < 4) Result.retry() else Result.failure()
                }
            )
    }

    companion object {
        const val UNIQUE_NAME = "hearthsync_background_sync"

        fun enqueue(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = OneTimeWorkRequestBuilder<SyncChoresWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context)
                .enqueueUniqueWork(UNIQUE_NAME, ExistingWorkPolicy.REPLACE, request)
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/worker/RolloverChoresWorker.kt',
    group: 'Workers & DI',
    language: 'kotlin',
    summary: 'Periodic WorkManager job handling midnight daily & Saturday weekend resets safely.',
    content: `package com.hearthsync.app.worker

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.hearthsync.app.data.repository.ChoreRepositoryImpl
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import java.util.concurrent.TimeUnit

@HiltWorker
class RolloverChoresWorker @AssistedInject constructor(
    @Assisted context: Context,
    @Assisted params: WorkerParameters,
    private val repository: ChoreRepositoryImpl
) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result =
        repository.runRollover().fold(
            onSuccess = { Result.success() },
            onFailure = { Result.retry() }
        )

    companion object {
        const val UNIQUE_NAME = "hearthsync_periodic_rollover"

        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<RolloverChoresWorker>(4, TimeUnit.HOURS)
                .build()

            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                UNIQUE_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                request
            )
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/di/AppModule.kt',
    group: 'Workers & DI',
    language: 'kotlin',
    summary: 'Hilt module providing Room Database, DAO, ScheduleEngine, Firestore, and FirebaseAuth.',
    content: `package com.hearthsync.app.di

import android.content.Context
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.sqlite.db.SupportSQLiteDatabase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.firestoreSettings
import com.google.firebase.firestore.persistentCacheSettings
import com.hearthsync.app.data.local.AppDatabase
import com.hearthsync.app.data.local.dao.ChoreDao
import com.hearthsync.app.domain.engine.ChoreScheduleEngine
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object AppModule {

    @Provides
    @Singleton
    fun provideDatabase(@ApplicationContext context: Context): AppDatabase {
        lateinit var instance: AppDatabase
        instance = Room.databaseBuilder(
            context,
            AppDatabase::class.java,
            AppDatabase.DATABASE_NAME
        )
            .addCallback(object : RoomDatabase.Callback() {
                override fun onCreate(db: SupportSQLiteDatabase) {
                    super.onCreate(db)
                    CoroutineScope(Dispatchers.IO).launch {
                        runCatching {
                            instance.choreDao().insertMissingChores(AppDatabase.defaultChores())
                        }
                    }
                }
            })
            .fallbackToDestructiveMigration()
            .build()
        return instance
    }

    @Provides
    fun provideChoreDao(db: AppDatabase): ChoreDao = db.choreDao()

    @Provides
    @Singleton
    fun provideScheduleEngine(): ChoreScheduleEngine = ChoreScheduleEngine()

    @Provides
    @Singleton
    fun provideFirestore(): FirebaseFirestore = FirebaseFirestore.getInstance().apply {
        firestoreSettings = firestoreSettings {
            setLocalCacheSettings(persistentCacheSettings {})
        }
    }

    @Provides
    @Singleton
    fun provideFirebaseAuth(): FirebaseAuth = FirebaseAuth.getInstance()
}
`,
  },
];
