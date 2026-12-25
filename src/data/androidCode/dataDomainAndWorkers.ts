import type { AndroidSourceFile } from './gradleAndManifest';

export const DATA_DOMAIN_AND_WORKER_FILES: AndroidSourceFile[] = [
  {
    path: 'app/src/main/java/com/hearthsync/app/data/local/entity/ChoreEntity.kt',
    group: 'Room & Data',
    language: 'kotlin',
    summary: 'Room entities with delete tombstones, audit logs, and connected HouseholdMember model.',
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
    summary: 'Reactive Flow queries filtering deleted tombstones, plus clearAllLogs() and count helpers.',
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
    @Query("SELECT * FROM chores WHERE isDeleted = 0 ORDER BY recurrenceType ASC, id ASC")
    fun observeActiveChores(): Flow<List<ChoreEntity>>

    @Query("SELECT * FROM chore_logs ORDER BY completedAtTimestamp DESC LIMIT 300")
    fun observeAllLogs(): Flow<List<ChoreLogEntity>>

    @Query("SELECT COUNT(*) FROM chores WHERE syncStatus = :status")
    fun observeCountBySyncStatus(status: SyncStatus): Flow<Int>

    @Query("SELECT * FROM chores WHERE id = :id LIMIT 1")
    suspend fun getChoreById(id: String): ChoreEntity?

    @Query("SELECT * FROM chores WHERE syncStatus = :status")
    suspend fun getChoresBySyncStatus(status: SyncStatus): List<ChoreEntity>

    @Query("SELECT * FROM chore_logs WHERE syncStatus = :status")
    suspend fun getLogsBySyncStatus(status: SyncStatus): List<ChoreLogEntity>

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

    @Query("DELETE FROM chores WHERE id = :id")
    suspend fun deleteChoreById(id: String)

    @Query("SELECT * FROM chore_logs WHERE id = :id LIMIT 1")
    suspend fun getLogById(id: String): ChoreLogEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertLog(log: ChoreLogEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertLogs(logs: List<ChoreLogEntity>)

    @Query("DELETE FROM chore_logs WHERE id = :id")
    suspend fun deleteLogById(id: String)

    @Query("DELETE FROM chore_logs")
    suspend fun deleteAllLogs()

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
    summary: 'Room Database v3 (fresh clean logs + delete tombstones) with 8 starter household chores.',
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
    version = 3,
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
    summary: 'Jetpack DataStore tracking household code, user identity, theme, and one-time starter seeding flag.',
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
    val hasSeededDefaults: Boolean = false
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
                hasSeededDefaults = p[Keys.HAS_SEEDED] ?: false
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
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/data/remote/FirestoreMappers.kt',
    group: 'Domain & Sync',
    language: 'kotlin',
    summary: 'Explicit Map serialization immune to Kotlin is* getter mangling and ProGuard/R8 renaming.',
    content: `package com.hearthsync.app.data.remote

import com.google.firebase.firestore.DocumentSnapshot
import com.hearthsync.app.data.local.entity.ActivityAction
import com.hearthsync.app.data.local.entity.ChoreEntity
import com.hearthsync.app.data.local.entity.ChoreLogEntity
import com.hearthsync.app.data.local.entity.HouseholdMember
import com.hearthsync.app.data.local.entity.RecurrenceType
import com.hearthsync.app.data.local.entity.SubTaskItem
import com.hearthsync.app.data.local.entity.SyncStatus

object FirestoreMappers {

    fun choreToMap(c: ChoreEntity): Map<String, Any?> = mapOf(
        "id" to c.id,
        "title" to c.title,
        "category" to c.category,
        "description" to c.description,
        "recurrenceType" to c.recurrenceType.name,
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
        "subTasks" to c.subTasks.map { sub ->
            mapOf(
                "id" to sub.id,
                "title" to sub.title,
                "isCompleted" to sub.isCompleted,
                "completedByUserId" to sub.completedByUserId,
                "completedByName" to sub.completedByName,
                "completedAtTimestamp" to sub.completedAtTimestamp
            )
        }
    )

    fun choreFromDoc(doc: DocumentSnapshot): ChoreEntity? {
        val data = doc.data ?: return null
        val id = (data["id"] as? String)?.ifBlank { doc.id } ?: doc.id
        if (id.isBlank()) return null

        val recurrenceRaw = data["recurrenceType"] as? String
        val recurrence = runCatching { RecurrenceType.valueOf(recurrenceRaw.orEmpty()) }
            .getOrDefault(RecurrenceType.DAILY)

        val rawSubs = data["subTasks"] as? List<*> ?: emptyList<Any>()
        val subs = rawSubs.mapNotNull { item ->
            val m = item as? Map<*, *> ?: return@mapNotNull null
            val subId = m["id"] as? String ?: return@mapNotNull null
            SubTaskItem(
                id = subId,
                title = m["title"] as? String ?: "",
                // Reads "isCompleted" strictly, falling back to legacy "completed" if present
                isCompleted = (m["isCompleted"] as? Boolean) ?: (m["completed"] as? Boolean) ?: false,
                completedByUserId = m["completedByUserId"] as? String,
                completedByName = m["completedByName"] as? String,
                completedAtTimestamp = (m["completedAtTimestamp"] as? Number)?.toLong()
            )
        }

        return ChoreEntity(
            id = id,
            title = data["title"] as? String ?: "",
            category = data["category"] as? String ?: "Home",
            description = data["description"] as? String ?: "",
            recurrenceType = recurrence,
            subTasks = subs,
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
    summary: 'UTC-safe Daily 12 AM, Alternate-Day 48h, and Weekend Sat-Sun rollover engine.',
    content: `package com.hearthsync.app.domain.engine

import com.hearthsync.app.data.local.entity.ActivityAction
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

    fun computeRollover(chores: List<ChoreEntity>, nowMs: Long): RolloverResult {
        val today = localDateFromUtc(nowMs)
        val startOfTodayMs = startOfLocalDayUtc(today)
        val weekendStartMs = startOfLocalDayUtc(weekendCycleStartDate(nowMs))
        val weekendActive = isWeekendActive(nowMs)

        val updated = mutableListOf<ChoreEntity>()
        val logs = mutableListOf<ChoreLogEntity>()
        var resets = 0

        for (chore in chores) {
            if (chore.isDeleted || chore.recurrenceType == RecurrenceType.PIPELINE) continue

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
                    val doneDateKey = localDateFromUtc(chore.completedAtTimestamp).toString()
                    logs += ChoreLogEntity(
                        id = "rollover_\${chore.id}_\${chore.lastResetTimestamp}",
                        choreId = chore.id,
                        title = chore.title,
                        category = chore.category,
                        recurrenceType = chore.recurrenceType,
                        action = ActivityAction.ROLLOVER_ARCHIVE.name,
                        detail = "Archived on cycle rollover",
                        dateKey = doneDateKey,
                        cycleIdentifier = buildCycleIdentifier(chore, chore.completedAtTimestamp),
                        completedByUserId = chore.completedByUserId ?: "unknown",
                        completedByName = chore.completedByName ?: "You",
                        completedAtTimestamp = chore.completedAtTimestamp,
                        archivedAtTimestamp = nowMs,
                        wasPendingUpload = chore.syncStatus == SyncStatus.PENDING_UPLOAD,
                        syncStatus = SyncStatus.PENDING_UPLOAD
                    )
                }
                updated += chore.copy(
                    isCompleted = false,
                    completedByUserId = null,
                    completedByName = null,
                    completedAtTimestamp = null,
                    lastResetTimestamp = if (shouldResetWeekend) weekendStartMs else startOfTodayMs,
                    lastUpdatedTimestamp = nowMs,
                    pendingUncheck = false,
                    syncStatus = SyncStatus.SYNCED,
                    subTasks = chore.subTasks.map {
                        it.copy(
                            isCompleted = false,
                            completedByUserId = null,
                            completedByName = null,
                            completedAtTimestamp = null
                        )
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
    summary: 'Deterministic Earlier Timestamp Wins merge engine respecting delete tombstones and edits.',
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
    fun resolve(local: ChoreEntity, remote: ChoreEntity): ConflictResolution {
        // Tombstone deletion always wins if deleted more recently or simultaneously
        if (local.isDeleted || remote.isDeleted) {
            val latest = if (local.lastUpdatedTimestamp >= remote.lastUpdatedTimestamp) local else remote
            return ConflictResolution(
                winner = latest.copy(syncStatus = SyncStatus.SYNCED),
                hadConflict = local.isDeleted != remote.isDeleted,
                explanation = "Delete tombstone applied."
            )
        }

        if (local.isCompleted && remote.isCompleted) {
            val localTs = local.completedAtTimestamp ?: Long.MAX_VALUE
            val remoteTs = remote.completedAtTimestamp ?: Long.MAX_VALUE
            if (localTs == remoteTs && local.completedByUserId == remote.completedByUserId) {
                val fresher = if (local.lastUpdatedTimestamp >= remote.lastUpdatedTimestamp) local else remote
                return ConflictResolution(
                    winner = fresher.copy(syncStatus = SyncStatus.SYNCED, pendingUncheck = false),
                    hadConflict = false,
                    explanation = "Records identical."
                )
            }
            val winner = when {
                remoteTs < localTs -> remote
                localTs < remoteTs -> local
                (remote.completedByUserId ?: "zzz") < (local.completedByUserId ?: "zzz") -> remote
                else -> local
            }
            return ConflictResolution(
                winner = winner.copy(syncStatus = SyncStatus.SYNCED, pendingUncheck = false),
                hadConflict = true,
                explanation = "Earlier UTC completion timestamp strictly won."
            )
        }

        if (local.isCompleted != remote.isCompleted) {
            val completed = if (local.isCompleted) local else remote
            val incomplete = if (local.isCompleted) remote else local
            val completedAt = completed.completedAtTimestamp ?: 0L
            return if (incomplete.pendingUncheck && incomplete.lastUpdatedTimestamp > completedAt) {
                ConflictResolution(incomplete.copy(syncStatus = SyncStatus.SYNCED), true, "Unchecked after completion.")
            } else {
                ConflictResolution(completed.copy(syncStatus = SyncStatus.SYNCED, pendingUncheck = false), false, "Completed preserved.")
            }
        }

        val allIds = (local.subTasks.map { it.id } + remote.subTasks.map { it.id }).distinct()
        val localMap = local.subTasks.associateBy { it.id }
        val remoteMap = remote.subTasks.associateBy { it.id }
        val mergedSubs = allIds.mapNotNull { id ->
            val a = localMap[id]
            val b = remoteMap[id]
            when {
                a != null && b == null -> a
                a == null && b != null -> b
                a != null && b != null -> mergeSubTask(a, b, local, remote)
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
            hadConflict = false,
            explanation = "Subtasks merged."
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
    summary: 'In-app Play Store-style self-updater with live DownloadManager progress polling (fixes Android 13+ hang).',
    content: `package com.hearthsync.app.data.remote

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import androidx.core.content.FileProvider
import com.google.firebase.firestore.FirebaseFirestore
import com.hearthsync.app.BuildConfig
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.io.File
import javax.inject.Inject
import javax.inject.Singleton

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

@Singleton
class AppUpdateManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val firestore: FirebaseFirestore
) {
    /**
     * Checks free Firestore document: appUpdates/latest
     * Fields: versionCode (number), versionName (string), downloadUrl (direct HTTPS APK link), releaseNotes (string)
     */
    suspend fun checkForUpdate(): UpdateCheckResult = runCatching {
        val doc = firestore.collection("appUpdates").document("latest").get().await()
        if (!doc.exists()) return@runCatching UpdateCheckResult.UpToDate

        val remoteCode = (doc.getLong("versionCode") ?: 0L).toInt()
        val remoteName = doc.getString("versionName").orEmpty()
        val downloadUrl = doc.getString("downloadUrl").orEmpty()
        val notes = doc.getString("releaseNotes").orEmpty()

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
    }.getOrElse {
        UpdateCheckResult.Error("Could not check for updates right now. Check your internet connection.")
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var activePollJob: Job? = null

    /**
     * Downloads the APK via Android DownloadManager and polls progress reliably on all Android versions
     * (avoids Android 13+ RECEIVER_NOT_EXPORTED silently blocking ACTION_DOWNLOAD_COMPLETE).
     */
    fun downloadAndInstall(release: AppReleaseInfo, onStatus: (String) -> Unit) {
        activePollJob?.cancel()
        runCatching {
            val fileName = "HearthSync-\${release.versionName}.apk".replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val targetFile = File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), fileName)
            if (targetFile.exists()) targetFile.delete()

            val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            val request = DownloadManager.Request(Uri.parse(release.downloadUrl))
                .setTitle("HearthSync update \${release.versionName}")
                .setDescription("Downloading newest version...")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, fileName)
                .setMimeType("application/vnd.android.package-archive")

            val downloadId = dm.enqueue(request)
            onStatus("Starting download for \${release.versionName}...")

            activePollJob = scope.launch {
                val query = DownloadManager.Query().setFilterById(downloadId)
                while (true) {
                    delay(600L)
                    val cursor = runCatching { dm.query(query) }.getOrNull()
                    var done = false
                    cursor?.use { c ->
                        if (!c.moveToFirst()) {
                            done = true
                            withContext(Dispatchers.Main) {
                                onStatus("Download was cancelled. Tap Update Now to retry.")
                            }
                            return@use
                        }
                        val statusIdx = c.getColumnIndex(DownloadManager.COLUMN_STATUS)
                        val bytesIdx = c.getColumnIndex(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)
                        val totalIdx = c.getColumnIndex(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)
                        val reasonIdx = c.getColumnIndex(DownloadManager.COLUMN_REASON)

                        val status = if (statusIdx >= 0) c.getInt(statusIdx) else DownloadManager.STATUS_PENDING
                        val downloaded = if (bytesIdx >= 0) c.getLong(bytesIdx) else 0L
                        val total = if (totalIdx >= 0) c.getLong(totalIdx) else -1L
                        val reason = if (reasonIdx >= 0) c.getInt(reasonIdx) else 0

                        when (status) {
                            DownloadManager.STATUS_RUNNING -> {
                                val msg = if (total > 0L) {
                                    val pct = ((downloaded * 100L) / total).coerceIn(0L, 100L)
                                    "Downloading \${release.versionName}... \$pct%"
                                } else {
                                    val kb = downloaded / 1024L
                                    "Downloading \${release.versionName}... \${kb} KB"
                                }
                                withContext(Dispatchers.Main) { onStatus(msg) }
                            }
                            DownloadManager.STATUS_PAUSED -> {
                                withContext(Dispatchers.Main) {
                                    onStatus("Download paused (waiting for network)...")
                                }
                            }
                            DownloadManager.STATUS_PENDING -> {
                                withContext(Dispatchers.Main) {
                                    onStatus("Queued download for \${release.versionName}...")
                                }
                            }
                            DownloadManager.STATUS_SUCCESSFUL -> {
                                done = true
                                withContext(Dispatchers.Main) {
                                    if (targetFile.exists() && targetFile.length() < 100_000L) {
                                        onStatus("Invalid APK file (check that the GitHub Release URL is public and direct).")
                                    } else {
                                        launchInstaller(targetFile, release.versionName, onStatus)
                                    }
                                }
                            }
                            DownloadManager.STATUS_FAILED -> {
                                done = true
                                withContext(Dispatchers.Main) {
                                    onStatus("Download failed (code \$reason). Make sure the GitHub repo is Public and the APK link is direct.")
                                }
                            }
                        }
                    }
                    if (done) break
                }
            }
        }.onFailure {
            onStatus("Download failed: \${it.localizedMessage ?: "unknown error"}")
        }
    }

    private fun launchInstaller(apkFile: File, versionName: String, onStatus: (String) -> Unit) {
        if (!apkFile.exists()) {
            onStatus("Downloaded APK not found. Please tap Update Now again.")
            return
        }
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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            val permIntent = Intent(
                android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:\${context.packageName}")
            ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
            onStatus("Allow 'Install unknown apps' for HearthSync, then tap Update Now again.")
            runCatching { context.startActivity(permIntent) }
            return
        }
        onStatus("Installer opened for $versionName. Tap Update to finish.")
        runCatching { context.startActivity(installIntent) }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/hearthsync/app/data/repository/ChoreRepositoryImpl.kt',
    group: 'Domain & Sync',
    language: 'kotlin',
    summary: 'Bulletproof explicit-map Firestore sync, connected member tracking, full CRUD edit/delete, and clearAllLogs().',
    content: `package com.hearthsync.app.data.repository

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
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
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

    /**
     * Real-time Firestore sync listeners for BOTH chores and activityLogs.
     * Automatically retries if auth isn't ready yet so changes arrive within ~1 second!
     */
    fun observeRealtimeHouseholdSync(householdId: String): Flow<Unit> = callbackFlow {
        if (householdId.isBlank()) {
            close()
            return@callbackFlow
        }
        var closed = false
        var choresReg: com.google.firebase.firestore.ListenerRegistration? = null
        var logsReg: com.google.firebase.firestore.ListenerRegistration? = null

        fun attachListeners() {
            if (closed) return
            choresReg?.remove()
            logsReg?.remove()
            val hhRef = firestore.collection("households").document(householdId)

            choresReg = hhRef.collection("chores").addSnapshotListener { snap, err ->
                if (closed) return@addSnapshotListener
                if (err != null) {
                    launch(Dispatchers.IO) {
                        kotlinx.coroutines.delay(2500L)
                        runCatching { ensureAnonymousUser() }
                        if (!closed) attachListeners()
                    }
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

            logsReg = hhRef.collection("activityLogs").limit(250).addSnapshotListener { snap, err ->
                if (closed || err != null || snap == null) return@addSnapshotListener
                launch(Dispatchers.IO) {
                    for (doc in snap.documents) {
                        val remote = FirestoreMappers.logFromDoc(doc) ?: continue
                        mergeRemoteLogIntoRoom(remote)
                    }
                    trySend(Unit)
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
            logsReg?.remove()
        }
    }

    /** Seeds the 8 starter chores strictly ONCE so deleting chores never resurrects them. */
    suspend fun ensureSeededOnce() {
        val prefs = prefsStore.prefsFlow.first()
        if (!prefs.hasSeededDefaults) {
            if (choreDao.getTotalChoreRowCount() == 0) {
                choreDao.insertMissingChores(AppDatabase.defaultChores())
            }
            prefsStore.markSeededDefaults(true)
        }
    }

    suspend fun toggleChoreLocal(choreId: String, nowMs: Long = System.currentTimeMillis()): Result<ChoreEntity> =
        runCatching {
            val prefs = prefsStore.prefsFlow.first()
            val userId = prefs.userId.ifBlank { ensureLocalUserId() }
            val userName = prefs.displayName.ifBlank { "You" }
            val current = choreDao.getChoreById(choreId) ?: error("Chore not found: $choreId")
            val nextCompleted = !current.isCompleted

            // Ownership lock: one partner cannot uncheck work marked complete by the other partner!
            if (!nextCompleted) {
                if (!current.completedByUserId.isNullOrBlank() && current.completedByUserId != userId) {
                    error("Completed by \${current.completedByName ?: "your partner"} — only they can uncheck it.")
                }
                val partnerSub = current.subTasks.firstOrNull {
                    it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != userId
                }
                if (partnerSub != null) {
                    error("\${partnerSub.completedByName ?: "Your partner"} already completed part of this chore.")
                }
            }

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
                    if (nextCompleted && it.isCompleted) {
                        it // Preserve original completer on already-checked subtasks
                    } else {
                        it.copy(
                            isCompleted = nextCompleted,
                            completedByUserId = if (nextCompleted) userId else null,
                            completedByName = if (nextCompleted) userName else null,
                            completedAtTimestamp = if (nextCompleted) nowMs else null
                        )
                    }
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
        val targetSub = current.subTasks[targetIndex]
        val nextVal = !targetSub.isCompleted

        // Ownership lock: one partner cannot uncheck a subtask/stage completed by the other!
        if (!nextVal) {
            if (current.recurrenceType == RecurrenceType.PIPELINE) {
                val lockedStage = current.subTasks.drop(targetIndex).firstOrNull {
                    it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != userId
                }
                if (lockedStage != null) {
                    error("\${lockedStage.title} was completed by \${lockedStage.completedByName ?: "your partner"} — only they can uncheck it.")
                }
            } else if (!targetSub.completedByUserId.isNullOrBlank() && targetSub.completedByUserId != userId) {
                error("Completed by \${targetSub.completedByName ?: "your partner"} — only they can uncheck it.")
            }
        }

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
            completedByUserId = if (allDone) (current.completedByUserId ?: userId) else null,
            completedByName = if (allDone) (current.completedByName ?: userName) else null,
            completedAtTimestamp = if (allDone) (current.completedAtTimestamp ?: nowMs) else null,
            lastUpdatedTimestamp = nowMs,
            lastCompletedDateKey = if (allDone) todayKey else null,
            pendingUncheck = !allDone,
            syncStatus = if (paired) SyncStatus.PENDING_UPLOAD else SyncStatus.SYNCED
        )
        choreDao.upsertChore(updated)
        val stageTitle = targetSub.title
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
            detail = "Added to \${recurrenceType.name.lowercase().replace('_', ' ')}",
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

    /** Soft-deletes a chore unless the other partner already completed it (or any of its subtasks). */
    suspend fun deleteChore(choreId: String, nowMs: Long = System.currentTimeMillis()): Result<Unit> = runCatching {
        val prefs = prefsStore.prefsFlow.first()
        val userId = prefs.userId.ifBlank { ensureLocalUserId() }
        val userName = prefs.displayName.ifBlank { "You" }
        val paired = prefs.householdId.isNotBlank()
        val existing = choreDao.getChoreById(choreId) ?: return@runCatching

        if (existing.isCompleted && !existing.completedByUserId.isNullOrBlank() && existing.completedByUserId != userId) {
            error("Cannot remove a chore completed by \${existing.completedByName ?: "your partner"}.")
        }
        val partnerSub = existing.subTasks.firstOrNull {
            it.isCompleted && !it.completedByUserId.isNullOrBlank() && it.completedByUserId != userId
        }
        if (partnerSub != null) {
            error("Cannot remove — \${partnerSub.completedByName ?: "your partner"} already completed part of this chore.")
        }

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

    /** Fast direct Firestore push right after any local tap so partner sees updates in <0.5s (no WorkManager delay!). */
    suspend fun pushChoreImmediately(choreId: String): Result<Unit> = runCatching {
        val householdId = prefsStore.prefsFlow.first().householdId
        if (householdId.isBlank()) return@runCatching
        ensureAnonymousUser()

        val local = choreDao.getChoreById(choreId) ?: return@runCatching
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

        val pendingLogs = choreDao.getLogsBySyncStatus(SyncStatus.PENDING_UPLOAD)
        for (log in pendingLogs) {
            val logRef = firestore.collection("households").document(householdId)
                .collection("activityLogs").document(log.id)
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
                val syncedLog = log.copy(syncStatus = SyncStatus.SYNCED)
                logRef.set(FirestoreMappers.logToMap(syncedLog)).await()
                syncedLog
            }
            choreDao.insertLog(winningLog)
        }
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

        // 2. Push pending activity logs (strict Earlier Timestamp Wins for COMPLETED logs so duplicates never appear!)
        val pendingLogs = choreDao.getLogsBySyncStatus(SyncStatus.PENDING_UPLOAD)
        for (log in pendingLogs) {
            val logRef = firestore.collection("households").document(householdId)
                .collection("activityLogs").document(log.id)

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
                val syncedLog = log.copy(syncStatus = SyncStatus.SYNCED)
                logRef.set(FirestoreMappers.logToMap(syncedLog)).await()
                syncedLog
            }
            choreDao.insertLog(winningLog)
        }

        // 3. Pull canonical live chores
        val remoteSnapshots = firestore.collection("households").document(householdId)
            .collection("chores").get().await()
        for (snap in remoteSnapshots.documents) {
            val remote = FirestoreMappers.choreFromDoc(snap) ?: continue
            mergeRemoteChoreIntoRoom(remote)
        }

        // 4. Pull remote activity logs (keeping only earliest completion per chore+cycle)
        val remoteLogs = firestore.collection("households").document(householdId)
            .collection("activityLogs").limit(250).get().await()
        for (snap in remoteLogs.documents) {
            val remote = FirestoreMappers.logFromDoc(snap) ?: continue
            mergeRemoteLogIntoRoom(remote)
        }

        syncedCount
    }

    private suspend fun mergeRemoteChoreIntoRoom(remote: ChoreEntity) {
        val local = choreDao.getChoreById(remote.id)
        val remoteCompletedEarlier = local != null && local.isCompleted && remote.isCompleted &&
            (remote.completedAtTimestamp ?: Long.MAX_VALUE) < (local.completedAtTimestamp ?: Long.MAX_VALUE)
        val contentChanged = local == null ||
            local.isCompleted != remote.isCompleted ||
            local.isDeleted != remote.isDeleted ||
            local.subTasks != remote.subTasks ||
            local.title != remote.title ||
            local.description != remote.description ||
            local.completedByUserId != remote.completedByUserId ||
            local.completedByName != remote.completedByName
        val remoteNewlyCompleted = local != null && !local.isCompleted && remote.isCompleted && !local.pendingUncheck
        val remoteNewlyDeleted = local != null && !local.isDeleted && remote.isDeleted
        val shouldUpdate = when {
            local == null -> true
            local.syncStatus == SyncStatus.PENDING_UPLOAD -> true
            !contentChanged -> false
            local.syncStatus == SyncStatus.SYNCED && (
                remote.lastUpdatedTimestamp > local.lastUpdatedTimestamp ||
                    remoteCompletedEarlier ||
                    remoteNewlyCompleted ||
                    remoteNewlyDeleted
                ) -> true
            else -> false
        }
        if (shouldUpdate) {
            val merged = if (local == null || local.syncStatus == SyncStatus.SYNCED) {
                if (local != null && remoteCompletedEarlier) {
                    ConflictResolver.resolve(local, remote).winner
                } else {
                    remote.copy(syncStatus = SyncStatus.SYNCED)
                }
            } else {
                ConflictResolver.resolve(local, remote).winner
            }
            choreDao.upsertChore(merged)
        }
    }

    private suspend fun mergeRemoteLogIntoRoom(remote: ChoreLogEntity) {
        val existing = choreDao.getLogById(remote.id)
        if (existing == null) {
            choreDao.insertLog(remote.copy(syncStatus = SyncStatus.SYNCED))
            return
        }
        // For deterministic COMPLETED logs ("done_..."), strictly keep whichever timestamp happened FIRST!
        if (remote.id.startsWith("done_") && remote.completedAtTimestamp > 0L) {
            if (remote.completedAtTimestamp < existing.completedAtTimestamp) {
                choreDao.insertLog(remote.copy(syncStatus = SyncStatus.SYNCED))
            } else if (existing.syncStatus == SyncStatus.PENDING_UPLOAD && existing.completedAtTimestamp > remote.completedAtTimestamp) {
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
        val cycleId = scheduleEngine.buildCycleIdentifier(chore, nowMs)
        // Deterministic ID for COMPLETED logs so two phones finishing the same task produce ONLY ONE (earliest) log!
        val logId = if (action == ActivityAction.COMPLETED) {
            "done_\${chore.id}_\$cycleId".replace(Regex("[^a-zA-Z0-9_-]"), "")
        } else {
            "act_\${UUID.randomUUID().toString().take(12)}"
        }

        if (action == ActivityAction.COMPLETED) {
            val existing = choreDao.getLogById(logId)
            if (existing != null && existing.completedAtTimestamp > 0L && existing.completedAtTimestamp <= nowMs) {
                // Earlier completion already recorded — do NOT overwrite with a later duplicate!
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
                dateKey = scheduleEngine.localDateFromUtc(nowMs).toString(),
                cycleIdentifier = cycleId,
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
    summary: 'WorkManager worker pushing queued chores, edits, deletions, and activity logs when connected.',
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
    summary: 'Hilt module providing Room Database v3 (one-time seeding handled by DataStore flag), DAO, Firestore, and Auth.',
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
