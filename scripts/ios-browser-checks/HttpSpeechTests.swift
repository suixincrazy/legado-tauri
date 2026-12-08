import XCTest
import Network
@testable import SourceBrowserHost

private final class SpeechHTTPServer {
  private let queue = DispatchQueue(label: "public-speech-http")
  private let listener: NWListener
  private let lock = NSLock()
  private var connections = [NWConnection]()
  private var requestCount = 0, cancelCount = 0
  var port = 0
  var requests: Int { lock.lock(); defer { lock.unlock() }; return requestCount }
  var cancellations: Int { lock.lock(); defer { lock.unlock() }; return cancelCount }
  init() throws { listener = try NWListener(using: .tcp, on: .any) }
  func start(_ ready: @escaping () -> Void) {
    listener.stateUpdateHandler = { [weak self] state in if case .ready = state { self?.port = Int(self?.listener.port?.rawValue ?? 0); ready() } }
    listener.newConnectionHandler = { [weak self] connection in
      guard let self = self else { return }; self.lock.lock(); self.connections.append(connection); self.lock.unlock()
      connection.start(queue: self.queue)
      connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, _, _ in
        guard let self = self, let data = data, let text = String(data: data, encoding: .utf8) else { return }
        self.lock.lock(); self.requestCount += 1; self.lock.unlock()
        let path = text.components(separatedBy: " ").dropFirst().first ?? ""
        if path.hasPrefix("/slow") {
          if path.hasPrefix("/slow-body") { connection.send(content: Data("HTTP/1.1 200 OK\r\nContent-Type: audio/wav\r\nContent-Length: 160044\r\n\r\nRIFF".utf8), completion: .contentProcessed { _ in }) }
          self.waitForCancel(connection); return
        }
        let status = path.hasPrefix("/error") ? "503 Unavailable" : "200 OK"
        let type = path.hasPrefix("/text") ? "text/plain" : "audio/wav"
        let payload = path.hasPrefix("/empty") ? Data() : path.hasPrefix("/invalid") || path.hasPrefix("/text") ? Data("invalid audio".utf8) : self.wave()
        let size = path.hasPrefix("/large") ? 8 * 1024 * 1024 + 1 : payload.count
        var output = Data("HTTP/1.1 \(status)\r\nContent-Type: \(type)\r\nContent-Length: \(size)\r\nConnection: close\r\n\r\n".utf8); output.append(payload)
        connection.send(content: output, completion: .contentProcessed { _ in connection.cancel() })
      }
    }
    listener.start(queue: queue)
  }
  private func waitForCancel(_ connection: NWConnection) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] _, _, complete, error in
      guard let self = self else { return }
      if complete || error != nil { self.lock.lock(); self.cancelCount += 1; self.lock.unlock(); connection.cancel() }
      else { self.waitForCancel(connection) }
    }
  }
  private func wave() -> Data {
    var value = Data()
    func text(_ text: String) { value.append(contentsOf: text.utf8) }
    func u16(_ number: UInt16) { var n = number.littleEndian; withUnsafeBytes(of: &n) { value.append(contentsOf: $0) } }
    func u32(_ number: UInt32) { var n = number.littleEndian; withUnsafeBytes(of: &n) { value.append(contentsOf: $0) } }
    let count = 24000
    text("RIFF"); u32(UInt32(36 + count * 2)); text("WAVEfmt "); u32(16); u16(1); u16(1); u32(8000); u32(16000); u16(2); u16(16); text("data"); u32(UInt32(count * 2))
    for i in 0..<count { u16(UInt16(bitPattern: Int16(sin(Double(i) * 2 * .pi * 440 / 8000) * 1000))) }
    return value
  }
  func stop() { listener.cancel(); lock.lock(); let all = connections; connections = []; lock.unlock(); all.forEach { $0.cancel() } }
}

@MainActor
final class HttpSpeechTests: XCTestCase {
  private var server: SpeechHTTPServer!, reader: ReadAloud!
  override func setUpWithError() throws {
    server = try SpeechHTTPServer(); let ready = expectation(description: "public HTTP server ready"); server.start { ready.fulfill() }; wait(for: [ready], timeout: 5); reader = ReadAloud()
  }
  override func tearDownWithError() throws { _ = reader.command(["action": "stop"]); reader = nil; server.stop(); server = nil }
  private func start(_ path: String = "/audio", two: Bool = false) {
    let chunks: [[String: Any]] = [["text": "Public first", "chapter": 0, "start": 0, "end": 12, "title": "Public chapter"]] + (two ? [["text": "Public second", "chapter": 1, "start": 14, "end": 27, "title": "Second chapter"]] : [])
    let request: [String: Any] = ["url": "http://127.0.0.1:\(server.port)\(path)", "method": "GET", "headers": [String: String](), "contentType": "audio/wav"]
    _ = reader.command(["action": "start", "bookId": "public", "bookName": "Public HTTP speech", "chunks": chunks, "settings": ["engine": "http:121"], "audioRequests": chunks.map { _ in request }])
  }
  private func until(_ description: String, _ check: @escaping () -> Bool, timeout: TimeInterval = 8) {
    let done = expectation(for: NSPredicate { _, _ in check() }, evaluatedWith: nil, handler: nil)
    wait(for: [done], timeout: timeout)
  }
  func testActualAudioPauseResumeAndParagraphCompletion() {
    start(two: true); until("audio progresses", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 })
    _ = reader.command(["action": "pause"]); let paused = reader.snapshot(); XCTAssertEqual(paused["state"] as? String, "paused"); XCTAssertEqual(paused["position"] as? Int, 0); XCTAssertEqual(server.requests, 1)
    _ = reader.command(["action": "resume"]); until("second paragraph", { self.reader.snapshot()["index"] as? Int == 1 }); XCTAssertEqual(server.requests, 2)
    until("audio completes", { self.reader.snapshot()["state"] as? String == "ended" }); XCTAssertEqual(reader.snapshot()["error"] as? String, "")
  }
  func testHeaderAndBodyCancellationReleaseTheConnection() {
    for path in ["/slow", "/slow-body"] {
      let count = server.requests, cancels = server.cancellations; start(path); until("request reaches server", { self.server.requests > count })
      _ = reader.command(["action": "pause"]); until("request closed", { self.server.cancellations > cancels }); XCTAssertEqual(reader.snapshot()["state"] as? String, "paused")
    }
    start(); until("fresh playback", { self.reader.snapshot()["state"] as? String == "playing" })
  }
  func testInvalidAudioAndHTTPResponsesFailWithoutAdvancing() {
    for path in ["/error", "/empty", "/text", "/invalid", "/large"] {
      start(path); until("response rejected", { self.reader.snapshot()["state"] as? String == "error" }); XCTAssertEqual(reader.snapshot()["index"] as? Int, 0)
    }
    start(); until("retry plays", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 })
  }
  func testSkipStopAndEngineSelectionDoNotReviveOldAudio() {
    start(two: true); until("playing", { self.reader.snapshot()["state"] as? String == "playing" })
    _ = reader.command(["action": "skip", "direction": 1]); until("second plays", { self.reader.snapshot()["index"] as? Int == 1 && self.reader.snapshot()["state"] as? String == "playing" })
    let count = server.requests
    _ = reader.command(["action": "settings", "settings": ["engine": ""]]); XCTAssertEqual(reader.snapshot()["state"] as? String, "paused"); XCTAssertEqual(server.requests, count)
    _ = reader.command(["action": "stop"]); XCTAssertEqual(reader.snapshot()["state"] as? String, "idle"); XCTAssertEqual(reader.snapshot()["total"] as? Int, 0)
  }
}
