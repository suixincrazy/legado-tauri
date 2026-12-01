package com.suixincrazy.legado

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.content.pm.ActivityInfo
import android.util.Base64
import android.view.WindowManager
import android.view.ViewConfiguration
import androidx.core.view.WindowCompat
import androidx.core.content.FileProvider
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.Executors
import org.json.JSONObject
import java.io.File
import java.util.UUID

@InvokeArg
class JavaBridgeArgs { lateinit var payload: String }

@TauriPlugin
class JavaBridgePlugin(private val hostActivity: Activity) : Plugin(hostActivity) {
  private val engine = JavaBridgeEngine()
  private val executor = Executors.newSingleThreadExecutor()
  private val coverExecutor = Executors.newFixedThreadPool(3)
  private val localFolder = LocalFolder(hostActivity)
  private val folderExecutor = Executors.newSingleThreadExecutor()
  private var folderPending = false
  override fun onDestroy(activity: androidx.appcompat.app.AppCompatActivity) {
    localFolder.closeAll()
    folderExecutor.shutdownNow()
    coverExecutor.shutdownNow()
    super.onDestroy(activity)
  }
  private var qrPending = false
  @ActivityCallback
  fun localFolderResult(invoke: Invoke, result: ActivityResult) {
    folderPending = false
    val uri = result.data?.data
    if (result.resultCode != Activity.RESULT_OK || uri == null) { invoke.resolve(JSObject().put("json", "{\"directory\":null}")); return }
    folderExecutor.execute {
      try { invoke.resolve(JSObject().put("json", localFolder.select(uri).toString())) }
      catch (error: Throwable) { invoke.reject(localFolder.message(error)) }
    }
  }
  @ActivityCallback
  fun backupDirectoryResult(invoke: Invoke, result: ActivityResult) {
    val uri = result.data?.data
    if (result.resultCode != Activity.RESULT_OK || uri == null) { invoke.resolve(JSObject().put("json", "{\"value\":null}")); return }
    try {
      hostActivity.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
      invoke.resolve(JSObject().put("json", JSONObject().put("value", uri.toString()).toString()))
    } catch (error: Throwable) { invoke.reject(error.message ?: "备份目录授权失败") }
  }

  @ActivityCallback
  fun qrResult(invoke: Invoke, result: ActivityResult) {
    qrPending = false
    val value = if (result.resultCode == Activity.RESULT_OK) result.data?.getStringExtra("text") else null
    invoke.resolve(JSObject().put("json", JSONObject().put("value", value ?: JSONObject.NULL).toString()))
  }

  @Command
  fun execute(invoke: Invoke) {
    val args = invoke.parseArgs(JavaBridgeArgs::class.java)
    val request = JSONObject(args.payload)
    if (request.optString("operation") == "zipFileName") {
      folderExecutor.execute {
        try {
          val uri = android.net.Uri.parse(request.getString("uri"))
          require(uri.scheme == "content") { "请选择系统文件" }
          val name = hostActivity.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst() && !it.isNull(0)) it.getString(0) else null
          } ?: error("文件提供者未返回文件名")
          require(name.isNotEmpty() && name.length <= 1024 && name.none { it == '/' || it == '\\' || it.code < 32 || it.code == 127 }) { "ZIP 文件名无效" }
          invoke.resolve(JSObject().put("json", JSONObject().put("name", name).toString()))
        } catch (error: Throwable) { invoke.reject(error.message ?: "无法读取 ZIP 文件名") }
      }
      return
    }
    if (request.optString("operation") == "localFolder") {
      when (request.optString("action")) {
        "pick" -> hostActivity.runOnUiThread {
          if (folderPending) invoke.reject("目录选择窗口已经打开")
          else try {
            folderPending = true
            startActivityForResult(invoke, Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "localFolderResult")
          } catch (error: Throwable) { folderPending = false; invoke.reject(error.message ?: "无法选择目录") }
        }
        "cancel", "close", "closeFile" -> {
          try { invoke.resolve(JSObject().put("json", localFolder.control(request).toString())) }
          catch (error: Throwable) { invoke.reject(localFolder.message(error)) }
        }
        else -> try {
          val work = localFolder.begin(request)
          folderExecutor.execute {
            try { invoke.resolve(JSObject().put("json", localFolder.execute(request, work).toString())) }
            catch (error: Throwable) { invoke.reject(localFolder.message(error)) }
            finally { localFolder.finish(request) }
          }
        } catch (error: Throwable) { invoke.reject(error.message ?: "无法读取目录") }
      }
      return
    }
    if (request.optString("operation") == "coverNetwork") {
      try { invoke.resolve(JSObject().put("json", JSONObject().put("value", CoverImages.network(hostActivity)).toString())) }
      catch (error: Throwable) { invoke.reject(error.message ?: "Network state unavailable") }
      return
    }
    if (request.optString("operation") == "coverImage") {
      coverExecutor.execute {
        try { invoke.resolve(JSObject().put("json", CoverImages.load(hostActivity, request).toString())) }
        catch (error: Throwable) { invoke.reject(error.message ?: "Cover unavailable") }
      }
      return
    }
    if (request.optString("operation") == "backupDirectory") {
      if (request.optString("action") == "pick") {
        hostActivity.runOnUiThread {
          try { startActivityForResult(invoke, Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION), "backupDirectoryResult") }
          catch (error: Throwable) { invoke.reject(error.message ?: "无法选择备份目录") }
        }
      } else executor.execute {
        try { invoke.resolve(JSObject().put("json", BackupDirectory.execute(hostActivity, request).toString())) }
        catch (error: Throwable) { invoke.reject(error.message ?: "备份目录不可用") }
      }
      return
    }
    if (request.optString("operation") == "qrCancel") {
      hostActivity.runOnUiThread { QrScannerActivity.cancelActive() }
      invoke.resolve(JSObject().put("json", "{\"value\":null}")); return
    }
    if (request.optString("operation") == "qrScan") {
      hostActivity.runOnUiThread {
        if (qrPending) invoke.reject("扫描窗口已经打开")
        else try {
          qrPending = true
          startActivityForResult(invoke, Intent(hostActivity, QrScannerActivity::class.java), "qrResult")
        } catch (error: Exception) { qrPending = false; invoke.reject(error.message ?: "无法打开扫描窗口") }
      }
      return
    }
    if (request.optString("operation") == "share") {
      hostActivity.runOnUiThread {
        try {
          val title = request.optString("title", "分享")
          val intent = Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_SUBJECT, title)
          if (request.has("name")) {
            val name = request.getString("name")
            require(name.isNotBlank() && name != "." && name != ".." && !name.contains('/') && !name.contains('\\')) { "Invalid share filename" }
            val cache = File(hostActivity.cacheDir, "legado-share").apply { mkdirs() }
            cache.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 86400000L }?.forEach { it.deleteRecursively() }
            val directory = File(cache, UUID.randomUUID().toString()).apply { mkdirs() }
            val file = File(directory, name).apply {
              if (request.has("base64")) writeBytes(Base64.decode(request.getString("base64"), Base64.DEFAULT))
              else writeText(request.optString("text"), Charsets.UTF_8)
            }
            val uri = FileProvider.getUriForFile(hostActivity, hostActivity.packageName + ".fileprovider", file)
            intent.type = request.optString("mime", "text/plain")
            intent.putExtra(Intent.EXTRA_STREAM, uri)
            intent.clipData = ClipData.newRawUri(name, uri)
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          } else {
            intent.type = "text/plain"
            intent.putExtra(Intent.EXTRA_TEXT, request.optString("text"))
          }
          hostActivity.startActivity(Intent.createChooser(intent, title))
          invoke.resolve(JSObject().put("json", "{\"value\":true}"))
        } catch (error: Throwable) { invoke.reject(error.message ?: "Share failed") }
      }
      return
    }
    if (request.optString("operation") == "clipboard") {
      hostActivity.runOnUiThread {
        try {
          val clipboard = hostActivity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
          val value = when (request.optString("action")) {
            "read" -> clipboard.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(hostActivity)?.toString() ?: ""
            "write" -> { clipboard.setPrimaryClip(ClipData.newPlainText("阅读", request.optString("text"))); "" }
            else -> throw IllegalArgumentException("Invalid clipboard action")
          }
          invoke.resolve(JSObject().put("json", JSONObject().put("value", value).toString()))
        } catch (error: Throwable) { invoke.reject(error.message ?: "Clipboard failed") }
      }
      return
    }
    if (request.optString("operation") == "readAloud") {
      hostActivity.runOnUiThread {
        try { invoke.resolve(JSObject().put("json", ReadAloudService.command(hostActivity, request).toString())) }
        catch (error: Throwable) { invoke.reject(error.message ?: "Read aloud failed") }
      }
      return
    }
    if (request.optString("operation") == "readerScreen") {
      hostActivity.runOnUiThread {
        if (request.optBoolean("keepScreenOn")) hostActivity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else hostActivity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val attributes = hostActivity.window.attributes
        attributes.screenBrightness = request.optDouble("brightness", -1.0).toFloat()
        hostActivity.window.attributes = attributes
        hostActivity.requestedOrientation = when (request.optString("orientation")) {
          "portrait" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
          "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
          else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
        val touchSlop = ViewConfiguration.get(hostActivity).scaledTouchSlop
        invoke.resolve(JSObject().put("json", JSONObject().put("touchSlop", touchSlop).toString()))
      }
      return
    }
    if (request.optString("operation") == "welcome") {
      request.optJSONObject("preferences")?.let { hostActivity.getSharedPreferences("legado_ui", Activity.MODE_PRIVATE).edit().putString("welcome", it.toString()).apply() }
      if (request.optBoolean("ready")) hostActivity.runOnUiThread { (hostActivity as? MainActivity)?.dismissWelcome() }
      invoke.resolve(JSObject().put("json", "{}"))
      return
    }
    if (request.optString("operation") == "systemUi") {
      hostActivity.runOnUiThread {
        val dark = request.optBoolean("dark")
        @Suppress("DEPRECATION")
        hostActivity.window.statusBarColor = Color.parseColor(request.optString("primaryColor", if (dark) "#546e7a" else "#795548"))
        @Suppress("DEPRECATION")
        hostActivity.window.navigationBarColor = Color.parseColor(request.optString("bottomBackground", if (dark) "#303030" else "#eeeeee"))
        val controller = WindowCompat.getInsetsController(hostActivity.window, hostActivity.window.decorView)
        controller.isAppearanceLightStatusBars = request.optBoolean("lightStatusBar")
        controller.isAppearanceLightNavigationBars = !dark
        invoke.resolve(JSObject().put("json", "{}"))
      }
      return
    }
    if (request.optString("operation") == "browser") {
      hostActivity.runOnUiThread {
        try { SourceBrowser(hostActivity).open(request) { response -> invoke.resolve(JSObject().put("json", response.toString())) } }
        catch (error: Throwable) { invoke.reject(error.message ?: "Source browser failed") }
      }
      return
    }
    executor.execute {
      try { invoke.resolve(JSObject().put("json", engine.execute(request).toString())) }
      catch (error: Throwable) { invoke.reject(error.message ?: "Java source call failed") }
    }
  }
}
