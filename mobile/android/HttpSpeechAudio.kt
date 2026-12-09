package com.suixincrazy.legado

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import java.io.ByteArrayOutputStream
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

class HttpSpeechAudio(private val context: Context, private val playing: () -> Unit, private val ended: () -> Unit, private val failed: (String) -> Unit) {
  private data class Window(val until: Long, val count: Int, val interval: Int, var used: Int)
  private companion object { val windows = mutableMapOf<String, Window>() }
  private fun admit(limit: JSONObject): Long {
    val key = limit.getString("key"); val count = limit.getInt("count"); val interval = limit.getInt("interval")
    require(count > 0 && interval > 0) { "HTTP 朗读请求限流无效" }
    val now = SystemClock.elapsedRealtime()
    windows.entries.removeAll { it.value.until <= now }
    val row = windows[key]
    if (row == null || row.count != count || row.interval != interval) { windows[key] = Window(now + interval, count, interval, 1); return 0 }
    if (row.used < count) { row.used++; return 0 }
    return row.until - now
  }
  private val handler = Handler(Looper.getMainLooper())
  // OkHttp 4 can replay a 503 with Retry-After: 0 or a coalesced 421 internally.
  // Leave these decisions to the rule and restore the wire status before validation.
  private class WireStatus(var code: Int = 0)
  private val client = OkHttpClient.Builder().callTimeout(30, TimeUnit.SECONDS).retryOnConnectionFailure(false)
    .followRedirects(false).followSslRedirects(false).addNetworkInterceptor { chain ->
      val response = chain.proceed(chain.request())
      if (response.code == 503 || response.code == 421) {
        checkNotNull(chain.request().tag(WireStatus::class.java)).code = response.code
        response.newBuilder().code(502).build()
      } else response
    }.build()
  private val temporary = File(context.cacheDir, "http-read-aloud").also { directory -> directory.mkdirs(); directory.listFiles()?.filter { it.isFile && it.name.startsWith("speech-") }?.forEach { it.delete() } }
  private var call: Call? = null
  private var player: MediaPlayer? = null
  private var file: File? = null
  private var generation = 0
  private var prepared = false
  private var pendingWait: Runnable? = null
  private var transferTimeout: Runnable? = null
  private var gapUntil = 0L
  private var remainingGap = 0L
  var waitingFor = ""
    private set
  var needsRequest = false
    private set
  var response: JSONObject? = null
    private set
  private var responseFinish: ((String?) -> Unit)? = null
  fun acceptResponse(error: String? = null) { responseFinish?.invoke(error) }
  val retained: Boolean get() = player != null && prepared
  val seconds: Double get() = try { (player?.currentPosition ?: 0) / 1000.0 } catch (_: Exception) { 0.0 }
  fun start(value: JSONObject, gap: Long = remainingGap) {
    stop(); val token = generation
    fun schedule(ms: Long, block: () -> Unit) {
      val work = Runnable { if (token == generation) { pendingWait = null; block() } }
      pendingWait = work; handler.postDelayed(work, ms)
    }
    fun requestWhenReady() {
      gapUntil = 0
      if (value.optBoolean("deferred")) { waitingFor = ""; needsRequest = true; return }
      val delay = try { value.optJSONObject("rateLimit")?.let { admit(it) } ?: 0L }
        catch (error: Exception) { stop(); failed(error.message ?: "HTTP 朗读请求限流无效"); return }
      if (delay > 0) { waitingFor = "rate"; schedule(delay, ::requestWhenReady); return }
      waitingFor = ""; fetch(value, token)
    }
    if (gap > 0) { waitingFor = "paragraph"; gapUntil = SystemClock.elapsedRealtime() + gap; schedule(gap, ::requestWhenReady) }
    else requestWhenReady()
  }
  private fun fetch(value: JSONObject, token: Int) {
    try {
      val headers = value.optJSONObject("headers") ?: JSONObject()
      val method = value.optString("method", "GET")
      require(method == "GET" || method == "POST") { "HTTP 朗读只支持 GET/POST" }
      val builder = Request.Builder().url(value.getString("url"))
      headers.keys().forEach { builder.header(it, headers.getString(it)) }
      if (method == "POST") builder.post(value.optString("body").toRequestBody(headers.optString("content-type").toMediaTypeOrNull()))
      val rawRetry = value.opt("retry")
      require(rawRetry == null || rawRetry is Number && rawRetry.toDouble().isFinite() && rawRetry.toDouble() == kotlin.math.floor(rawRetry.toDouble()) && rawRetry.toDouble() >= -9007199254740991.0 && rawRetry.toDouble() <= 3) { "HTTP 朗读 retry 必须为整数且最多 3 次" }
      var remaining = if (rawRetry is Number) maxOf(0.0, rawRetry.toDouble()).toInt() else 0
      var received = 0
      val wireStatus = WireStatus()
      val preparedRequest = builder.tag(WireStatus::class.java, wireStatus).build()
      require(preparedRequest.url.username.isEmpty() && preparedRequest.url.password.isEmpty()) { "HTTP 朗读 URL 无效" }
      val deadline = SystemClock.elapsedRealtime() + 30000
      val timeout = Runnable { if (token == generation) { stop(); failed("HTTP 朗读请求超过 30 秒") } }
      transferTimeout = timeout; handler.postDelayed(timeout, 30000)
      fun enqueue() {
        if (token != generation) return
        val left = deadline - SystemClock.elapsedRealtime()
        if (left <= 0) { stop(); failed("HTTP 朗读请求超过 30 秒"); return }
        if (value.has("credentialsExpireAt") && System.currentTimeMillis() >= value.getLong("credentialsExpireAt")) { stop(); failed("HTTP 朗读登录 Cookie 已过期，请重新登录并播放"); return }
        wireStatus.code = 0
        val request = client.newCall(preparedRequest); request.timeout().timeout(left, TimeUnit.MILLISECONDS); call = request
        request.enqueue(object : Callback {
          override fun onFailure(call: Call, error: IOException) { handler.post { if (token == generation && !call.isCanceled()) { stop(); failed("HTTP 朗读请求失败：${error.message}") } } }
          override fun onResponse(call: Call, wire: Response) {
            val response = if (wireStatus.code == 0) wire else wire.newBuilder().code(wireStatus.code).build()
            var output: File? = null
            try {
              val again = !response.isSuccessful && response.code !in 300..399 && remaining > 0
              if (again) {
                response.use {
                  val body = it.body ?: throw IOException("HTTP 朗读返回空响应")
                  require(body.contentLength() <= 8 * 1024 * 1024 - received) { "HTTP 朗读音频超过 8 MiB" }
                  body.byteStream().use { input ->
                    val buffer = ByteArray(16384)
                    while (true) {
                      if (call.isCanceled()) throw IOException("cancelled")
                      val count = input.read(buffer); if (count < 0) break
                      received += count; require(received <= 8 * 1024 * 1024) { "HTTP 朗读音频超过 8 MiB" }
                    }
                  }
                }
                handler.post { if (token == generation && !call.isCanceled()) { remaining--; enqueue() } }
                return
              }
              val checking = value.optBoolean("responseCheck")
              var playbackError: String? = null
              val metadata = JSONObject()
              response.use {
                val mime = it.header("Content-Type", "")!!.substringBefore(';').trim().lowercase()
                val expected = value.optString("contentType")
                playbackError = when {
                  !it.isSuccessful -> "HTTP 朗读请求失败：${it.code}"
                  !mime.startsWith("audio/") && mime != "application/octet-stream" -> "HTTP 朗读返回的不是音频"
                  expected.isNotBlank() && !(if (expected == "audio/.*" || expected == "audio/*") mime.startsWith("audio/") else mime == expected) -> "HTTP 朗读响应类型与规则不符"
                  else -> null
                }
                if (!checking) require(playbackError == null) { playbackError!! }
                val body = it.body ?: throw IOException("HTTP 朗读返回空音频")
                require(body.contentLength() <= 8 * 1024 * 1024 - received) { "HTTP 朗读音频超过 8 MiB" }
                val target = File.createTempFile("speech-", ".audio", temporary); output = target
                val preview = ByteArrayOutputStream(); var size = 0
                body.byteStream().use { input -> target.outputStream().use { stream ->
                  val buffer = ByteArray(16384)
                  while (true) {
                    if (call.isCanceled()) throw IOException("cancelled")
                    val count = input.read(buffer); if (count < 0) break
                    size += count; received += count; require(received <= 8 * 1024 * 1024) { "HTTP 朗读音频超过 8 MiB" }; stream.write(buffer, 0, count)
                    if (checking && preview.size() < 65536) preview.write(buffer, 0, minOf(count, 65536 - preview.size()))
                  }
                } }
                if (size == 0 && playbackError == null) playbackError = "HTTP 朗读返回空音频"
                if (checking) {
                  val responseHeaders = JSONObject()
                  it.headers.names().forEach { name -> responseHeaders.put(name.lowercase(), it.headers.values(name).joinToString(", ")) }
                  metadata.put("url", it.request.url.toString()).put("status", it.code).put("headers", responseHeaders)
                    .put("size", size).put("bodyBase64", Base64.encodeToString(preview.toByteArray(), Base64.NO_WRAP))
                }
              }
              val downloaded = output!!
              handler.post {
                if (token != generation || call.isCanceled()) { downloaded.delete(); return@post }
                this@HttpSpeechAudio.call = null; transferTimeout?.let { handler.removeCallbacks(it) }; transferTimeout = null; file = downloaded
                if (checking) {
                  this@HttpSpeechAudio.response = metadata
                  val timeout = Runnable { acceptResponse("HTTP 音频响应检查超过 30 秒，请重试") }
                  responseFinish = { error ->
                    handler.removeCallbacks(timeout); pendingWait = null; this@HttpSpeechAudio.response = null; responseFinish = null
                    if (token == generation) {
                      val message = error ?: playbackError
                      if (message != null) { stop(); failed(message) } else startPlayer(downloaded, token)
                    }
                  }
                  pendingWait = timeout; handler.postDelayed(timeout, 30000)
                } else if (playbackError != null) { stop(); failed(playbackError!!) }
                else startPlayer(downloaded, token)
              }
            } catch (error: Exception) {
              output?.delete()
              handler.post { if (token == generation && !call.isCanceled()) { stop(); failed(error.message ?: "HTTP 朗读失败") } }
            }
          }
        })
      }
      enqueue()
    } catch (error: Exception) { stop(); failed(error.message ?: "HTTP 朗读请求无效") }
  }
  private fun startPlayer(downloaded: File, token: Int) {
    try {
      val audio = MediaPlayer(); player = audio
      audio.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
      audio.setDataSource(downloaded.absolutePath)
      audio.setOnPreparedListener { if (token == generation) { prepared = true; it.start(); playing() } }
      audio.setOnCompletionListener { if (token == generation) { stop(); ended() } }
      audio.setOnErrorListener { _, _, _ -> if (token == generation) { stop(); failed("HTTP 朗读音频无法解码或播放") }; true }
      audio.prepareAsync()
    } catch (error: Exception) { stop(); failed("HTTP 朗读播放失败：${error.message}") }
  }
  fun pause() {
    if (gapUntil != 0L) { val left = maxOf(0L, gapUntil - SystemClock.elapsedRealtime()); stop(); remainingGap = left; return }
    if (remainingGap > 0) return
    if (call != null || !prepared) stop() else try { player?.pause() } catch (_: Exception) { stop() }
  }
  fun resume() { try { player?.start(); if (player != null) playing() } catch (error: Exception) { stop(); failed("HTTP 朗读播放失败：${error.message}") } }
  fun stop() { generation++; transferTimeout?.let { handler.removeCallbacks(it) }; transferTimeout = null; responseFinish = null; response = null; pendingWait?.let { handler.removeCallbacks(it) }; pendingWait = null; gapUntil = 0; remainingGap = 0; waitingFor = ""; needsRequest = false; call?.cancel(); call = null; player?.release(); player = null; prepared = false; file?.delete(); file = null }
}
