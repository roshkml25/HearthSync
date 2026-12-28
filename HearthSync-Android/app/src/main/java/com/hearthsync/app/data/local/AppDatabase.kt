package com.hearthsync.app.data.local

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
                        PRIMARY KEY(`id`)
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
