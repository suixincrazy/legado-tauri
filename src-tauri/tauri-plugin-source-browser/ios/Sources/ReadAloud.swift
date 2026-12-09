import AVFoundation
import MediaPlayer
import UIKit

final class ReadAloud: NSObject, AVSpeechSynthesizerDelegate {
  private let speech = AVSpeechSynthesizer()
  private var chunks = [[String: Any]](), settings = [String: Any]()
  private var audioRequests = [[String: Any]]()
  private var isHttp: Bool { (settings["engine"] as? String ?? "").hasPrefix("http:") }
  private lazy var httpAudio = HttpSpeechAudio(playing: { [weak self] in guard let self = self else { return }; self.state = "playing"; self.playedRequest = "\(self.queueId):\(self.chapterToken):\(self.index)"; self.publish() }, ended: { [weak self] in self?.nextChunk() }, failed: { [weak self] message in self?.fail(message) })
  private var bookId = "", bookName = "", state = "idle", error = ""
  private var queueId = ""
  private var chapterToken = 0
  private var playedRequest = ""
  private var index = 0, position = 0, utteranceStart = 0, chapterCount = 0
  private var stopChapter = -1
  private var utterance: AVSpeechUtterance?
  private var timer: Timer?, deadline: Date?
  private var interrupted = false
  private var chapter: Int { chunks.indices.contains(index) ? chunks[index]["chapter"] as? Int ?? 0 : 0 }
  override init() {
    super.init(); speech.delegate = self
    NotificationCenter.default.addObserver(self, selector: #selector(interruption(_:)), name: AVAudioSession.interruptionNotification, object: nil)
    NotificationCenter.default.addObserver(self, selector: #selector(routeChanged(_:)), name: AVAudioSession.routeChangeNotification, object: nil)
    let remote = MPRemoteCommandCenter.shared()
    remote.playCommand.addTarget { [weak self] _ in self?.speak(); return .success }
    remote.pauseCommand.addTarget { [weak self] _ in self?.pause(); return .success }
    remote.togglePlayPauseCommand.addTarget { [weak self] _ in if self?.state == "playing" || self?.state == "loading" { self?.pause() } else { self?.speak() }; return .success }
    remote.stopCommand.addTarget { [weak self] _ in self?.stop(); return .success }
    remote.nextTrackCommand.addTarget { [weak self] _ in self?.skip(1, self?.settings["mediaButtonPerNext"] as? Bool ?? false); return .success }
    remote.previousTrackCommand.addTarget { [weak self] _ in self?.skip(-1, self?.settings["mediaButtonPerNext"] as? Bool ?? false); return .success }
  }
  func command(_ request: [String: Any]) -> Any {
    switch request["action"] as? String ?? "status" {
    case "engines": return AVSpeechSynthesisVoice.speechVoices().map { ["id": $0.identifier, "name": $0.name, "language": $0.language] }
    case "start":
      utterance = nil; speech.stopSpeaking(at: .immediate); httpAudio.stop(); clearTimer()
      chunks = request["chunks"] as? [[String: Any]] ?? []; settings = request["settings"] as? [String: Any] ?? [:]
      audioRequests = request["audioRequests"] as? [[String: Any]] ?? []
      bookId = request["bookId"] as? String ?? ""; bookName = request["bookName"] as? String ?? ""; queueId = request["queueId"] as? String ?? ""; index = request["startIndex"] as? Int ?? 0
      position = chunks.indices.contains(index) ? chunks[index]["start"] as? Int ?? 0 : 0; error = ""
      let requestedTimer = request["timer"] as? [String: Int]
      setTimer(requestedTimer?["minutes"] ?? (settings["timer"] as? Int ?? 0), requestedTimer?["chapters"] ?? 0); speak()
    case "chapter", "chapterError":
      guard request["queueId"] as? String == queueId, request["chapterToken"] as? Int == chapterToken, state == "loading", chunks.indices.contains(index), chunks[index]["pending"] as? Bool == true else { return snapshot() }
      if request["action"] as? String == "chapterError" { fail(request["error"] as? String ?? "正文加载失败"); return snapshot() }
      let replacement = request["chunks"] as? [[String: Any]] ?? [], audio = request["audioRequests"] as? [[String: Any]] ?? []
      if audioRequests.count < chunks.count { audioRequests += Array(repeating: [:], count: chunks.count - audioRequests.count) }
      audioRequests.replaceSubrange(index...index, with: audio)
      chunks.replaceSubrange(index...index, with: replacement)
      position = chunks.indices.contains(index) ? chunks[index]["start"] as? Int ?? 0 : 0; speak()
    case "pause": pause()
    case "request", "requestError":
      guard request["queueId"] as? String == queueId, request["chapterToken"] as? Int == chapterToken, request["index"] as? Int == index, state == "loading", httpAudio.needsRequest else { return snapshot() }
      if request["action"] as? String == "requestError" { fail(request["error"] as? String ?? "朗读请求准备失败"); return snapshot() }
      httpAudio.start(request["audioRequest"] as? [String: Any] ?? [:], gap: 0)
    case "response", "responseError":
      guard request["queueId"] as? String == queueId, request["chapterToken"] as? Int == chapterToken, request["index"] as? Int == index, state == "loading", httpAudio.response != nil else { return snapshot() }
      httpAudio.acceptResponse(request["action"] as? String == "responseError" ? (request["error"] as? String ?? "HTTP 音频响应检查失败") : nil)
    case "resume": if state == "ended" { index = 0; position = chunks.first?["start"] as? Int ?? 0 }; speak()
    case "stop": stop()
    case "skip": skip(request["direction"] as? Int ?? 1, request["chapter"] as? Bool ?? false)
    case "timer": setTimer(request["minutes"] as? Int ?? 0, request["chapters"] as? Int ?? 0)
    case "settings":
      let updated = request["settings"] as? [String: Any] ?? settings
      let changed = (updated["engine"] as? String) != (settings["engine"] as? String) || isHttp || (updated["engine"] as? String ?? "").hasPrefix("http:")
      settings = updated; audioRequests = request["audioRequests"] as? [[String: Any]] ?? []
      if changed { chapterToken += 1; utterance = nil; speech.stopSpeaking(at: .immediate); httpAudio.stop(); state = "paused"; error = ""; publish() } else if state == "playing" { speak() }
    default: break
    }
    return snapshot()
  }
  func snapshot() -> [String: Any] {
    var value: [String: Any] = ["queueId": queueId, "chapterToken": chapterToken, "playedRequest": playedRequest, "waitingFor": isHttp ? httpAudio.waitingFor : "", "loadingRequest": isHttp && httpAudio.needsRequest, "loadingChapter": chunks.indices.contains(index) && chunks[index]["pending"] as? Bool == true, "state": state, "bookId": bookId, "index": index, "position": position, "chapter": chapter, "total": chunks.count, "error": error, "remaining": max(0, Int(ceil(deadline?.timeIntervalSinceNow ?? 0))), "chapterStop": chapterCount, "audioSeconds": isHttp ? httpAudio.seconds : 0]
    if isHttp, let response = httpAudio.response { value["audioResponse"] = response }; return value
  }
  private func speak(gap: Int? = nil) {
    chapterToken += 1
    guard chunks.indices.contains(index) else { httpAudio.stop(); state = "ended"; clearTimer(); publish(); deactivate(); return }
    if chunks[index]["pending"] as? Bool == true { utterance = nil; speech.stopSpeaking(at: .immediate); httpAudio.stop(); state = "loading"; error = ""; position = 0; publish(); return }
    do { try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio); try AVAudioSession.sharedInstance().setActive(true) }
    catch { fail("无法启用朗读：\(error.localizedDescription)"); return }
    utterance = nil; speech.stopSpeaking(at: .immediate)
    let item = chunks[index], text = (item["text"] as? String ?? "") as NSString, start = item["start"] as? Int ?? 0
    if isHttp {
      if state == "paused" && httpAudio.retained { httpAudio.resume(); return }
      guard audioRequests.indices.contains(index) else { fail("HTTP 朗读请求已失效，请重新播放"); return }
      position = start; state = "loading"; error = ""; publish(); httpAudio.start(audioRequests[index], gap: gap); return
    }
    httpAudio.stop()
    position = max(start, min(start + text.length, position)); utteranceStart = position
    let value = AVSpeechUtterance(string: text.substring(from: position - start))
    let voiceId = settings["engine"] as? String ?? ""
    value.voice = voiceId.isEmpty ? AVSpeechSynthesisVoice(language: "zh-CN") : AVSpeechSynthesisVoice(identifier: voiceId)
    let rate: Double = (settings["followSystem"] as? Bool ?? true) ? 1 : (settings["rate"] as? Double ?? 1)
    value.rate = min(AVSpeechUtteranceMaximumSpeechRate, max(AVSpeechUtteranceMinimumSpeechRate, AVSpeechUtteranceDefaultSpeechRate * Float(rate)))
    utterance = value; state = "playing"; error = ""; publish(); speech.speak(value)
  }
  private func pause() { chapterToken += 1; utterance = nil; speech.stopSpeaking(at: .immediate); httpAudio.pause(); state = "paused"; publish() }
  private func stop() { chapterToken += 1; queueId = ""; utterance = nil; speech.stopSpeaking(at: .immediate); httpAudio.stop(); state = "idle"; error = ""; chunks = []; audioRequests = []; clearTimer(); MPNowPlayingInfoCenter.default().nowPlayingInfo = nil; deactivate() }
  private func fail(_ message: String) { utterance = nil; speech.stopSpeaking(at: .immediate); httpAudio.stop(); state = "error"; error = message; clearTimer(); publish(); deactivate() }
  private func deactivate() { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
  private func skip(_ direction: Int, _ byChapter: Bool) {
    let previous = chunks.prefix(max(0, min(index, chunks.count))).last { ($0["chapter"] as? Int ?? 0) < chapter }?["chapter"] as? Int
    let next = byChapter ? chunks.firstIndex { (($0["chapter"] as? Int ?? 0) == previous && direction < 0) || (($0["chapter"] as? Int ?? 0) > chapter && direction > 0) } : index + direction
    guard let next = next, chunks.indices.contains(next) else { return }
    httpAudio.stop(); index = next; position = chunks[index]["start"] as? Int ?? 0; speak()
  }
  private func clearTimer() { timer?.invalidate(); timer = nil; deadline = nil; stopChapter = -1; chapterCount = 0 }
  private func setTimer(_ minutes: Int, _ chapters: Int) {
    clearTimer(); chapterCount = max(0, chapters)
    if chapters > 0 {
      var values = [Int]()
      for item in chunks.dropFirst(max(0, index)) { let value = item["chapter"] as? Int ?? 0; if values.last != value { values.append(value) } }
      stopChapter = values.indices.contains(chapters) ? values[chapters] : Int.max
    }
    if minutes > 0 { let duration = Double(min(180, minutes) * 60); deadline = Date().addingTimeInterval(duration); timer = Timer.scheduledTimer(withTimeInterval: duration, repeats: false) { [weak self] _ in self?.pause(); self?.clearTimer() } }
  }
  private func publish() {
    MPNowPlayingInfoCenter.default().nowPlayingInfo = [MPMediaItemPropertyTitle: bookName, MPMediaItemPropertyArtist: chunks.indices.contains(index) ? chunks[index]["title"] as? String ?? "" : "", MPNowPlayingInfoPropertyPlaybackRate: state == "playing" ? 1.0 : 0.0, MPNowPlayingInfoPropertyIsLiveStream: true]
  }
  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, willSpeakRangeOfSpeechString characterRange: NSRange, utterance: AVSpeechUtterance) {
    guard utterance === self.utterance else { return }; position = utteranceStart + characterRange.location
  }
  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    guard utterance === self.utterance, state == "playing" else { return }
    nextChunk()
  }
  private func nextChunk() {
    let next = index + 1
    let gap = audioRequests.indices.contains(index) ? audioRequests[index]["pauseAfterMs"] as? Int : nil
    if stopChapter >= 0 && (!chunks.indices.contains(next) || (chunks[next]["chapter"] as? Int ?? 0) >= stopChapter) { index = next; position = chunks.indices.contains(index) ? chunks[index]["start"] as? Int ?? 0 : 0; pause(); clearTimer(); return }
    index = next; position = chunks.indices.contains(index) ? chunks[index]["start"] as? Int ?? 0 : 0; speak(gap: gap)
  }
  @objc private func interruption(_ notification: Notification) {
    guard let kind = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt else { return }
    if kind == AVAudioSession.InterruptionType.began.rawValue { interrupted = state == "playing" || state == "loading"; if interrupted { pause() } }
    else { let options = notification.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0; if interrupted && AVAudioSession.InterruptionOptions(rawValue: options).contains(.shouldResume) { speak() }; interrupted = false }
  }
  @objc private func routeChanged(_ notification: Notification) { if notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue && (state == "playing" || state == "loading") { pause() } }
}
