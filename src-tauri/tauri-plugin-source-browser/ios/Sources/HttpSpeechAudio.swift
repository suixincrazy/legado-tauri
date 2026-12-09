import AVFoundation
import Foundation

final class HttpSpeechAudio: NSObject, URLSessionDataDelegate, AVAudioPlayerDelegate {
  private struct Window { let until: TimeInterval, count: Int, interval: Int; var used: Int }
  private static var windows = [String: Window]()
  private var pendingWait: DispatchWorkItem?, generation = 0
  private var gapUntil: TimeInterval = 0, remainingGap = 0
  private(set) var waitingFor = ""
  private(set) var needsRequest = false
  private var nowMs: TimeInterval { ProcessInfo.processInfo.systemUptime * 1000 }
  private func admit(_ key: String, _ count: Int, _ interval: Int) -> Int {
    let now = nowMs
    Self.windows = Self.windows.filter { $0.value.until > now }
    guard var row = Self.windows[key], row.count == count, row.interval == interval else {
      Self.windows[key] = Window(until: now + Double(interval), count: count, interval: interval, used: 1); return 0
    }
    if row.used < count { row.used += 1; Self.windows[key] = row; return 0 }
    return Int(ceil(row.until - now))
  }
  private var session: URLSession?, task: URLSessionDataTask?, player: AVAudioPlayer?
  private var preparedRequest: URLRequest?, transferTimeout: DispatchWorkItem?
  private var retriesRemaining = 0, received = 0
  private var retryResponse = false, transferDeadline: Double = 0, credentialsExpireAt: Double?
  private var bytes = Data(), expected = "", responseError: String?
  private var checkResponse = false, responseStatus = 0, responseURL = "", responseHeaders = [String: String](), playbackError: String?
  private(set) var response: [String: Any]?
  private let playing: () -> Void, ended: () -> Void, failed: (String) -> Void
  var retained: Bool { player != nil }
  var seconds: Double { player?.currentTime ?? 0 }
  init(playing: @escaping () -> Void, ended: @escaping () -> Void, failed: @escaping (String) -> Void) {
    self.playing = playing; self.ended = ended; self.failed = failed
    super.init()
  }
  func start(_ value: [String: Any], gap: Int? = nil) {
    let delay = gap ?? remainingGap
    stop()
    if delay > 0 {
      waitingFor = "paragraph"; gapUntil = nowMs + Double(delay)
      schedule(delay) { [weak self] in self?.requestWhenReady(value) }
    } else { requestWhenReady(value) }
  }
  private func schedule(_ delay: Int, _ action: @escaping () -> Void) {
    let token = generation
    let work = DispatchWorkItem { [weak self] in
      guard let self = self, self.generation == token else { return }; self.pendingWait = nil; action()
    }
    pendingWait = work; DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(delay), execute: work)
  }
  private func requestWhenReady(_ value: [String: Any]) {
    gapUntil = 0
    if value["deferred"] as? Bool == true { waitingFor = ""; needsRequest = true; return }
    if let limit = value["rateLimit"] as? [String: Any] {
      guard let key = limit["key"] as? String, let count = limit["count"] as? Int, let interval = limit["interval"] as? Int, count > 0, interval > 0, interval <= Int(Int32.max) else { stop(); failed("HTTP 朗读请求限流无效"); return }
      let delay = admit(key, count, interval)
      if delay > 0 { waitingFor = "rate"; schedule(delay) { [weak self] in self?.requestWhenReady(value) }; return }
    }
    waitingFor = ""
    if let expires = value["credentialsExpireAt"] as? Double, Date().timeIntervalSince1970 * 1000 >= expires { failed("HTTP 朗读登录 Cookie 已过期，请重新登录并播放"); return }
    guard let text = value["url"] as? String, let url = URL(string: text), ["http", "https"].contains(url.scheme?.lowercased() ?? ""), url.user == nil, url.password == nil else { failed("HTTP 朗读 URL 无效"); return }
    var request = URLRequest(url: url, timeoutInterval: 30)
    request.httpMethod = value["method"] as? String ?? "GET"
    guard ["GET", "POST"].contains(request.httpMethod ?? "") else { failed("HTTP 朗读只支持 GET/POST"); return }
    request.allHTTPHeaderFields = value["headers"] as? [String: String] ?? [:]
    if let body = value["body"] as? String { request.httpBody = body.data(using: .utf8) }
    if let raw = value["retry"] {
      guard let number = raw as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(), number.doubleValue.isFinite, number.doubleValue.rounded(.towardZero) == number.doubleValue, number.doubleValue >= -9007199254740991, number.doubleValue <= 3 else { failed("HTTP 朗读 retry 必须为整数且最多 3 次"); return }
      retriesRemaining = Int(max(0, number.doubleValue))
    }
    credentialsExpireAt = value["credentialsExpireAt"] as? Double
    preparedRequest = request; transferDeadline = nowMs + 30000
    let token = generation
    let timeout = DispatchWorkItem { [weak self] in
      guard let self = self, self.generation == token else { return }; self.stop(); self.failed("HTTP 朗读请求超过 30 秒")
    }
    transferTimeout = timeout; DispatchQueue.main.asyncAfter(deadline: .now() + 30, execute: timeout)
    expected = value["contentType"] as? String ?? ""
    checkResponse = value["responseCheck"] as? Bool == true
    let config = URLSessionConfiguration.ephemeral
    config.httpCookieStorage = nil; config.httpShouldSetCookies = false; config.urlCredentialStorage = nil; config.urlCache = nil
    config.timeoutIntervalForRequest = 30; config.timeoutIntervalForResource = 30
    let session = URLSession(configuration: config, delegate: self, delegateQueue: .main)
    self.session = session; sendRequest()
  }
  private func sendRequest() {
    guard let session = session, var request = preparedRequest else { return }
    let left = transferDeadline - nowMs
    guard left > 0 else { stop(); failed("HTTP 朗读请求超过 30 秒"); return }
    if let expires = credentialsExpireAt, Date().timeIntervalSince1970 * 1000 >= expires { stop(); failed("HTTP 朗读登录 Cookie 已过期，请重新登录并播放"); return }
    request.timeoutInterval = left / 1000
    retryResponse = false
    let task = session.dataTask(with: request); self.task = task; task.resume()
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    if task === self.task { responseError = "HTTP 朗读暂不支持重定向" }
    completionHandler(nil)
  }
  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
    guard dataTask === task else { completionHandler(.cancel); return }
    let http = response as? HTTPURLResponse, mime = (http?.value(forHTTPHeaderField: "Content-Type") ?? "").components(separatedBy: ";")[0].trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    responseStatus = http?.statusCode ?? 0; responseURL = response.url?.absoluteString ?? ""
    responseHeaders = [:]
    for (key, value) in http?.allHeaderFields ?? [:] { responseHeaders[String(describing: key).lowercased()] = String(describing: value) }
    retryResponse = !(200..<400).contains(responseStatus) && retriesRemaining > 0
    if retryResponse {
      if response.expectedContentLength > Int64(8 * 1024 * 1024 - received) { responseError = "HTTP 朗读音频超过 8 MiB" }
      completionHandler(responseError == nil ? .allow : .cancel); return
    }
    if !(200..<300).contains(responseStatus) { playbackError = "HTTP 朗读请求失败：\(responseStatus)" }
    else if !mime.hasPrefix("audio/") && mime != "application/octet-stream" { playbackError = "HTTP 朗读返回的不是音频" }
    else if !expected.isEmpty && !((expected == "audio/.*" || expected == "audio/*") ? mime.hasPrefix("audio/") : mime == expected) { playbackError = "HTTP 朗读响应类型与规则不符" }
    if !checkResponse { responseError = responseError ?? playbackError }
    if response.expectedContentLength > Int64(8 * 1024 * 1024 - received) { responseError = "HTTP 朗读音频超过 8 MiB" }
    completionHandler(responseError == nil ? .allow : .cancel)
  }
  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    guard dataTask === task else { return }
    received += data.count
    if received > 8 * 1024 * 1024 { responseError = "HTTP 朗读音频超过 8 MiB"; dataTask.cancel(); return }
    if !retryResponse { bytes.append(data) }
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard task === self.task else { return }
    self.task = nil
    if retryResponse && responseError == nil && error == nil { retriesRemaining -= 1; sendRequest(); return }
    self.session = nil; session.finishTasksAndInvalidate(); transferTimeout?.cancel(); transferTimeout = nil; preparedRequest = nil
    if let message = responseError ?? error.map({ "HTTP 朗读请求失败：\($0.localizedDescription)" }) { stop(); failed(message); return }
    if checkResponse {
      response = ["url": responseURL, "status": responseStatus, "headers": responseHeaders, "size": bytes.count, "bodyBase64": bytes.prefix(65536).base64EncodedString()]
      schedule(30000) { [weak self] in self?.acceptResponse("HTTP 音频响应检查超过 30 秒，请重试") }
      return
    }
    playDownloaded()
  }
  func acceptResponse(_ error: String? = nil) {
    guard response != nil else { return }
    pendingWait?.cancel(); pendingWait = nil; response = nil
    if let message = error ?? playbackError { stop(); failed(message); return }
    playDownloaded()
  }
  private func playDownloaded() {
    guard !bytes.isEmpty else { stop(); failed("HTTP 朗读返回空音频"); return }
    do {
      let player = try AVAudioPlayer(data: bytes); bytes = Data(); self.player = player; player.delegate = self
      guard player.prepareToPlay(), player.play() else { stop(); failed("HTTP 朗读音频无法解码或播放"); return }
      playing()
    } catch { stop(); failed("HTTP 朗读音频无法解码或播放：\(error.localizedDescription)") }
  }
  func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    guard player === self.player else { return }; stop()
    if flag { ended() } else { failed("HTTP 朗读播放失败") }
  }
  func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
    guard player === self.player else { return }; stop(); failed("HTTP 朗读音频无法解码")
  }
  func pause() {
    if gapUntil > 0 { let left = max(0, Int(ceil(gapUntil - nowMs))); stop(); remainingGap = left; return }
    if remainingGap > 0 { return }
    if pendingWait != nil || task != nil { stop() } else { player?.pause() }
  }
  func resume() { if player?.play() == true { playing() } else { stop(); failed("HTTP 朗读播放失败，请重试") } }
  func stop() { generation += 1; transferTimeout?.cancel(); transferTimeout = nil; preparedRequest = nil; retriesRemaining = 0; received = 0; retryResponse = false; transferDeadline = 0; credentialsExpireAt = nil; pendingWait?.cancel(); pendingWait = nil; gapUntil = 0; remainingGap = 0; waitingFor = ""; needsRequest = false; response = nil; checkResponse = false; playbackError = nil; responseHeaders = [:]; responseURL = ""; responseStatus = 0; task?.cancel(); task = nil; session?.invalidateAndCancel(); session = nil; player?.delegate = nil; player?.stop(); player = nil; bytes = Data(); responseError = nil }
}
