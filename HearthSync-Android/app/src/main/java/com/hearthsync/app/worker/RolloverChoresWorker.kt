package com.hearthsync.app.worker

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
