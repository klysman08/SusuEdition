package com.klysman.susuedition

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/**
 * Serviço em primeiro plano durante a exportação: com ele o vídeo continua sendo gerado
 * com a tela apagada ou outro app aberto. Só existe enquanto há exportação.
 */
class ExportService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val notification = progressNotification(this, 0)
    when {
      Build.VERSION.SDK_INT >= 35 ->
        startForeground(PROGRESS_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING)
      Build.VERSION.SDK_INT >= 29 ->
        startForeground(PROGRESS_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      else -> startForeground(PROGRESS_ID, notification)
    }
    // Pedido e cancelado quase juntos: o serviço precisava aparecer antes de parar.
    if (!running) {
      stopSelf()
      return START_NOT_STICKY
    }
    if (wakeLock == null) {
      wakeLock = getSystemService(PowerManager::class.java)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "susuedition:export")
        .apply { acquire(MAX_AWAKE_MS) }
    }
    return START_NOT_STICKY
  }

  /** O sistema limita o tempo diário deste tipo de serviço: sai sem derrubar o app. */
  override fun onTimeout(startId: Int, fgsType: Int) = stopSelf()

  override fun onDestroy() {
    wakeLock?.takeIf { it.isHeld }?.release()
    wakeLock = null
    super.onDestroy()
  }

  companion object {
    private const val PROGRESS_CHANNEL = "export"
    private const val RESULT_CHANNEL = "export-result"
    private const val PROGRESS_ID = 1
    private const val RESULT_ID = 2
    private const val MAX_AWAKE_MS = 3 * 60 * 60 * 1000L

    @Volatile private var running = false
    val active get() = running

    @Volatile private var title = ""

    private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)

    private fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(
      context,
      0,
      Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private fun progressNotification(context: Context, percent: Int): Notification =
      NotificationCompat.Builder(context, PROGRESS_CHANNEL)
        .setSmallIcon(R.drawable.ic_stat_export)
        .setContentTitle(title)
        .setContentText("$percent%")
        .setProgress(100, percent, percent <= 0)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setContentIntent(openApp(context))
        .build()

    private fun createChannels(context: Context) {
      manager(context).createNotificationChannels(
        listOf(
          NotificationChannel(
            PROGRESS_CHANNEL,
            context.getString(R.string.channel_export),
            NotificationManager.IMPORTANCE_LOW,
          ),
          NotificationChannel(
            RESULT_CHANNEL,
            context.getString(R.string.channel_export_result),
            NotificationManager.IMPORTANCE_DEFAULT,
          ),
        ),
      )
    }

    fun start(context: Context, label: String) {
      createChannels(context)
      manager(context).cancel(RESULT_ID)
      title = label
      running = true
      try {
        ContextCompat.startForegroundService(context, Intent(context, ExportService::class.java))
      } catch (e: Exception) {
        running = false
        throw e
      }
    }

    fun progress(context: Context, percent: Int) {
      if (running) manager(context).notify(PROGRESS_ID, progressNotification(context, percent.coerceIn(0, 100)))
    }

    fun stop(context: Context) {
      if (!running) return
      running = false
      context.stopService(Intent(context, ExportService::class.java))
    }

    fun notifyResult(context: Context, label: String, text: String?) {
      createChannels(context)
      manager(context).notify(
        RESULT_ID,
        NotificationCompat.Builder(context, RESULT_CHANNEL)
          .setSmallIcon(R.drawable.ic_stat_export)
          .setContentTitle(label)
          .setContentText(text)
          .setAutoCancel(true)
          .setContentIntent(openApp(context))
          .build(),
      )
    }
  }
}
