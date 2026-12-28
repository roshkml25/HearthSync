import type { AndroidSourceFile } from './gradleAndManifest';

export const DATA_DOMAIN_AND_WORKER_FILES: AndroidSourceFile[] = [
  {
    path: 'app/src/main/java/com/hearthsync/app/data/local/entity/ChoreEntity.kt',
    group: 'Room & Data',
    language: 'kotlin',
    summary: 'Room entities: ChoreEntity (with scheduledDaysCsv), ChoreCompletionEntity (per-date/cycle state), ChoreLogEntity, and HouseholdMember.',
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

enum class ActivityAction {
    COMPLETED,
    UNCHECKED,
    SUBTASK_COMPLETED,
    SUBTASK_UNCHECKED,
    CREATED,
    EDITED,
    DELETED,
    ROLLOVER_ARCHIVE
}

@Serializable
data class SubTaskItem(
    val id: String = "",
    val title: String = "",
    val isCompleted: Boolean = false,
    val completedByUserId: String? = null,
    val completedByName: String? = null,
    val completedAtTimestamp: Long? = null
)

@Entity(
    tableName = "chores",
    indices = [
        Index(value = ["recurrenceType"]),
        Index(value = ["syncStatus"]),
        Index(value = ["isDeleted"])
    ]
)
data class ChoreEntity(
    @PrimaryKey val id: String = "",
    val title: String = "",
    val category: String = "Home",
    val description: String = "",
    val recurrenceType: RecurrenceType = RecurrenceType.DAILY,
    val subTasks: List<SubTaskItem> = emptyList(),
    val isCompleted: Boolean = false,
    val completedByUserId: String? = null,
    val completedByName: String? = null,
    val completedAtTimestamp: Long? = null,
    val lastResetTimestamp: Long = 0L,
    val lastUpdatedTimestamp: Long = 0L,
    val lastCompletedDateKey: String? = null,
    val batchLabel: String? = null,
    val isEodRequired: Boolean = false,
    val isCustom: Boolean = false,
    val isDeleted: Boolean = false,
    val pendingUncheck: Boolean = false,
    val syncStatus: SyncStatus = SyncStatus.SYNCED,
    /** Explicit weekday CSV for ALTERNATE_DAY chores (default: "SUN,TUE,THU,SAT"). */
    val scheduledDaysCsv: String = "SUN,TUE,THU,SAT"
)

/**
 * Per-date / per-cycle completion record stored in Room & Firestore.
 * - DAILY:         cycleKey = "D-2026-12-28"
 * - ALTERNATE_DAY: cycleKey = "A-2026-12-27"
 * - WEEKEND:       cycleKey = "W-2026-12-26" (shared by BOTH Saturday & Sunday!)
 * - PIPELINE:      cycleKey = "P-<choreId>"
 */
@Entity(
    tableName = "chore_completions",
    indices = [
        Index(value = ["choreId"]),
        Index(value = ["cycleKey"]),
        Index(value = ["completedDateKey"]),
        Index(value = ["syncStatus"])
    ]
)
data class ChoreCompletionEntity(
    @PrimaryKey val id: String = "",
    val choreId: String = "",
    val cycleKey: String = "",
    val completedDateKey: String = "",
    val isCompleted: Boolean = false,
    val completedByUserId: String? = null,
    val completedByName: String? = null,
    val completedAtTimestamp: Long? = null,
    val subTaskStates: List<SubTaskItem> = emptyList(),
    val lastUpdatedTimestamp: Long = 0L,
    val pendingUncheck: Boolean = false,
    val syncStatus: SyncStatus = SyncStatus.SYNCED
)

@Entity(
    tableName = "chore_logs",
    indices = [
        Index(value = ["dateKey"]),
        Index(value = ["choreId"])
    ]
)
data class ChoreLogEntity(
    @PrimaryKey val id: String = "",
    val choreId: String = "",
    val title: String = "",
    val category: String = "Home",
    val recurrenceType: RecurrenceType = RecurrenceType.DAILY,
    val action: String = ActivityAction.COMPLETED.name,
    val detail: String = "",
    val dateKey: String = "",
    val cycleIdentifier: String = "",
    val completedByUserId: String = "",
    val completedByName: String = "You",
    val completedAtTimestamp: Long = 0L,
    val archivedAtTimestamp: Long = 0L,
    val wasPendingUpload: Boolean = false,
    val syncStatus: SyncStatus = SyncStatus.PENDING_UPLOAD
)

data class HouseholdMember(
    val userId: String = "",
    val displayName: String = "Member",
    val deviceName: String = "Android phone",
    val androidVersion: String = "",
    val appVersion: String = "",
    val lastActiveAt: Long = 0L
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
    summary: 'Reactive Flow queries for chore templates, per-date/cycle completions, pending upload counts, and activity logs.',
    content: `package com.hearthsync.app.data.local.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.hearthsync.app.data.local.entity.ChoreCompletionEntity
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.ChoreLogEntity
import com.hearthsync.app.data.local.entity.SyncStatus
import kotlinx.coroutines.flow.Flow

@Dao
interface ChoreDao {
    @Query("SELECT * FROM chores WHERE isDeleted = 0 ORDER BY recurrenceType ASC, id ASC")
    fun observeActiveChores(): Flow<List<ChoreEntity>>

    @Query("SELECT * FROM chore_completions")
    fun observeAllCompletions(): Flow<List<ChoreCompletionEntity>>

    @Query("SELECT * FROM chore_logs ORDER BY completedAtTimestamp DESC LIMIT 500")
    fun observeAllLogs(): Flow<List<ChoreLogEntity>>

    @Query("SELECT COUNT(*) FROM chores WHERE syncStatus = :status")
    fun observePendingChoresCount(status: SyncStatus = SyncStatus.PENDING_UPLOAD): Flow<Int>

    @Query("SELECT COUNT(*) FROM chore_completions WHERE syncStatus = :status")
    fun observePendingCompletionsCount(status: SyncStatus = SyncStatus.PENDING_UPLOAD): Flow<Int>

    @Query("SELECT * FROM chores WHERE id = :id LIMIT 1")
    suspend fun getChoreById(id: String): ChoreEntity?

    @Query("SELECT * FROM chores WHERE syncStatus = :status")
    suspend fun getChoresBySyncStatus(status: SyncStatus): List<ChoreEntity>

    @Query("SELECT * FROM chores WHERE isDeleted = 0")
    suspend fun getAllChoresSnapshot(): List<ChoreEntity>

    @Query("SELECT COUNT(*) FROM chores")
    suspend fun getTotalChoreRowCount(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertChore(chore: ChoreEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertChores(chores: List<ChoreEntity>)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insertMissingChores(chores: List<ChoreEntity>)

    @Query("SELECT * FROM chore_completions WHERE id = :id LIMIT 1")
    suspend fun getCompletionById(id: String): ChoreCompletionEntity?

    @Query("SELECT * FROM chore_completions WHERE choreId = :choreId")
    suspend fun getCompletionsForChore(choreId: String): List<ChoreCompletionEntity>

    @Query("SELECT * FROM chore_completions WHERE syncStatus = :status")
    suspend fun getCompletionsBySyncStatus(status: SyncStatus): List<ChoreCompletionEntity>

    @Query("SELECT COUNT(*) FROM chore_completions")
    suspend fun getTotalCompletionCount(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertCompletion(completion: ChoreCompletionEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertCompletions(completions: List<ChoreCompletionEntity>)

    @Query("SELECT * FROM chore_logs WHERE id = :id LIMIT 1")
    suspend fun getLogById(id: String): ChoreLogEntity?

    @Query("SELECT * FROM chore_logs WHERE syncStatus = :status")
    suspend fun getLogsBySyncStatus(status: SyncStatus): List<ChoreLogEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertLog(log: ChoreLogEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertLogs(logs: List<ChoreLogEntity>)

    @Query("DELETE FROM chore_logs")
    suspend fun deleteAllLogs()
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/data/local/AppDatabase.kt',
    group: 'Room & Data',
    language: 'kotlin',
    summary: 'Room Database v4 with non-destructive MIGRATION_3_4 adding scheduledDaysCsv and chore_completions table.',
    content: `package com.hearthsync.app.data.local

import androidx.room.Database
import androidx.room.RoomDatabase
import androidx.room.TypeConverters
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import com.hearthsync.app.data.local.converter.ChoreTypeConverters
import com.hearthsync.app.data.local.dao.ChoreDao
import com.hearthsync.app.data.local.entity.ChoreCompletionEntity
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.ChoreLogEntity
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SubTaskItem
import java.time.LocalDate
import java.time.ZoneId

@Database(
    entities = [ChoreEntity::class, ChoreCompletionEntity::class, ChoreLogEntity::class],
    version = 4,
    exportSchema = true
)
@TypeConverters(ChoreTypeConverters::class)
abstract class AppDatabase : RoomDatabase() {
    abstract fun choreDao(): ChoreDao

    companion object {
        const val DATABASE_NAME = "hearthsync.db"

        /** Preserves all existing chores & logs while upgrading from v3 to v4 per-date completion storage. */
        val MIGRATION_3_4 = object : Migration(3, 4) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "ALTER TABLE chores ADD COLUMN scheduledDaysCsv TEXT NOT NULL DEFAULT 'SUN,TUE,THU,SAT'"
                )
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS chore_completions (
                        id TEXT NOT NULL,
                        choreId TEXT NOT NULL,
                        cycleKey TEXT NOT NULL,
                        completedDateKey TEXT NOT NULL,
                        isCompleted INTEGER NOT NULL,
                        completedByUserId TEXT,
                        completedByName TEXT,
                        completedAtTimestamp INTEGER,
                        subTaskStates TEXT NOT NULL,
                        lastUpdatedTimestamp INTEGER NOT NULL,
                        pendingUncheck INTEGER NOT NULL,
                        syncStatus TEXT NOT NULL,
                        PRIMARY KEY(\`id\`)
                    )
                    """.trimIndent()
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS index_chore_completions_choreId ON chore_completions (choreId)")
                db.execSQL("CREATE INDEX IF NOT EXISTS index_chore_completions_cycleKey ON chore_completions (cycleKey)")
                db.execSQL("CREATE INDEX IF NOT EXISTS index_chore_completions_completedDateKey ON chore_completions (completedDateKey)")
                db.execSQL("CREATE INDEX IF NOT EXISTS index_chore_completions_syncStatus ON chore_completions (syncStatus)")
            }
        }

        fun defaultChores(nowMs: Long = System.currentTimeMillis()): List<ChoreEntity> {
            val today = LocalDate.now()
            val startOfDay = today.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()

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
                    description = "Sweep all rooms on alternate days (Sun, Tue, Thu, Sat).",
                    recurrenceType = RecurrenceType.ALTERNATE_DAY,
                    scheduledDaysCsv = "SUN,TUE,THU,SAT",
                    lastResetTimestamp = startOfDay,
                    lastUpdatedTimestamp = nowMs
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
    summary: 'Jetpack DataStore tracking household code, user identity, name-prompt flag, theme, and one-time seeding/backfill flags.',
    content: `package com.hearthsync.app.data.local.preferences

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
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
    val displayName: String = "",
    val hasSetProfileName: Boolean = false,
    val householdId: String = "",
    val inviteCode: String = "",
    val themeMode: String = "LIGHT", // LIGHT, DARK, SYSTEM
    val hasSeededDefaults: Boolean = false,
    val hasBackfilledCompletionsV4: Boolean = false
)

@Singleton
class UserPreferencesStore @Inject constructor(
    @ApplicationContext private val context: Context
) {
    private object Keys {
        val USER_ID = stringPreferencesKey("user_id")
        val DISPLAY_NAME = stringPreferencesKey("display_name")
        val HAS_SET_NAME = booleanPreferencesKey("has_set_profile_name")
        val HOUSEHOLD_ID = stringPreferencesKey("household_id")
        val INVITE_CODE = stringPreferencesKey("invite_code")
        val THEME_MODE = stringPreferencesKey("theme_mode")
        val HAS_SEEDED = booleanPreferencesKey("has_seeded_defaults_v3")
        val HAS_BACKFILLED_V4 = booleanPreferencesKey("has_backfilled_completions_v4")
    }

    val prefsFlow: Flow<UserPrefs> = context.dataStore.data
        .catch { ex -> if (ex is IOException) emit(emptyPreferences()) else throw ex }
        .map { p ->
            val savedName = p[Keys.DISPLAY_NAME].orEmpty().trim()
            val explicitSet = p[Keys.HAS_SET_NAME] ?: (savedName.isNotBlank() && savedName != "You")
            UserPrefs(
                userId = p[Keys.USER_ID].orEmpty(),
                displayName = savedName,
                hasSetProfileName = explicitSet,
                householdId = p[Keys.HOUSEHOLD_ID].orEmpty(),
                inviteCode = p[Keys.INVITE_CODE].orEmpty(),
                themeMode = p[Keys.THEME_MODE] ?: "LIGHT",
                hasSeededDefaults = p[Keys.HAS_SEEDED] ?: false,
                hasBackfilledCompletionsV4 = p[Keys.HAS_BACKFILLED_V4] ?: false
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

    suspend fun saveUserIdentity(userId: String, displayName: String, markNameSet: Boolean = false) {
        val clean = displayName.trim()
        runCatching {
            context.dataStore.edit { p ->
                p[Keys.USER_ID] = userId
                if (clean.isNotBlank()) p[Keys.DISPLAY_NAME] = clean
                if (markNameSet && clean.isNotBlank()) p[Keys.HAS_SET_NAME] = true
            }
        }
    }

    suspend fun saveThemeMode(mode: String) {
        runCatching {
            context.dataStore.edit { p -> p[Keys.THEME_MODE] = mode }
        }
    }

    suspend fun markSeededDefaults(seeded: Boolean = true) {
        runCatching {
            context.dataStore.edit { p -> p[Keys.HAS_SEEDED] = seeded }
        }
    }

    suspend fun markBackfilledV4(done: Boolean = true) {
        runCatching {
            context.dataStore.edit { p -> p[Keys.HAS_BACKFILLED_V4] = done }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/data/remote/FirestoreMappers.kt',
    group: 'Domain & Sync',
    language: 'kotlin',
    summary: 'Explicit Map serialization for chores (incl. scheduledDaysCsv), per-date completions, logs, and members.',
    content: `package com.hearthsync.app.data.remote

import com.google.firebase.firestore.DocumentSnapshot
import com.hearthsync.app.data.local.entity.ActivityAction
import com.hearthsync.app.data.local.entity.ChoreCompletionEntity
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.ChoreLogEntity
import com.hearthsync.app.data.local.entity.HouseholdMember
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SubTaskItem
import com.hearthsync.app.data.local.entity.SyncStatus

object FirestoreMappers {

    private fun subTaskListToMaps(items: List<SubTaskItem>): List<Map<String, Any?>> =
        items.map { sub ->
            mapOf(
                "id" to sub.id,
                "title" to sub.title,
                "isCompleted" to sub.isCompleted,
                "completedByUserId" to sub.completedByUserId,
                "completedByName" to sub.completedByName,
                "completedAtTimestamp" to sub.completedAtTimestamp
            )
        }

    private fun subTaskListFromRaw(raw: Any?): List<SubTaskItem> {
        val rawList = raw as? List<*> ?: return emptyList()
        return rawList.mapNotNull { item ->
            val m = item as? Map<*, *> ?: return@mapNotNull null
            val subId = m["id"] as? String ?: return@mapNotNull null
            SubTaskItem(
                id = subId,
                title = m["title"] as? String ?: "",
                isCompleted = (m["isCompleted"] as? Boolean) ?: (m["completed"] as? Boolean) ?: false,
                completedByUserId = m["completedByUserId"] as? String,
                completedByName = m["completedByName"] as? String,
                completedAtTimestamp = (m["completedAtTimestamp"] as? Number)?.toLong()
            )
        }
    }

    fun choreToMap(c: ChoreEntity): Map<String, Any?> = mapOf(
        "id" to c.id,
        "title" to c.title,
        "category" to c.category,
        "description" to c.description,
        "recurrenceType" to c.recurrenceType.name,
        "scheduledDaysCsv" to c.scheduledDaysCsv,
        "isCompleted" to c.isCompleted,
        "completedByUserId" to c.completedByUserId,
        "completedByName" to c.completedByName,
        "completedAtTimestamp" to c.completedAtTimestamp,
        "lastResetTimestamp" to c.lastResetTimestamp,
        "lastUpdatedTimestamp" to c.lastUpdatedTimestamp,
        "lastCompletedDateKey" to c.lastCompletedDateKey,
        "batchLabel" to c.batchLabel,
        "isEodRequired" to c.isEodRequired,
        "isCustom" to c.isCustom,
        "isDeleted" to c.isDeleted,
        "pendingUncheck" to c.pendingUncheck,
        "subTasks" to subTaskListToMaps(c.subTasks)
    )

    fun choreFromDoc(doc: DocumentSnapshot): ChoreEntity? {
        val data = doc.data ?: return null
        val id = (data["id"] as? String)?.ifBlank { doc.id } ?: doc.id
        if (id.isBlank()) return null

        val recurrenceRaw = data["recurrenceType"] as? String
        val recurrence = runCatching { RecurrenceType.valueOf(recurrenceRaw.orEmpty()) }
            .getOrDefault(RecurrenceType.DAILY)

        val scheduledCsv = (data["scheduledDaysCsv"] as? String)
            ?.trim()
            ?.takeIf { it.isNotBlank() }
            ?: "SUN,TUE,THU,SAT"

        return ChoreEntity(
            id = id,
            title = data["title"] as? String ?: "",
            category = data["category"] as? String ?: "Home",
            description = data["description"] as? String ?: "",
            recurrenceType = recurrence,
            scheduledDaysCsv = scheduledCsv,
            subTasks = subTaskListFromRaw(data["subTasks"]),
            isCompleted = (data["isCompleted"] as? Boolean) ?: (data["completed"] as? Boolean) ?: false,
            completedByUserId = data["completedByUserId"] as? String,
            completedByName = data["completedByName"] as? String,
            completedAtTimestamp = (data["completedAtTimestamp"] as? Number)?.toLong(),
            lastResetTimestamp = (data["lastResetTimestamp"] as? Number)?.toLong() ?: 0L,
            lastUpdatedTimestamp = (data["lastUpdatedTimestamp"] as? Number)?.toLong() ?: 0L,
            lastCompletedDateKey = data["lastCompletedDateKey"] as? String,
            batchLabel = data["batchLabel"] as? String,
            isEodRequired = (data["isEodRequired"] as? Boolean) ?: (data["eodRequired"] as? Boolean) ?: false,
            isCustom = (data["isCustom"] as? Boolean) ?: (data["custom"] as? Boolean) ?: false,
            isDeleted = (data["isDeleted"] as? Boolean) ?: (data["deleted"] as? Boolean) ?: false,
            pendingUncheck = (data["pendingUncheck"] as? Boolean) ?: false,
            syncStatus = SyncStatus.SYNCED
        )
    }

    fun completionToMap(c: ChoreCompletionEntity): Map<String, Any?> = mapOf(
        "id" to c.id,
        "choreId" to c.choreId,
        "cycleKey" to c.cycleKey,
        "completedDateKey" to c.completedDateKey,
        "isCompleted" to c.isCompleted,
        "completedByUserId" to c.completedByUserId,
        "completedByName" to c.completedByName,
        "completedAtTimestamp" to c.completedAtTimestamp,
        "subTaskStates" to subTaskListToMaps(c.subTaskStates),
        "lastUpdatedTimestamp" to c.lastUpdatedTimestamp,
        "pendingUncheck" to c.pendingUncheck
    )

    fun completionFromDoc(doc: DocumentSnapshot): ChoreCompletionEntity? {
        val data = doc.data ?: return null
        val id = (data["id"] as? String)?.ifBlank { doc.id } ?: doc.id
        val choreId = data["choreId"] as? String ?: return null
        val cycleKey = data["cycleKey"] as? String ?: return null
        return ChoreCompletionEntity(
            id = id,
            choreId = choreId,
            cycleKey = cycleKey,
            completedDateKey = data["completedDateKey"] as? String ?: "",
            isCompleted = (data["isCompleted"] as? Boolean) ?: false,
            completedByUserId = data["completedByUserId"] as? String,
            completedByName = data["completedByName"] as? String,
            completedAtTimestamp = (data["completedAtTimestamp"] as? Number)?.toLong(),
            subTaskStates = subTaskListFromRaw(data["subTaskStates"]),
            lastUpdatedTimestamp = (data["lastUpdatedTimestamp"] as? Number)?.toLong() ?: 0L,
            pendingUncheck = (data["pendingUncheck"] as? Boolean) ?: false,
            syncStatus = SyncStatus.SYNCED
        )
    }

    fun logToMap(l: ChoreLogEntity): Map<String, Any?> = mapOf(
        "id" to l.id,
        "choreId" to l.choreId,
        "title" to l.title,
        "category" to l.category,
        "recurrenceType" to l.recurrenceType.name,
        "action" to l.action,
        "detail" to l.detail,
        "dateKey" to l.dateKey,
        "cycleIdentifier" to l.cycleIdentifier,
        "completedByUserId" to l.completedByUserId,
        "completedByName" to l.completedByName,
        "completedAtTimestamp" to l.completedAtTimestamp,
        "archivedAtTimestamp" to l.archivedAtTimestamp,
        "wasPendingUpload" to l.wasPendingUpload
    )

    fun logFromDoc(doc: DocumentSnapshot): ChoreLogEntity? {
        val data = doc.data ?: return null
        val id = (data["id"] as? String)?.ifBlank { doc.id } ?: doc.id
        val recurrenceRaw = data["recurrenceType"] as? String
        val recurrence = runCatching { RecurrenceType.valueOf(recurrenceRaw.orEmpty()) }
            .getOrDefault(RecurrenceType.DAILY)
        return ChoreLogEntity(
            id = id,
            choreId = data["choreId"] as? String ?: "",
            title = data["title"] as? String ?: "",
            category = data["category"] as? String ?: "Home",
            recurrenceType = recurrence,
            action = data["action"] as? String ?: ActivityAction.COMPLETED.name,
            detail = data["detail"] as? String ?: "",
            dateKey = data["dateKey"] as? String ?: "",
            cycleIdentifier = data["cycleIdentifier"] as? String ?: "",
            completedByUserId = data["completedByUserId"] as? String ?: "",
            completedByName = data["completedByName"] as? String ?: "You",
            completedAtTimestamp = (data["completedAtTimestamp"] as? Number)?.toLong() ?: 0L,
            archivedAtTimestamp = (data["archivedAtTimestamp"] as? Number)?.toLong() ?: 0L,
            wasPendingUpload = (data["wasPendingUpload"] as? Boolean) ?: false,
            syncStatus = SyncStatus.SYNCED
        )
    }

    fun memberToMap(m: HouseholdMember): Map<String, Any?> = mapOf(
        "userId" to m.userId,
        "displayName" to m.displayName,
        "deviceName" to m.deviceName,
        "androidVersion" to m.androidVersion,
        "appVersion" to m.appVersion,
        "lastActiveAt" to m.lastActiveAt
    )

    fun memberFromDoc(doc: DocumentSnapshot): HouseholdMember? {
        val data = doc.data ?: return null
        val uid = (data["userId"] as? String)?.ifBlank { doc.id } ?: doc.id
        return HouseholdMember(
            userId = uid,
            displayName = (data["displayName"] as? String)?.ifBlank { "Member" } ?: "Member",
            deviceName = (data["deviceName"] as? String)?.ifBlank { "Android phone" } ?: "Android phone",
            androidVersion = data["androidVersion"] as? String ?: "",
            appVersion = data["appVersion"] as? String ?: "",
            lastActiveAt = (data["lastActiveAt"] as? Number)?.toLong() ?: 0L
        )
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/domain/engine/ChoreScheduleEngine.kt',
    group: 'Domain & Sync',
    language: 'kotlin',
    summary: 'Date-based checklist projection engine: Daily, Alternate-Day (Sun/Tue/Thu/Sat or Mon/Wed/Fri), shared Sat+Sun Weekend cycle, and Laundry Pipeline.',
    content: `package com.hearthsync.app.domain.engine

import com.hearthsync.app.data.local.entity.ChoreCompletionEntity
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SubTaskItem
import com.hearthsync.app.data.local.entity.SyncStatus
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** UI-ready projection of a chore template merged with its completion record for a selected date. */
data class ResolvedChoreItem(
    val chore: ChoreEntity,
    val cycleKey: String,
    val completionId: String,
    val selectedDate: LocalDate,
    val isScheduledOnDate: Boolean,
    val nextScheduledDate: LocalDate?,
    val isCompleted: Boolean,
    val completedDateKey: String?,
    val completedByUserId: String?,
    val completedByName: String?,
    val completedAtTimestamp: Long?,
    val subTasks: List<SubTaskItem>,
    val syncStatus: SyncStatus
) {
    val id: String get() = chore.id
    val title: String get() = chore.title
    val batchLabel: String? get() = chore.batchLabel
    val category: String get() = chore.category
    val description: String get() = chore.description
    val recurrenceType: RecurrenceType get() = chore.recurrenceType
    val isEodRequired: Boolean get() = chore.isEodRequired
}

class ChoreScheduleEngine(
    private val zoneProvider: () -> ZoneId = { ZoneId.systemDefault() }
) {
    companion object {
        const val SCHEDULE_SUN_TUE_THU_SAT = "SUN,TUE,THU,SAT"
        const val SCHEDULE_MON_WED_FRI = "MON,WED,FRI"
        private val SHORT_DATE_FMT = DateTimeFormatter.ofPattern("EEE, MMM d", Locale.getDefault())
    }

    fun localDateFromUtc(utcMillis: Long): LocalDate =
        Instant.ofEpochMilli(utcMillis).atZone(zoneProvider()).toLocalDate()

    fun startOfLocalDayUtc(date: LocalDate): Long =
        date.atStartOfDay(zoneProvider()).toInstant().toEpochMilli()

    fun formatShortDate(date: LocalDate): String = date.format(SHORT_DATE_FMT)

    /** Parses CSV weekday names (e.g. "SUN,TUE,THU,SAT"), falling back safely to Sun/Tue/Thu/Sat. */
    fun parseScheduledDays(csv: String): Set<DayOfWeek> {
        val parsed = csv.split(",")
            .map { it.trim().uppercase(Locale.US) }
            .mapNotNull { token ->
                when (token) {
                    "MON", "MONDAY" -> DayOfWeek.MONDAY
                    "TUE", "TUESDAY" -> DayOfWeek.TUESDAY
                    "WED", "WEDNESDAY" -> DayOfWeek.WEDNESDAY
                    "THU", "THURSDAY" -> DayOfWeek.THURSDAY
                    "FRI", "FRIDAY" -> DayOfWeek.FRIDAY
                    "SAT", "SATURDAY" -> DayOfWeek.SATURDAY
                    "SUN", "SUNDAY" -> DayOfWeek.SUNDAY
                    else -> null
                }
            }
            .toSet()
        return parsed.ifEmpty {
            setOf(DayOfWeek.SUNDAY, DayOfWeek.TUESDAY, DayOfWeek.THURSDAY, DayOfWeek.SATURDAY)
        }
    }

    /** Formats a human-readable label for a chore's alternate-day schedule. */
    fun formatScheduleLabel(csv: String): String {
        val ordered = listOf(
            DayOfWeek.SUNDAY to "Sun",
            DayOfWeek.MONDAY to "Mon",
            DayOfWeek.TUESDAY to "Tue",
            DayOfWeek.WEDNESDAY to "Wed",
            DayOfWeek.THURSDAY to "Thu",
            DayOfWeek.FRIDAY to "Fri",
            DayOfWeek.SATURDAY to "Sat"
        )
        val days = parseScheduledDays(csv)
        return ordered.filter { it.first in days }.joinToString(", ") { it.second }
    }

    /** Saturday anchor date for any weekend cycle (Sat -> same Sat, Sun -> Sat before). */
    fun weekendCycleStartDate(date: LocalDate): LocalDate = when (date.dayOfWeek) {
        DayOfWeek.SATURDAY -> date
        DayOfWeek.SUNDAY -> date.minusDays(1)
        else -> date.plusDays((DayOfWeek.SATURDAY.value - date.dayOfWeek.value).toLong())
    }

    fun isWeekendDate(date: LocalDate): Boolean =
        date.dayOfWeek == DayOfWeek.SATURDAY || date.dayOfWeek == DayOfWeek.SUNDAY

    /** Returns true if the chore is supposed to appear on the selected calendar date. */
    fun isChoreScheduledOnDate(chore: ChoreEntity, date: LocalDate): Boolean = when (chore.recurrenceType) {
        RecurrenceType.DAILY -> true
        RecurrenceType.PIPELINE -> true
        RecurrenceType.WEEKEND -> isWeekendDate(date)
        RecurrenceType.ALTERNATE_DAY -> date.dayOfWeek in parseScheduledDays(chore.scheduledDaysCsv)
    }

    /** Computes the next upcoming date on which this chore is scheduled (after the given date). */
    fun nextScheduledDateAfter(chore: ChoreEntity, afterDate: LocalDate): LocalDate? {
        if (chore.recurrenceType == RecurrenceType.DAILY || chore.recurrenceType == RecurrenceType.PIPELINE) {
            return afterDate.plusDays(1)
        }
        for (offset in 1..7L) {
            val candidate = afterDate.plusDays(offset)
            if (isChoreScheduledOnDate(chore, candidate)) return candidate
        }
        return null
    }

    /**
     * Deterministic cycle key for a chore on a calendar date:
     * - DAILY:         "D-2026-12-28" (independent per day!)
     * - ALTERNATE_DAY: "A-2026-12-27" (independent per scheduled day!)
     * - WEEKEND:       "W-2026-12-26" (SHARED across Saturday & Sunday of the same weekend!)
     * - PIPELINE:      "P-<choreId>"  (continuous multi-stage laundry batch!)
     */
    fun cycleKeyFor(chore: ChoreEntity, date: LocalDate): String = when (chore.recurrenceType) {
        RecurrenceType.DAILY -> "D-$date"
        RecurrenceType.ALTERNATE_DAY -> "A-$date"
        RecurrenceType.WEEKEND -> "W-\${weekendCycleStartDate(date)}"
        RecurrenceType.PIPELINE -> "P-\${chore.id}"
    }

    /** Deterministic primary key / Firestore document ID for a chore's completion in a cycle. */
    fun completionIdFor(choreId: String, cycleKey: String): String =
        "\${choreId}__\${cycleKey}".replace(Regex("[^a-zA-Z0-9_-]"), "")

    /** Projects a chore template + optional completion record into a UI-ready ResolvedChoreItem for the selected date. */
    fun resolveChoreForDate(
        chore: ChoreEntity,
        completion: ChoreCompletionEntity?,
        date: LocalDate
    ): ResolvedChoreItem {
        val scheduled = isChoreScheduledOnDate(chore, date)
        val cycleKey = cycleKeyFor(chore, date)
        val compId = completionIdFor(chore.id, cycleKey)
        val nextDate = if (scheduled) null else nextScheduledDateAfter(chore, date)

        // Merge template subtasks with per-cycle completion states by subtask id
        val savedById = completion?.subTaskStates?.associateBy { it.id } ?: emptyMap()
        val mergedSubs = chore.subTasks.map { templateSub ->
            val saved = savedById[templateSub.id]
            if (saved != null) {
                templateSub.copy(
                    isCompleted = saved.isCompleted,
                    completedByUserId = saved.completedByUserId,
                    completedByName = saved.completedByName,
                    completedAtTimestamp = saved.completedAtTimestamp
                )
            } else {
                templateSub.copy(
                    isCompleted = false,
                    completedByUserId = null,
                    completedByName = null,
                    completedAtTimestamp = null
                )
            }
        }

        val isDone = completion?.isCompleted == true
        return ResolvedChoreItem(
            chore = chore,
            cycleKey = cycleKey,
            completionId = compId,
            selectedDate = date,
            isScheduledOnDate = scheduled,
            nextScheduledDate = nextDate,
            isCompleted = isDone,
            completedDateKey = completion?.completedDateKey?.takeIf { it.isNotBlank() },
            completedByUserId = if (isDone) completion?.completedByUserId else null,
            completedByName = if (isDone) completion?.completedByName else null,
            completedAtTimestamp = if (isDone) completion?.completedAtTimestamp else null,
            subTasks = mergedSubs,
            syncStatus = completion?.syncStatus ?: chore.syncStatus
        )
    }

    /** Formats a completion badge accurately, showing the date if a weekend chore was finished on Saturday while viewing Sunday. */
    fun buildCompletionBadgeDatePrefix(item: ResolvedChoreItem, viewingDate: LocalDate): String {
        val doneKey = item.completedDateKey ?: return ""
        val doneDate = runCatching { LocalDate.parse(doneKey) }.getOrNull() ?: return ""
        return if (doneDate != viewingDate) "\${formatShortDate(doneDate)}, " else ""
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/domain/engine/ConflictResolver.kt',
    group: 'Domain & Sync',
    language: 'kotlin',
    summary: 'Deterministic Earlier Timestamp Wins conflict resolution for chore templates and per-date completions/subtasks.',
    content: `package com.hearthsync.app.domain.engine

import com.hearthsync.app.data.local.entity.ChoreCompletionEntity
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.SubTaskItem
import com.hearthsync.app.data.local.entity.SyncStatus

data class ConflictResolution<T>(
    val winner: T,
    val hadConflict: Boolean,
    val explanation: String
)

object ConflictResolver {
    fun resolve(local: ChoreEntity, remote: ChoreEntity): ConflictResolution<ChoreEntity> {
        if (local.isDeleted || remote.isDeleted) {
            val latest = if (local.lastUpdatedTimestamp >= remote.lastUpdatedTimestamp) local else remote
            return ConflictResolution(
                winner = latest.copy(syncStatus = SyncStatus.SYNCED),
                hadConflict = local.isDeleted != remote.isDeleted,
                explanation = "Delete tombstone applied."
            )
        }
        val base = if (local.lastUpdatedTimestamp >= remote.lastUpdatedTimestamp) local else remote
        return ConflictResolution(
            winner = base.copy(syncStatus = SyncStatus.SYNCED, pendingUncheck = false),
            hadConflict = local.lastUpdatedTimestamp != remote.lastUpdatedTimestamp,
            explanation = "Latest template update applied."
        )
    }

    fun resolveCompletion(
        local: ChoreCompletionEntity,
        remote: ChoreCompletionEntity
    ): ConflictResolution<ChoreCompletionEntity> {
        // Both completed: strictly keep whoever finished FIRST (earliest UTC timestamp, tie-broken by userId)
        if (local.isCompleted && remote.isCompleted) {
            val localTs = local.completedAtTimestamp ?: Long.MAX_VALUE
            val remoteTs = remote.completedAtTimestamp ?: Long.MAX_VALUE
            val winner = when {
                remoteTs < localTs -> remote
                localTs < remoteTs -> local
                (remote.completedByUserId ?: "zzz") < (local.completedByUserId ?: "zzz") -> remote
                else -> local
            }
            val mergedSubs = mergeSubTaskLists(local.subTaskStates, remote.subTaskStates, local, remote)
            return ConflictResolution(
                winner = winner.copy(
                    subTaskStates = mergedSubs,
                    syncStatus = SyncStatus.SYNCED,
                    pendingUncheck = false
                ),
                hadConflict = localTs != remoteTs || local.completedByUserId != remote.completedByUserId,
                explanation = "Earlier UTC completion timestamp strictly won."
            )
        }

        // One completed, one incomplete: only allow uncheck if explicitly unchecked AFTER completion
        if (local.isCompleted != remote.isCompleted) {
            val completed = if (local.isCompleted) local else remote
            val incomplete = if (local.isCompleted) remote else local
            val completedAt = completed.completedAtTimestamp ?: 0L
            return if (incomplete.pendingUncheck && incomplete.lastUpdatedTimestamp > completedAt) {
                ConflictResolution(
                    winner = incomplete.copy(syncStatus = SyncStatus.SYNCED),
                    hadConflict = true,
                    explanation = "Unchecked after completion."
                )
            } else {
                ConflictResolution(
                    winner = completed.copy(syncStatus = SyncStatus.SYNCED, pendingUncheck = false),
                    hadConflict = false,
                    explanation = "Completed preserved."
                )
            }
        }

        // Neither fully completed: merge individual subtask / laundry stage states
        val mergedSubs = mergeSubTaskLists(local.subTaskStates, remote.subTaskStates, local, remote)
        val base = if (local.lastUpdatedTimestamp >= remote.lastUpdatedTimestamp) local else remote
        val allDone = mergedSubs.isNotEmpty() && mergedSubs.all { it.isCompleted }
        return ConflictResolution(
            winner = base.copy(
                subTaskStates = mergedSubs,
                isCompleted = allDone,
                syncStatus = SyncStatus.SYNCED,
                pendingUncheck = false
            ),
            hadConflict = false,
            explanation = "Subtasks merged."
        )
    }

    private fun mergeSubTaskLists(
        localSubs: List<SubTaskItem>,
        remoteSubs: List<SubTaskItem>,
        localParent: ChoreCompletionEntity,
        remoteParent: ChoreCompletionEntity
    ): List<SubTaskItem> {
        val allIds = (localSubs.map { it.id } + remoteSubs.map { it.id }).distinct()
        val localMap = localSubs.associateBy { it.id }
        val remoteMap = remoteSubs.associateBy { it.id }
        return allIds.mapNotNull { id ->
            val a = localMap[id]
            val b = remoteMap[id]
            when {
                a != null && b == null -> a
                a == null && b != null -> b
                a != null && b != null -> mergeSubTask(a, b, localParent, remoteParent)
                else -> null
            }
        }
    }

    private fun mergeSubTask(
        a: SubTaskItem,
        b: SubTaskItem,
        localParent: ChoreCompletionEntity,
        remoteParent: ChoreCompletionEntity
    ): SubTaskItem {
        if (a.isCompleted && b.isCompleted) {
            val aTs = a.completedAtTimestamp ?: Long.MAX_VALUE
            val bTs = b.completedAtTimestamp ?: Long.MAX_VALUE
            return if (aTs < bTs || (aTs == bTs && (a.completedByUserId ?: "zzz") <= (b.completedByUserId ?: "zzz"))) a else b
        }
        if (a.isCompleted != b.isCompleted) {
            val done = if (a.isCompleted) a else b
            val undone = if (a.isCompleted) b else a
            val undoneParent = if (a.isCompleted) remoteParent else localParent
            return if (undoneParent.pendingUncheck && undoneParent.lastUpdatedTimestamp > (done.completedAtTimestamp ?: 0L)) undone else done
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
    summary: 'ConnectivityManager callback checking NET_CAPABILITY_VALIDATED.',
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
            override fun onAvailable(network: Network) { trySend(isCurrentlyValidatedOnline()) }
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                trySend(
                    caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                        caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                )
            }
            override fun onLost(network: Network) { trySend(isCurrentlyValidatedOnline()) }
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
    path: 'app/src/main/java/com/hearthsync/app/data/remote/AppUpdateManager.kt',
    group: 'Domain & Sync',
    language: 'kotlin',
    summary: 'Play Store-smooth direct streaming HTTPS updater (follows GitHub 302 redirects, real-time % + MB progress, ZIP/APK validation, clear errors, zero DownloadManager bugs).',
    content: `package com.hearthsync.app.data.remote

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.google.firebase.firestore.FirebaseFirestore
import com.hearthsync.app.BuildConfig
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.UnknownHostException
import java.util.Locale
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.coroutines.coroutineContext

data class AppReleaseInfo(
    val versionCode: Int,
    val versionName: String,
    val downloadUrl: String,
    val releaseNotes: String
)

sealed interface UpdateCheckResult {
    data object UpToDate : UpdateCheckResult
    data class UpdateAvailable(val release: AppReleaseInfo) : UpdateCheckResult
    data class Error(val message: String) : UpdateCheckResult
}

sealed interface UpdateProgressEvent {
    data class Downloading(val progress: Float, val message: String) : UpdateProgressEvent
    data class ReadyToInstall(val apkFile: File, val versionName: String, val needsPermission: Boolean) : UpdateProgressEvent
    data class Failed(val message: String) : UpdateProgressEvent
    data object Cancelled : UpdateProgressEvent
}

@Singleton
class AppUpdateManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val firestore: FirebaseFirestore
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var activeDownloadJob: Job? = null
    @Volatile private var activeConnection: HttpURLConnection? = null

    fun canRequestPackageInstalls(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()

    suspend fun checkForUpdate(): UpdateCheckResult = runCatching {
        val doc = firestore.collection("appUpdates").document("latest").get().await()
        if (!doc.exists()) return@runCatching UpdateCheckResult.UpToDate

        val remoteCode = (doc.getLong("versionCode") ?: 0L).toInt()
        val remoteName = doc.getString("versionName").orEmpty().trim()
        val downloadUrl = doc.getString("downloadUrl").orEmpty().trim()
        val notes = doc.getString("releaseNotes").orEmpty().trim()

        if (remoteCode > BuildConfig.VERSION_CODE && downloadUrl.startsWith("https://")) {
            UpdateCheckResult.UpdateAvailable(
                AppReleaseInfo(
                    versionCode = remoteCode,
                    versionName = remoteName.ifBlank { "v$remoteCode" },
                    downloadUrl = downloadUrl,
                    releaseNotes = notes
                )
            )
        } else {
            UpdateCheckResult.UpToDate
        }
    }.getOrElse { ex ->
        val detail = ex.localizedMessage?.takeIf { it.isNotBlank() } ?: "Check your internet connection."
        UpdateCheckResult.Error("Could not check for updates: $detail")
    }

    fun cancelDownload() {
        activeDownloadJob?.cancel()
        activeDownloadJob = null
        val conn = activeConnection
        activeConnection = null
        if (conn != null) {
            scope.launch { runCatching { conn.disconnect() } }
        }
    }

    /**
     * Streams the APK directly via HttpURLConnection with manual cross-host redirect handling
     * (github.com -> objects.githubusercontent.com), exact % + MB progress, HTTP status reporting,
     * and APK magic-byte verification (never hangs silently like DownloadManager!).
     */
    fun downloadAndInstall(release: AppReleaseInfo, onEvent: (UpdateProgressEvent) -> Unit) {
        activeDownloadJob?.cancel()
        activeDownloadJob = scope.launch {
            val cleanUrl = release.downloadUrl.trim()
            if (!cleanUrl.startsWith("https://")) {
                emitMain(onEvent, UpdateProgressEvent.Failed("Update URL must start with https://"))
                return@launch
            }

            val updatesDir = File(context.cacheDir, "updates").apply { mkdirs() }
            val safeName = "HearthSync-\${release.versionName}.apk".replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val finalFile = File(updatesDir, safeName)
            val tempFile = File(updatesDir, "\$safeName.tmp")
            if (tempFile.exists()) tempFile.delete()

            var connection: HttpURLConnection? = null
            try {
                emitMain(onEvent, UpdateProgressEvent.Downloading(0f, "Connecting to server..."))

                connection = openWithRedirects(cleanUrl, maxRedirects = 8)
                activeConnection = connection
                val code = connection.responseCode
                if (code !in 200..299) {
                    val hint = when (code) {
                        401, 403 -> "Access denied (HTTP $code). Make sure your GitHub repo or release link is Public."
                        404 -> "File not found (HTTP 404). Make sure the repo is Public and the direct .apk URL in Firestore is exact."
                        in 500..599 -> "Server error (HTTP $code). Please try again in a minute."
                        else -> "Download failed with HTTP $code."
                    }
                    emitMain(onEvent, UpdateProgressEvent.Failed(hint))
                    return@launch
                }

                val contentType = connection.contentType.orEmpty().lowercase(Locale.US)
                if (contentType.contains("text/html")) {
                    emitMain(
                        onEvent,
                        UpdateProgressEvent.Failed("Link returned a web page instead of an APK file. Use the direct GitHub Release .apk asset link.")
                    )
                    return@launch
                }

                val totalBytes = connection.contentLengthLong
                var downloadedBytes = 0L
                var lastEmitMs = 0L

                BufferedInputStream(connection.inputStream, 16 * 1024).use { input ->
                    FileOutputStream(tempFile).use { output ->
                        val buffer = ByteArray(16 * 1024)
                        while (true) {
                            coroutineContext.ensureActive()
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            downloadedBytes += read

                            val now = System.currentTimeMillis()
                            if (now - lastEmitMs >= 100L || (totalBytes > 0L && downloadedBytes >= totalBytes)) {
                                lastEmitMs = now
                                val progress = if (totalBytes > 0L) {
                                    (downloadedBytes.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f)
                                } else 0f
                                val msg = if (totalBytes > 0L) {
                                    val pct = (progress * 100f).toInt()
                                    "Downloading \${release.versionName} · $pct% (\${formatMb(downloadedBytes)} / \${formatMb(totalBytes)})"
                                } else {
                                    "Downloading \${release.versionName} · \${formatMb(downloadedBytes)}"
                                }
                                emitMain(onEvent, UpdateProgressEvent.Downloading(progress, msg))
                            }
                        }
                        output.flush()
                    }
                }

                if (!isValidApkFile(tempFile)) {
                    tempFile.delete()
                    emitMain(
                        onEvent,
                        UpdateProgressEvent.Failed("Downloaded file is not a valid APK (verify the GitHub Release link is public and direct).")
                    )
                    return@launch
                }

                if (finalFile.exists()) finalFile.delete()
                if (!tempFile.renameTo(finalFile)) {
                    tempFile.copyTo(finalFile, overwrite = true)
                    tempFile.delete()
                }

                withContext(Dispatchers.Main) {
                    val needsPerm = !canRequestPackageInstalls()
                    onEvent(UpdateProgressEvent.ReadyToInstall(finalFile, release.versionName, needsPerm))
                    launchInstaller(finalFile, release.versionName, onEvent)
                }
            } catch (_: CancellationException) {
                if (tempFile.exists()) tempFile.delete()
                emitMain(onEvent, UpdateProgressEvent.Cancelled)
            } catch (_: UnknownHostException) {
                if (tempFile.exists()) tempFile.delete()
                if (!coroutineContext.isActive) {
                    emitMain(onEvent, UpdateProgressEvent.Cancelled)
                } else {
                    emitMain(onEvent, UpdateProgressEvent.Failed("No internet connection or host unreachable. Check Wi-Fi / mobile data and retry."))
                }
            } catch (ex: Exception) {
                if (tempFile.exists()) tempFile.delete()
                if (!coroutineContext.isActive) {
                    emitMain(onEvent, UpdateProgressEvent.Cancelled)
                } else {
                    val detail = ex.localizedMessage?.takeIf { it.isNotBlank() } ?: ex.javaClass.simpleName
                    emitMain(onEvent, UpdateProgressEvent.Failed("Download error: $detail"))
                }
            } finally {
                if (activeConnection === connection) activeConnection = null
                runCatching { connection?.disconnect() }
            }
        }
    }

    /** Opens the Android package installer (or Unknown App Sources toggle if needed). */
    fun launchInstaller(apkFile: File, versionName: String, onEvent: (UpdateProgressEvent) -> Unit) {
        if (!apkFile.exists()) {
            onEvent(UpdateProgressEvent.Failed("Downloaded APK is missing. Tap Retry to download again."))
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            onEvent(UpdateProgressEvent.ReadyToInstall(apkFile, versionName, needsPermission = true))
            val permIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:\${context.packageName}")
            ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
            runCatching { context.startActivity(permIntent) }
            return
        }
        runCatching {
            val contentUri = FileProvider.getUriForFile(
                context,
                "\${context.packageName}.fileprovider",
                apkFile
            )
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(contentUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            onEvent(UpdateProgressEvent.ReadyToInstall(apkFile, versionName, needsPermission = false))
            context.startActivity(installIntent)
        }.onFailure { ex ->
            onEvent(UpdateProgressEvent.Failed("Could not open installer: \${ex.localizedMessage ?: "unknown error"}"))
        }
    }

    private fun openWithRedirects(startUrl: String, maxRedirects: Int): HttpURLConnection {
        var currentUrl = startUrl
        repeat(maxRedirects + 1) {
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 15_000
                readTimeout = 30_000
                requestMethod = "GET"
                setRequestProperty("User-Agent", "HearthSync-Android/\${BuildConfig.VERSION_NAME}")
                setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*")
            }
            val code = conn.responseCode
            if (code in listOf(301, 302, 303, 307, 308)) {
                val location = conn.getHeaderField("Location")
                conn.disconnect()
                if (location.isNullOrBlank()) {
                    throw IllegalStateException("Server redirected (HTTP $code) without a Location header.")
                }
                currentUrl = URL(URL(currentUrl), location).toString()
            } else {
                return conn
            }
        }
        throw IllegalStateException("Too many redirects while downloading APK.")
    }

    private fun isValidApkFile(file: File): Boolean {
        if (!file.exists() || file.length() < 50_000L) return false
        return runCatching {
            FileInputStream(file).use { fis ->
                val magic = ByteArray(4)
                val read = fis.read(magic)
                // Every APK is a ZIP archive starting with PK\x03\x04
                read == 4 && magic[0] == 0x50.toByte() && magic[1] == 0x4B.toByte() &&
                    magic[2] == 0x03.toByte() && magic[3] == 0x04.toByte()
            }
        }.getOrDefault(false)
    }

    private fun formatMb(bytes: Long): String =
        String.format(Locale.US, "%.1f MB", bytes.toDouble() / (1024.0 * 1024.0))

    private suspend fun emitMain(onEvent: (UpdateProgressEvent) -> Unit, event: UpdateProgressEvent) {
        withContext(Dispatchers.Main) { onEvent(event) }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/data/repository/ChoreRepositoryImpl.kt',
    group: 'Domain & Sync',
    language: 'kotlin',
    summary: 'Date-aware offline-first repository with per-cycle completions, ownership locks, instant Firestore push, and auto-retrying real-time listeners.',
    content: `package com.hearthsync.app.data.repository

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
            "This chore is not scheduled on \${scheduleEngine.formatShortDate(targetDate)}."
        }

        val cycleKey = scheduleEngine.cycleKeyFor(chore, targetDate)
        val compId = scheduleEngine.completionIdFor(chore.id, cycleKey)
        val existing = choreDao.getCompletionById(compId)
        val resolved = scheduleEngine.resolveChoreForDate(chore, existing, targetDate)
        val nextCompleted = !resolved.isCompleted

        // Ownership lock: one partner cannot uncheck work marked complete by the other partner!
        if (!nextCompleted) {
            if (!resolved.completedByUserId.isNullOrBlank() && resolved.completedByUserId != userId) {
                error("Completed by \${resolved.completedByName ?: "your partner"} — only they can uncheck it.")
            }
            val partnerSub = resolved.subTasks.firstOrNull {
                it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != userId
            }
            if (partnerSub != null) {
                error("\${partnerSub.completedByName ?: "Your partner"} already completed part of this chore.")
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
            "This chore is not scheduled on \${scheduleEngine.formatShortDate(targetDate)}."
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
                    error("\${lockedStage.title} was completed by \${lockedStage.completedByName ?: "your partner"} — only they can uncheck it.")
                }
            } else if (!targetSub.completedByUserId.isNullOrBlank() && targetSub.completedByUserId != userId) {
                error("Completed by \${targetSub.completedByName ?: "your partner"} — only they can uncheck it.")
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
            detail = if (nextVal) "Completed: \${targetSub.title}" else "Unchecked: \${targetSub.title}",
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
        val id = if (recurrenceType == RecurrenceType.PIPELINE) "laundry_\$suffix" else "custom_\$suffix"

        val subs = if (recurrenceType == RecurrenceType.PIPELINE) {
            listOf("Loading", "Drying", "Folding", "Giving for Iron", "Putting in Wardrobe").mapIndexed { i, stage ->
                SubTaskItem("\${id}_stage_\${i + 1}", stage)
            }
        } else {
            subTaskTitles.map { it.trim() }.filter { it.isNotEmpty() }.mapIndexed { i, st ->
                SubTaskItem("\${id}_sub_\${i + 1}", st)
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
            detail = "Added to \${recurrenceType.name.lowercase().replace('_', ' ')}",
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
                SubTaskItem("\${choreId}_stage_\${i + 1}", stage)
            }
        } else if (recurrenceType == RecurrenceType.PIPELINE) {
            existing.subTasks
        } else {
            subTaskTitles.map { it.trim() }.filter { it.isNotEmpty() }.mapIndexed { i, st ->
                val prev = oldSubsByTitle[st.lowercase()]
                prev?.copy(title = st) ?: SubTaskItem("\${choreId}_sub_\${UUID.randomUUID().toString().take(4)}_\$i", st)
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
                error("Cannot remove a chore completed by \${comp.completedByName ?: "your partner"}.")
            }
            val partnerSub = comp.subTaskStates.firstOrNull {
                it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != userId
            }
            if (partnerSub != null) {
                error("Cannot remove — \${partnerSub.completedByName ?: "your partner"} already completed part of this chore.")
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
        val householdId = "hh_\${UUID.randomUUID().toString().take(12)}"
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
            "done_\${chore.id}_\$cycleKey".replace(Regex("[^a-zA-Z0-9_-]"), "")
        } else {
            "act_\${UUID.randomUUID().toString().take(12)}"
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
            androidVersion = "Android \${Build.VERSION.RELEASE ?: ""}".trim(),
            appVersion = "v\${BuildConfig.VERSION_NAME}",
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
        val generated = auth.currentUser?.uid ?: "user_\${UUID.randomUUID().toString().take(8)}"
        prefsStore.saveUserIdentity(generated, "")
        return generated
    }

    private suspend fun ensureAnonymousUser(): String {
        val existing = auth.currentUser?.uid
        if (existing != null) return existing
        val result = auth.signInAnonymously().await()
        val uid = result.user?.uid ?: "local_\${UUID.randomUUID().toString().take(8)}"
        val currentName = prefsStore.prefsFlow.first().displayName
        prefsStore.saveUserIdentity(uid, currentName)
        return uid
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/worker/SyncChoresWorker.kt',
    group: 'Workers & DI',
    language: 'kotlin',
    summary: 'WorkManager backup worker syncing queued chores, completions, and logs when network returns.',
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

    override suspend fun doWork(): Result =
        repository.syncPendingAndPull().fold(
            onSuccess = { Result.success() },
            onFailure = { if (runAttemptCount < 4) Result.retry() else Result.failure() }
        )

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
    summary: 'Periodic background sync worker (per-date cycles eliminate destructive midnight resets).',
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
        repository.syncPendingAndPull().fold(
            onSuccess = { Result.success() },
            onFailure = { Result.retry() }
        )

    companion object {
        const val UNIQUE_NAME = "hearthsync_periodic_rollover"

        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<RolloverChoresWorker>(4, TimeUnit.HOURS).build()
            WorkManager.getInstance(context)
                .enqueueUniquePeriodicWork(UNIQUE_NAME, ExistingPeriodicWorkPolicy.KEEP, request)
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/di/AppModule.kt',
    group: 'Workers & DI',
    language: 'kotlin',
    summary: 'Hilt module providing Room Database v4 with non-destructive MIGRATION_3_4, DAO, Firestore, and Auth.',
    content: `package com.hearthsync.app.di

import android.content.Context
import androidx.room.Room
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
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object AppModule {

    @Provides
    @Singleton
    fun provideDatabase(@ApplicationContext context: Context): AppDatabase =
        Room.databaseBuilder(
            context,
            AppDatabase::class.java,
            AppDatabase.DATABASE_NAME
        )
            .addMigrations(AppDatabase.MIGRATION_3_4)
            .fallbackToDestructiveMigration()
            .build()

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
