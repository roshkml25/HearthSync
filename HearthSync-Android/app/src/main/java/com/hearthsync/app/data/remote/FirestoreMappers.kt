package com.hearthsync.app.data.remote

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
