package com.klysman.susuedition

import android.app.Activity
import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import androidx.core.view.WindowCompat

/**
 * Cores da janela conforme o tema escolhido no app. Fica guardado para o próximo início:
 * o fundo já nasce na cor certa, antes de a interface carregar.
 */
object Appearance {
  private const val PREFS = "appearance"
  private const val DARK = "dark"

  // Mesmos tons de `--background` em src/styles/globals.css.
  private val darkBackground = Color.rgb(7, 7, 9)
  private const val LIGHT_BACKGROUND = Color.WHITE

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun save(context: Context, dark: Boolean) = prefs(context).edit().putBoolean(DARK, dark).apply()

  fun stored(context: Context): Boolean {
    val system = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
    return prefs(context).getBoolean(DARK, system == Configuration.UI_MODE_NIGHT_YES)
  }

  fun apply(activity: Activity, dark: Boolean) {
    val window = activity.window
    window.setBackgroundDrawable(ColorDrawable(if (dark) darkBackground else LIGHT_BACKGROUND))
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = !dark
      isAppearanceLightNavigationBars = !dark
    }
  }
}
