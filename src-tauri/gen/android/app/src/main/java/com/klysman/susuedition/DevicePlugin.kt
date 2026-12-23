package com.klysman.susuedition

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.view.HapticFeedbackConstants
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.annotation.RequiresApi
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.IOException
import kotlin.concurrent.thread

@InvokeArg
class HapticArgs {
  lateinit var kind: String
}

@InvokeArg
class AppearanceArgs {
  var dark: Boolean = false
}

@InvokeArg
class GalleryArgs {
  lateinit var path: String
  lateinit var fileName: String
  lateinit var mime: String
  lateinit var kind: String
}

@InvokeArg
class ShareArgs {
  lateinit var uri: String
  var title: String? = null
}

@InvokeArg
class PickArgs {
  lateinit var mimes: Array<String>
  var multiple: Boolean = false
}

@InvokeArg
class TaskArgs {
  var title: String? = null
  var text: String? = null
  var percent: Int? = null
}

/**
 * Recursos do Android usados pela interface: resposta tátil, cores das barras do sistema,
 * escolher arquivos, salvar na galeria, compartilhar e manter a exportação viva em segundo plano.
 * Chamado por `src-tauri/src/services/device.rs`; os comandos rodam na thread principal.
 */
@TauriPlugin
class DevicePlugin(private val activity: Activity) : Plugin(activity) {
  private var page: BackgroundPage? = null

  override fun load(webView: WebView) {
    page = BackgroundPage(activity, webView)
  }

  override fun onPause(activity: AppCompatActivity) {
    page?.keepAwake()
  }

  @Command
  fun haptic(invoke: Invoke) {
    val kind = invoke.parseArgs(HapticArgs::class.java).kind
    val effect = when (kind) {
      "confirm" ->
        if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
      "snap" ->
        if (Build.VERSION.SDK_INT >= 34) HapticFeedbackConstants.SEGMENT_TICK else HapticFeedbackConstants.CONTEXT_CLICK
      else ->
        if (Build.VERSION.SDK_INT >= 34) HapticFeedbackConstants.SEGMENT_FREQUENT_TICK else HapticFeedbackConstants.CLOCK_TICK
    }
    activity.window.decorView.performHapticFeedback(effect)
    invoke.resolve()
  }

  /** O tema do app pode ser diferente do tema do sistema: as barras seguem o do app. */
  @Command
  fun appearance(invoke: Invoke) {
    val dark = invoke.parseArgs(AppearanceArgs::class.java).dark
    Appearance.save(activity, dark)
    Appearance.apply(activity, dark)
    invoke.resolve()
  }

  /**
   * Seletor de arquivos cujo acesso pode ser mantido depois que o app fecha. O do plugin
   * `dialog` usa ACTION_GET_CONTENT, que em documentos (músicas) só vale enquanto o app
   * vive: ao reabrir o projeto, o Android negava a leitura.
   */
  @Command
  fun pickDocuments(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(PickArgs::class.java)
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "*/*"
        putExtra(Intent.EXTRA_MIME_TYPES, args.mimes)
        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, args.multiple)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
      }
      startActivityForResult(invoke, intent, "documentsPicked")
    } catch (e: Exception) {
      invoke.reject(e.message ?: "não foi possível abrir o seletor de arquivos", e)
    }
  }

  /** Lista vazia: a pessoa voltou sem escolher. */
  @ActivityCallback
  fun documentsPicked(invoke: Invoke, result: ActivityResult) {
    val data = result.data.takeIf { result.resultCode == Activity.RESULT_OK }
    val uris = JSArray()
    val clip = data?.clipData
    if (clip != null) for (i in 0 until clip.itemCount) uris.put(clip.getItemAt(i).uri.toString())
    else data?.data?.let { uris.put(it.toString()) }
    invoke.resolve(JSObject().apply { put("uris", uris) })
  }

  /** Copia o arquivo pronto para a galeria (MediaStore, sem pedir permissão). */
  @Command
  fun saveToGallery(invoke: Invoke) {
    val args = invoke.parseArgs(GalleryArgs::class.java)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      invoke.reject("galeria indisponível nesta versão do Android")
      return
    }
    thread(name = "salvar-na-galeria") {
      try {
        val uri = copyToGallery(args)
        invoke.resolve(JSObject().apply { put("uri", uri.toString()) })
      } catch (e: Exception) {
        invoke.reject(e.message ?: "falha ao salvar na galeria", e)
      }
    }
  }

  @RequiresApi(Build.VERSION_CODES.Q)
  private fun copyToGallery(args: GalleryArgs): Uri {
    val volume = MediaStore.VOLUME_EXTERNAL_PRIMARY
    val (collection, folder) = when (args.kind) {
      "image" -> MediaStore.Images.Media.getContentUri(volume) to Environment.DIRECTORY_PICTURES
      "audio" -> MediaStore.Audio.Media.getContentUri(volume) to Environment.DIRECTORY_MUSIC
      else -> MediaStore.Video.Media.getContentUri(volume) to Environment.DIRECTORY_MOVIES
    }
    val resolver = activity.contentResolver
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, args.fileName)
      put(MediaStore.MediaColumns.MIME_TYPE, args.mime)
      put(MediaStore.MediaColumns.RELATIVE_PATH, "$folder/SusuEdition")
      // Só aparece na galeria depois de copiado por inteiro.
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val uri = resolver.insert(collection, values) ?: throw IOException("a galeria recusou o arquivo")
    try {
      val out = resolver.openOutputStream(uri, "w") ?: throw IOException("não foi possível gravar na galeria")
      out.use { target -> File(args.path).inputStream().use { it.copyTo(target, 1 shl 20) } }
      resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
      return uri
    } catch (e: Exception) {
      runCatching { resolver.delete(uri, null, null) }
      throw e
    }
  }

  /** Folha de compartilhamento do sistema, com leitura concedida só ao app escolhido. */
  @Command
  fun share(invoke: Invoke) {
    val args = invoke.parseArgs(ShareArgs::class.java)
    try {
      val uri = Uri.parse(args.uri)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = activity.contentResolver.getType(uri) ?: "*/*"
        putExtra(Intent.EXTRA_STREAM, uri)
        clipData = ClipData.newRawUri(null, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.startActivity(Intent.createChooser(send, args.title))
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject(e.message ?: "não foi possível compartilhar", e)
    }
  }

  /** Começa a proteger um trabalho longo: o sistema não congela o app fora da tela. */
  @Command
  fun taskStart(invoke: Invoke) {
    val args = invoke.parseArgs(TaskArgs::class.java)
    // Sem a permissão o serviço funciona igual, só que sem o aviso com o progresso.
    if (
      Build.VERSION.SDK_INT >= 33 &&
      activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) {
      activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 0)
    }
    try {
      ExportService.start(activity, args.title ?: "SusuEdition")
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject(e.message ?: "não foi possível continuar em segundo plano", e)
    }
  }

  @Command
  fun taskProgress(invoke: Invoke) {
    ExportService.progress(activity, invoke.parseArgs(TaskArgs::class.java).percent ?: 0)
    invoke.resolve()
  }

  /** Fim do trabalho. Se o app estiver fora da tela, avisa o resultado (`title`). */
  @Command
  fun taskEnd(invoke: Invoke) {
    val args = invoke.parseArgs(TaskArgs::class.java)
    ExportService.stop(activity)
    page?.release()
    if (page?.onScreen == false) args.title?.let { ExportService.notifyResult(activity, it, args.text) }
    invoke.resolve()
  }
}
