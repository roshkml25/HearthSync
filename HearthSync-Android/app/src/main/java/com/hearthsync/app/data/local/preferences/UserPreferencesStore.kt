package com.hearthsync.app.data.local.preferences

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
