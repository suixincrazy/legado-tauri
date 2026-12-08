import AVFoundation
import Foundation

final class HttpSpeechAudio: NSObject, URLSessionDataDelegate, AVAudioPlayerDelegate {
  private var session: URLSession?, task: URLSessionDataTask?, player: AVAudioPlayer?
  private var bytes = Data(), expected = "", responseError: String?
  private let playing: () -> Void, ended: () -> Void, failed: (String) -> Void
  var retained: Bool { player != nil }
  var seconds: Double { player?.currentTime ?? 0 }
  init(playing: @escaping () -> Void, ended: @escaping () -> Void, failed: @escaping (String) -> Void) {
    self.playing = playing; self.ended = ended; self.failed = failed
    super.init()
  }
  func start(_ value: [String: Any]) {
    stop()
    if let expires = value["credentialsExpireAt"] as? Double, Date().timeIntervalSince1970 * 1000 >= expires { failed("HTTP 朗读登录 Cookie 已过期，请重新登录并播放"); return }
    guard let text = value["url"] as? String, let url = URL(string: text), ["http", "https"].contains(url.scheme?.lowercased() ?? ""), url.user == nil, url.password == nil else { failed("HTTP 朗读 URL 无效"); return }
    var request = URLRequest(url: url, timeoutInterval: 30)
    request.httpMethod = value["method"] as? String ?? "GET"
    guard ["GET", "POST"].contains(request.httpMethod ?? "") else { failed("HTTP 朗读只支持 GET/POST"); return }
    request.allHTTPHeaderFields = value["headers"] as? [String: String] ?? [:]
    if let body = value["body"] as? String { request.httpBody = body.data(using: .utf8) }
    expected = value["contentType"] as? String ?? ""
    let config = URLSessionConfiguration.ephemeral
    config.httpCookieStorage = nil; config.httpShouldSetCookies = false; config.urlCredentialStorage = nil; config.urlCache = nil
    config.timeoutIntervalForRequest = 30; config.timeoutIntervalForResource = 30
    let session = URLSession(configuration: config, delegate: self, delegateQueue: .main)
    self.session = session; let task = session.dataTask(with: request); self.task = task; task.resume()
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    if task === self.task { responseError = "HTTP 朗读暂不支持重定向" }
    completionHandler(nil)
  }
  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
    guard dataTask === task else { completionHandler(.cancel); return }
    let http = response as? HTTPURLResponse, mime = (http?.value(forHTTPHeaderField: "Content-Type") ?? "").components(separatedBy: ";")[0].trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if !(200..<300).contains(http?.statusCode ?? 0) { responseError = "HTTP 朗读请求失败：\(http?.statusCode ?? 0)" }
    else if !mime.hasPrefix("audio/") && mime != "application/octet-stream" { responseError = "HTTP 朗读返回的不是音频" }
    else if !expected.isEmpty && !((expected == "audio/.*" || expected == "audio/*") ? mime.hasPrefix("audio/") : mime == expected) { responseError = "HTTP 朗读响应类型与规则不符" }
    else if response.expectedContentLength > 8 * 1024 * 1024 { responseError = "HTTP 朗读音频超过 8 MiB" }
    completionHandler(responseError == nil ? .allow : .cancel)
  }
  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    guard dataTask === task else { return }
    if bytes.count + data.count > 8 * 1024 * 1024 { responseError = "HTTP 朗读音频超过 8 MiB"; dataTask.cancel(); return }
    bytes.append(data)
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard task === self.task else { return }
    self.task = nil; self.session = nil; session.finishTasksAndInvalidate()
    if let message = responseError ?? error.map({ "HTTP 朗读请求失败：\($0.localizedDescription)" }) { stop(); failed(message); return }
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
  func pause() { if task != nil { stop() } else { player?.pause() } }
  func resume() { if player?.play() == true { playing() } else { stop(); failed("HTTP 朗读播放失败，请重试") } }
  func stop() { task?.cancel(); task = nil; session?.invalidateAndCancel(); session = nil; player?.delegate = nil; player?.stop(); player = nil; bytes = Data(); responseError = nil }
}
