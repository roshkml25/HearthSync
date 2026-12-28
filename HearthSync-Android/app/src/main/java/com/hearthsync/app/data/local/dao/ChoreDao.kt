package com.hearthsync.app.data.local.dao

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
