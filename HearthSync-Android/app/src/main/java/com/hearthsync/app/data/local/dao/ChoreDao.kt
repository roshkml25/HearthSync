package com.hearthsync.app.data.local.dao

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
