package com.hearthsync.app.data.local.converter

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
