package com.suixincrazy.legado

import android.content.Context
import android.net.Uri
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.os.Bundle
import android.provider.DocumentsContract
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.InputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class LocalFolder(private val context: Context) {
  fun message(error: Throwable): String = when (error) {
    is SecurityException -> "目录访问权限已失效，请重新选择目录"
    is java.io.FileNotFoundException -> "文件或目录不存在，请重新扫描或选择目录"
    is android.os.OperationCanceledException -> "读取已取消"
    else -> error.message ?: "目录不可用，请重新授权"
  }
  private val resolver = context.contentResolver
  private data class Session(val root: Uri, val files: ConcurrentHashMap<String, OpenFile> = ConcurrentHashMap(), @Volatile var closed: Boolean = false)
  private data class Node(val id: String, val name: String, val directory: Boolean, val size: Long, val modified: Long)
  private data class OpenFile(val input: InputStream, val node: Node)
  class Request(val directory: String) {
    val signal = CancellationSignal()
    @Volatile var input: InputStream? = null
    fun cancel() { signal.cancel(); try { input?.close() } catch (_: Exception) {} }
  }
  private val sessions = ConcurrentHashMap<String, Session>()
  private val requests = ConcurrentHashMap<String, Request>()
  private val columns = arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED)
  private val limit = 50L * 1024 * 1024

  fun select(root: Uri): JSONObject {
    require(DocumentsContract.isTreeUri(root)) { "请选择目录" }
    val node = stat(root, DocumentsContract.getTreeDocumentId(root), CancellationSignal())
    require(node.directory) { "请选择目录" }
    val id = UUID.randomUUID().toString()
    sessions[id] = Session(root)
    return JSONObject().put("directory", id).put("name", node.name)
  }
  fun begin(request: JSONObject): Request {
    val id = request.getString("requestId")
    require(id.length in 1..100) { "无效的读取请求" }
    val work = Request(request.getString("directory"))
    require(requests.putIfAbsent(id, work) == null) { "重复的读取请求" }
    return work
  }
  fun finish(request: JSONObject) { requests.remove(request.optString("requestId")) }
  fun control(request: JSONObject): JSONObject {
    val directory = request.getString("directory")
    when (request.getString("action")) {
      "cancel" -> requests[request.optString("requestId")]?.takeIf { it.directory == directory }?.cancel()
      "closeFile" -> sessions[directory]?.files?.remove(request.optString("file"))?.input?.close()
      "close" -> close(directory)
    }
    return JSONObject()
  }
  private fun close(id: String) {
    val session = sessions.remove(id) ?: return
    synchronized(session) {
      session.closed = true
      requests.values.filter { it.directory == id }.forEach { it.cancel() }
      session.files.values.forEach { try { it.input.close() } catch (_: Exception) {} }
      session.files.clear()
    }
  }
  fun closeAll() { sessions.keys.toList().forEach { close(it) } }
  private fun name(value: String): String {
    require(value.isNotEmpty() && value != "." && value != ".." && value.none { it == '/' || it == '\\' || it.code < 32 || it.code == 127 }) { "无效的目录名称" }
    return value
  }
  private fun path(request: JSONObject): List<String> {
    val value = request.getJSONArray("path")
    require(value.length() <= 64) { "目录层级过深" }
    return (0 until value.length()).map { name(value.getString(it)) }
  }
  private fun query(uri: Uri, signal: CancellationSignal): List<Node> {
    signal.throwIfCanceled()
    val result = ArrayList<Node>()
    resolver.query(uri, columns, null, null, null, signal)?.use { cursor ->
      while (cursor.moveToNext()) {
        signal.throwIfCanceled()
        require(result.size < 10000) { "目录超过 10000 项，请选择较小的目录" }
        val directory = cursor.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR
        require(directory || !cursor.isNull(3)) { "文件提供者未返回文件大小" }
        val size = if (directory) 0L else cursor.getLong(3)
        val modified = if (cursor.isNull(4)) 0L else cursor.getLong(4)
        require(size >= 0 && modified >= 0) { "文件信息无效" }
        result.add(Node(cursor.getString(0), name(cursor.getString(1)), directory, size, modified))
      }
    } ?: throw IllegalStateException("无法读取目录，请重新授权")
    return result
  }
  private fun stat(root: Uri, id: String, signal: CancellationSignal): Node =
    query(DocumentsContract.buildDocumentUriUsingTree(root, id), signal).singleOrNull() ?: throw IllegalStateException("文件不存在或授权已失效")
  private fun children(root: Uri, id: String, signal: CancellationSignal): List<Node> {
    val nodes = query(DocumentsContract.buildChildDocumentsUriUsingTree(root, id), signal)
    require(nodes.map { it.name }.toSet().size == nodes.size && nodes.map { it.id }.toSet().size == nodes.size) { "目录包含重复名称或重复引用" }
    val rootId = DocumentsContract.getTreeDocumentId(root)
    val rootDocument = DocumentsContract.buildDocumentUriUsingTree(root, rootId)
    for (node in nodes) {
      signal.throwIfCanceled()
      val request = Bundle().apply {
        putParcelable("uri", rootDocument)
        putParcelable("android.content.extra.TARGET_URI", DocumentsContract.buildDocumentUriUsingTree(root, node.id))
      }
      // The provider contract predates the API 29 ContentResolver convenience method.
      val reply = resolver.call(root, "android:isChildDocument", null, request)
      require(node.id != rootId && reply?.getBoolean("result") == true) { "文件提供者无法确认所选目录范围" }
    }
    return nodes
  }
  private fun resolve(session: Session, path: List<String>, signal: CancellationSignal): Pair<Node, Set<String>> {
    check(!session.closed) { "目录已关闭，请重新选择" }
    var node = stat(session.root, DocumentsContract.getTreeDocumentId(session.root), signal)
    val seen = mutableSetOf(node.id)
    for (part in path) {
      require(node.directory) { "路径不是目录" }
      node = children(session.root, node.id, signal).singleOrNull { it.name == part } ?: throw IllegalStateException("文件不存在，请刷新后重试")
      require(seen.add(node.id)) { "目录包含循环引用，已停止读取" }
    }
    return node to seen
  }
  fun execute(request: JSONObject, work: Request): JSONObject {
    val session = sessions[work.directory] ?: throw IllegalStateException("目录授权已结束，请重新选择")
    work.signal.throwIfCanceled()
    check(!session.closed) { "目录已关闭" }
    when (request.getString("action")) {
      "list" -> {
        val parts = path(request)
        val (parent, seen) = resolve(session, parts, work.signal)
        require(parent.directory) { "路径不是目录" }
        val result = JSONArray()
        for (node in children(session.root, parent.id, work.signal)) {
          require(!seen.contains(node.id)) { "目录包含循环引用，已停止读取" }
          result.put(JSONObject().put("path", JSONArray(parts + node.name)).put("name", node.name).put("directory", node.directory).put("size", node.size).put("modified", node.modified))
        }
        work.signal.throwIfCanceled()
        return JSONObject().put("entries", result)
      }
      "open" -> {
        val (node, _) = resolve(session, path(request), work.signal)
        require(!node.directory && node.name.matches(Regex(".*\\.(txt|epub)$", RegexOption.IGNORE_CASE))) { "仅支持 TXT 和文字 EPUB" }
        require(node.size <= limit) { "单本文件请小于 50 MB" }
        require(node.size == request.getLong("size") && node.modified == request.getLong("modified")) { "文件已变化，请刷新后重试" }
        val descriptor = resolver.openFileDescriptor(DocumentsContract.buildDocumentUriUsingTree(session.root, node.id), "r", work.signal) ?: throw IllegalStateException("文件无法打开")
        val input = ParcelFileDescriptor.AutoCloseInputStream(descriptor)
        work.input = input
        try {
          work.signal.throwIfCanceled()
          require(!session.closed) { "目录已关闭" }
          val id = UUID.randomUUID().toString()
          synchronized(session) {
            check(!session.closed) { "目录已关闭" }
            session.files[id] = OpenFile(input, node)
          }
          return JSONObject().put("file", id).put("size", node.size)
        } catch (error: Throwable) { input.close(); throw error }
      }
      "read" -> {
        val file = session.files[request.getString("file")] ?: throw IllegalStateException("文件读取已关闭")
        work.input = file.input
        work.signal.throwIfCanceled()
        val bytes = ByteArray(256 * 1024)
        val count = file.input.read(bytes)
        work.signal.throwIfCanceled()
        if (count < 0) {
          val current = stat(session.root, file.node.id, work.signal)
          require(current.size == file.node.size && current.modified == file.node.modified) { "文件在读取期间变化，请刷新后重试" }
        }
        return JSONObject().put("base64", if (count <= 0) "" else Base64.encodeToString(bytes, 0, count, Base64.NO_WRAP))
      }
      else -> throw IllegalArgumentException("未知的本地目录操作")
    }
  }
}
