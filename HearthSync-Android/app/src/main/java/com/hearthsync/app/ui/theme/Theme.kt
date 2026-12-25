package com.hearthsync.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val LightColors = lightColorScheme(
    primary = SagePrimary,
    onPrimary = Color.White,
    primaryContainer = SageContainerLight,
    onPrimaryContainer = Color(0xFF0F4034),
    background = CanvasLight,
    onBackground = TextPrimaryLight,
    surface = CardLight,
    onSurface = TextPrimaryLight,
    surfaceVariant = Color(0xFFEDF1EE),
    onSurfaceVariant = TextMutedLight,
    outlineVariant = CardBorderLight,
    error = DangerRed
)

private val DarkColors = darkColorScheme(
    primary = SagePrimaryDark,
    onPrimary = Color(0xFF0E1311),
    primaryContainer = SageContainerDark,
    onPrimaryContainer = Color(0xFF9CEAD3),
    background = CanvasDark,
    onBackground = TextPrimaryDark,
    surface = CardDark,
    onSurface = TextPrimaryDark,
    surfaceVariant = Color(0xFF212B27),
    onSurfaceVariant = TextMutedDark,
    outlineVariant = CardBorderDark,
    error = Color(0xFFEF9A9A)
)

@Composable
fun HearthSyncTheme(
    darkTheme: Boolean,
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        content = content
    )
}
