package com.hearthsync.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.getValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import com.hearthsync.app.data.repository.ChoreRepositoryImpl
import com.hearthsync.app.ui.MainShellScreen
import com.hearthsync.app.ui.theme.HearthSyncTheme
import com.hearthsync.app.worker.SyncChoresWorker
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.launch
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    @Inject lateinit var repository: ChoreRepositoryImpl

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        lifecycleScope.launch {
            repository.ensureSeededOnce()
        }

        lifecycle.addObserver(LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                lifecycleScope.launch {
                    repository.ensureSeededOnce()
                    repository.runRollover()
                    SyncChoresWorker.enqueue(applicationContext)
                }
            }
        })

        setContent {
            val prefs by repository.observePrefs().collectAsStateWithLifecycle(initialValue = null)
            val darkTheme = when (prefs?.themeMode) {
                "DARK" -> true
                "LIGHT" -> false
                else -> isSystemInDarkTheme()
            }
            HearthSyncTheme(darkTheme = darkTheme) {
                MainShellScreen()
            }
        }
    }
}
