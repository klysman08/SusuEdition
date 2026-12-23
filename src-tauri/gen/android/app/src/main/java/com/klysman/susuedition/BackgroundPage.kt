package com.klysman.susuedition

import android.annotation.SuppressLint
import android.app.Activity
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView

/**
 * Um minuto depois de sair da tela, o WebView congela a página, e a exportação roda nela.
 * Enquanto houver exportação, este observador mantém a página "visível" para o WebView.
 * Não aparece nem ocupa espaço: existe só para saber quando a janela some.
 */
@SuppressLint("ViewConstructor")
internal class BackgroundPage(activity: Activity, private val webView: WebView) : View(activity) {
  /** O app está na tela. A página não serve para saber: durante a exportação, é sempre "visível". */
  var onScreen = true
    private set

  init {
    (activity.window.decorView as ViewGroup).addView(this, 0, 0)
  }

  override fun onWindowVisibilityChanged(visibility: Int) {
    super.onWindowVisibilityChanged(visibility)
    onScreen = visibility == VISIBLE
    if (!onScreen) keepAwake()
  }

  /** O app pausou ou saiu da tela: com exportação em andamento, a página segue acordada. */
  fun keepAwake() {
    // Depois que o próprio WebView for avisado da mudança.
    webView.post {
      if (!ExportService.active) return@post
      webView.onResume()
      webView.dispatchWindowVisibilityChanged(VISIBLE)
    }
  }

  /** A exportação acabou: fora da tela, a página volta a dormir. */
  fun release() {
    webView.post {
      if (onScreen || ExportService.active) return@post
      webView.dispatchWindowVisibilityChanged(GONE)
      webView.onPause()
    }
  }
}
