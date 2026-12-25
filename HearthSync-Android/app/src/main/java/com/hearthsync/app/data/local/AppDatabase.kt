package com.hearthsync.app.data.local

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
