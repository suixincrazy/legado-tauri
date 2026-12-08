package com.suixincrazy.legado

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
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
  private val handler = Handler(Looper.getMainLooper())
  private val client = OkHttpClient.Builder().callTimeout(30, TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false).build()
  private val temporary = File(context.cacheDir, "http-read-aloud").also { directory -> directory.mkdirs(); directory.listFiles()?.filter { it.isFile && it.name.startsWith("speech-") }?.forEach { it.delete() } }
  private var call: Call? = null
  private var player: MediaPlayer? = null
  private var file: File? = null
  private var generation = 0
  private var prepared = false
  val retained: Boolean get() = player != null && prepared
  val seconds: Double get() = try { (player?.currentPosition ?: 0) / 1000.0 } catch (_: Exception) { 0.0 }
  fun start(value: JSONObject) {
    stop(); val token = generation
    try {
      require(!value.has("credentialsExpireAt") || System.currentTimeMillis() < value.getLong("credentialsExpireAt")) { "HTTP 朗读登录 Cookie 已过期，请重新登录并播放" }
      val headers = value.optJSONObject("headers") ?: JSONObject()
      val method = value.optString("method", "GET")
      require(method == "GET" || method == "POST") { "HTTP 朗读只支持 GET/POST" }
      val builder = Request.Builder().url(value.getString("url"))
      require(builder.build().url.username.isEmpty() && builder.build().url.password.isEmpty()) { "HTTP 朗读 URL 无效" }
      headers.keys().forEach { builder.header(it, headers.getString(it)) }
      if (method == "POST") builder.post(value.optString("body").toRequestBody(headers.optString("content-type").toMediaTypeOrNull()))
      val request = client.newCall(builder.build()); call = request
      request.enqueue(object : Callback {
        override fun onFailure(call: Call, error: IOException) { handler.post { if (token == generation && !call.isCanceled()) { stop(); failed("HTTP 朗读请求失败：${error.message}") } } }
        override fun onResponse(call: Call, response: Response) {
          var output: File? = null
          try {
            response.use {
              require(it.isSuccessful) { "HTTP 朗读请求失败：${it.code}" }
              val mime = it.header("Content-Type", "")!!.substringBefore(';').trim().lowercase()
              val expected = value.optString("contentType")
              require(mime.startsWith("audio/") || mime == "application/octet-stream") { "HTTP 朗读返回的不是音频" }
              require(expected.isBlank() || (if (expected == "audio/.*" || expected == "audio/*") mime.startsWith("audio/") else mime == expected)) { "HTTP 朗读响应类型与规则不符" }
              val body = it.body ?: throw IOException("HTTP 朗读返回空音频")
              require(body.contentLength() <= 8 * 1024 * 1024) { "HTTP 朗读音频超过 8 MiB" }
              val target = File.createTempFile("speech-", ".audio", temporary); output = target
              var size = 0
              body.byteStream().use { input -> target.outputStream().use { stream ->
                val buffer = ByteArray(16384)
                while (true) {
                  if (call.isCanceled()) throw IOException("cancelled")
                  val count = input.read(buffer); if (count < 0) break
                  size += count; require(size <= 8 * 1024 * 1024) { "HTTP 朗读音频超过 8 MiB" }; stream.write(buffer, 0, count)
                }
              } }
              require(size > 0) { "HTTP 朗读返回空音频" }
            }
            val downloaded = output!!
            handler.post {
              if (token != generation || call.isCanceled()) { downloaded.delete(); return@post }
              this@HttpSpeechAudio.call = null; file = downloaded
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
          } catch (error: Exception) {
            output?.delete()
            handler.post { if (token == generation && !call.isCanceled()) { stop(); failed(error.message ?: "HTTP 朗读失败") } }
          }
        }
      })
    } catch (error: Exception) { stop(); failed(error.message ?: "HTTP 朗读请求无效") }
  }
  fun pause() { if (call != null || !prepared) stop() else try { player?.pause() } catch (_: Exception) { stop() } }
  fun resume() { try { player?.start(); if (player != null) playing() } catch (error: Exception) { stop(); failed("HTTP 朗读播放失败：${error.message}") } }
  fun stop() { generation++; call?.cancel(); call = null; player?.release(); player = null; prepared = false; file?.delete(); file = null }
}
