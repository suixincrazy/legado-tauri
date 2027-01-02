import XCTest
import Network
import WebKit
@testable import SourceBrowserHost

private final class SpeechHTTPServer {
  private let queue = DispatchQueue(label: "public-speech-http")
  private let listener: NWListener
  private let lock = NSLock()
  private var connections = [NWConnection]()
  private var requestCount = 0, cancelCount = 0
  private var chapterCount = 0, retryCount = 0
  private var speechTexts = [String]()
  private var timingEvents = [(String, TimeInterval)]()
  private var dynamicAudio = [String](), dynamicLibraries = 0, dynamicTokens = 0, dynamicRetry = 0, dynamicSlow = 0
  private var responseEvents = [String](), responseRetry = 0, responseSlow = 0
  private var autoEvents = [(String, String, String, TimeInterval)](), autoPreparations = 0
  var retries: [(String, String, String, TimeInterval)] { lock.lock(); defer { lock.unlock() }; return autoEvents }
  var retryPreparations: Int { lock.lock(); defer { lock.unlock() }; return autoPreparations }
  private var requestEvents = [String](), requestRetry = 0, requestSlow = 0, invalidRequests = 0
  var chainAudio: [String] { lock.lock(); defer { lock.unlock() }; return requestEvents }
  var chainSlowRequests: Int { lock.lock(); defer { lock.unlock() }; return requestSlow }
  var chainInvalidRequests: Int { lock.lock(); defer { lock.unlock() }; return invalidRequests }
  var checkedAudio: [String] { lock.lock(); defer { lock.unlock() }; return responseEvents }
  var checkSlowRequests: Int { lock.lock(); defer { lock.unlock() }; return responseSlow }
  var scriptAudio: [String] { lock.lock(); defer { lock.unlock() }; return dynamicAudio }
  var scriptLibraries: Int { lock.lock(); defer { lock.unlock() }; return dynamicLibraries }
  var scriptTokens: Int { lock.lock(); defer { lock.unlock() }; return dynamicTokens }
  var scriptSlowRequests: Int { lock.lock(); defer { lock.unlock() }; return dynamicSlow }
  var timing: [(String, TimeInterval)] { lock.lock(); defer { lock.unlock() }; return timingEvents }
  var port = 0
  var requests: Int { lock.lock(); defer { lock.unlock() }; return requestCount }
  var cancellations: Int { lock.lock(); defer { lock.unlock() }; return cancelCount }
  var chapters: Int { lock.lock(); defer { lock.unlock() }; return chapterCount }
  var texts: [String] { lock.lock(); defer { lock.unlock() }; return speechTexts }
  var fixtureHTML: Data?
  init() throws { listener = try NWListener(using: .tcp, on: .any) }
  func start(_ ready: @escaping () -> Void) {
    listener.stateUpdateHandler = { [weak self] state in if case .ready = state { self?.port = Int(self?.listener.port?.rawValue ?? 0); ready() } }
    listener.newConnectionHandler = { [weak self] connection in
      guard let self = self else { return }; self.lock.lock(); self.connections.append(connection); self.lock.unlock()
      connection.start(queue: self.queue)
      self.readRequest(connection) { [weak self] text in
        guard let self = self else { return }
        let path = text.components(separatedBy: " ").dropFirst().first ?? ""
        if path == "/fixture", let html = self.fixtureHTML { self.reply(connection, type: "text/html", payload: html); return }
        if path == "/favicon.ico" || path.hasPrefix("/legado/") { self.reply(connection, status: "204 No Content", type: "text/plain", payload: Data()); return }
        self.lock.lock(); self.requestCount += 1; self.lock.unlock()
        if path.hasPrefix("/auto-prepare") {
          self.lock.lock(); self.autoPreparations += 1; self.lock.unlock()
          self.reply(connection, type: "text/plain", payload: Data("prepared".utf8)); return
        }
        if path.hasPrefix("/auto-audio") {
          let mode = URLComponents(string: "http://public.test" + path)?.queryItems?.first { $0.name == "mode" }?.value ?? "normal"
          let body = text.components(separatedBy: "\r\n\r\n").dropFirst().joined(separator: "\r\n\r\n")
          let prepared = text.components(separatedBy: "\r\n").first { $0.lowercased().hasPrefix("x-retry-prepared:") }?.components(separatedBy: ":").last?.trimmingCharacters(in: .whitespaces) ?? ""
          self.lock.lock(); self.autoEvents.append((mode, body, prepared, ProcessInfo.processInfo.systemUptime)); let count = self.autoEvents.filter { $0.0 == mode }.count; self.lock.unlock()
          if mode == "cancel" || mode == "invalidate" {
            connection.send(content: Data("HTTP/1.1 503 Unavailable\r\nContent-Type: text/plain\r\nContent-Length: 100000\r\n\r\npartial".utf8), completion: .contentProcessed { _ in })
            self.waitForCancel(connection); return
          }
          if mode == "network" {
            connection.send(content: Data("HTTP/1.1 200 OK\r\nContent-Type: audio/wav\r\nContent-Length: 10000\r\n\r\nRIFF".utf8), completion: .contentProcessed { _ in connection.cancel() }); return
          }
          if mode == "redirect" { self.reply(connection, status: "302 Found", type: "text/plain", payload: Data(), headers: "Location: /auto-unexpected\r\n"); return }
          if mode == "deadline" {
            self.queue.asyncAfter(deadline: .now() + 16) { self.reply(connection, status: "503 Unavailable", type: "text/plain", payload: Data("late".utf8)) }; return
          }
          let expired = mode == "login" && !text.lowercased().contains("authorization: bearer public-retry")
          let status = expired ? "401 Unauthorized" : mode == "exhausted" || mode == "limit" || mode == "normal" && count <= 2 ? "503 Unavailable" : "200 OK"
          let payload = mode == "limit" ? Data(repeating: 0, count: 5 * 1024 * 1024) : status == "200 OK" ? self.wave(6400) : Data("discarded intermediate".utf8)
          self.reply(connection, status: status, type: status == "200 OK" ? "audio/wav" : "text/plain", payload: payload, headers: "X-Public: retry\r\n" + (status == "503 Unavailable" ? "Retry-After: 0\r\n" : "")); return
        }
        if path.hasPrefix("/request-") {
          if path == "/request-slow" { self.lock.lock(); self.requestSlow += 1; self.lock.unlock(); self.waitForCancel(connection); return }
          let items = URLComponents(string: "http://127.0.0.1" + path)?.queryItems ?? []
          let mode = items.first { $0.name == "mode" }?.value ?? "normal"
          let spoken = items.first { $0.name == "text" }?.value ?? ""
          let body = text.components(separatedBy: "\r\n\r\n").dropFirst().joined(separator: "\r\n\r\n")
          var fields = (try? JSONSerialization.jsonObject(with: Data(body.utf8))) as? [String: Any]
          if mode == "form" { fields = Dictionary(uniqueKeysWithValues: (URLComponents(string: "http://public.test/?" + body)?.queryItems ?? []).map { ($0.name, $0.value ?? "") }) }
          let speed = (fields?["speed"] as? Int) ?? Int(fields?["speed"] as? String ?? "")
          let valid = path.hasPrefix("/request-audio?") && items.first { $0.name == "rewrite" }?.value == "yes" && text.hasPrefix("POST ") && text.lowercased().contains("x-request-speed: 10") && text.lowercased().contains("x-request-chain: shared") && fields?["text"] as? String == spoken && speed == 10
          self.lock.lock(); if valid { self.requestEvents.append(spoken) } else { self.invalidRequests += 1 }; let retryFailed = mode == "retry" && self.requestRetry == 0; if mode == "retry" { self.requestRetry += 1 }; self.lock.unlock()
          let expired = mode == "login" && !text.lowercased().contains("authorization: bearer public-request")
          let status = !valid ? "422 Invalid" : expired ? "401 Unauthorized" : retryFailed ? "503 Unavailable" : "200 OK"
          self.reply(connection, status: status, type: status == "200 OK" ? "audio/wav" : "application/json", payload: status == "200 OK" ? self.wave(4800) : Data("{}".utf8), headers: "X-Public: request\r\n"); return
        }
        if path.hasPrefix("/response-") {
          if path == "/response-slow" { self.lock.lock(); self.responseSlow += 1; self.lock.unlock(); self.waitForCancel(connection); return }
          let items = URLComponents(string: "http://127.0.0.1" + path)?.queryItems ?? []
          let mode = items.first { $0.name == "mode" }?.value ?? "normal"
          let spoken = items.first { $0.name == "text" }?.value ?? ""
          self.lock.lock(); self.responseEvents.append(spoken); let retryFailed = mode == "retry" && self.responseRetry == 0; if mode == "retry" { self.responseRetry += 1 }; self.lock.unlock()
          let expired = mode == "login" && !text.lowercased().contains("authorization: bearer public-response")
          let status = expired ? "401 Unauthorized" : retryFailed ? "503 Unavailable" : "200 OK"
          let payload = expired || retryFailed ? Data("{\"error\":\"expired\"}".utf8) : self.wave(4800)
          self.reply(connection, status: status, type: expired || retryFailed ? "application/json" : "audio/wav", payload: payload, headers: "X-Public: response\r\n"); return
        }
        if path == "/script-library" {
          self.lock.lock(); self.dynamicLibraries += 1; self.lock.unlock()
          self.reply(connection, type: "text/plain", payload: Data("function speechEndpoint(base,text,token){return base+'/script-audio?text='+encodeURIComponent(text)+'&token='+encodeURIComponent(token)}".utf8)); return
        }
        if path == "/script-token" || path == "/script-retry" {
          self.lock.lock(); self.dynamicTokens += 1; let fail = path == "/script-retry" && self.dynamicRetry == 0; if path == "/script-retry" { self.dynamicRetry += 1 }; self.lock.unlock()
          self.reply(connection, type: "text/plain", payload: Data((fail ? "retry-once" : "public-token").utf8)); return
        }
        if path.hasPrefix("/script-audio") {
          let items = URLComponents(string: "http://127.0.0.1" + path)?.queryItems ?? []
          let spoken = items.first { $0.name == "text" }?.value ?? ""
          let body = text.components(separatedBy: "\r\n\r\n").dropFirst().joined(separator: "\r\n\r\n").data(using: .utf8) ?? Data()
          let fields = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
          let valid = items.first { $0.name == "token" }?.value == "public-token" && fields?["speed"] as? Int == 10 && fields?["voice"] as? String == "voice" && fields?["emotion"] as? String == "calm"
          if valid { self.lock.lock(); self.dynamicAudio.append(spoken); self.lock.unlock() }
          self.reply(connection, status: valid ? "200 OK" : "503 Unavailable", type: valid ? "audio/wav" : "text/plain", payload: valid ? self.wave(4800) : Data("public error".utf8)); return
        }
        if path.hasPrefix("/timing") {
          let value = URLComponents(string: "http://127.0.0.1" + path)?.queryItems?.first { $0.name == "text" }?.value ?? ""
          self.lock.lock(); self.timingEvents.append((value, ProcessInfo.processInfo.systemUptime)); self.lock.unlock()
          self.reply(connection, type: "audio/wav", payload: self.wave(3200)); return
        }
        if path.hasPrefix("/chapter") || path.hasPrefix("/retry-chapter") {
          self.lock.lock(); self.chapterCount += 1; let failed = path.hasPrefix("/retry-chapter") && self.retryCount == 0; if path.hasPrefix("/retry-chapter") { self.retryCount += 1 }; self.lock.unlock()
          let authorized = text.lowercased().contains("authorization: bearer public-source")
          self.reply(connection, status: !authorized ? "401 Unauthorized" : failed ? "503 Unavailable" : "200 OK", type: "text/plain;charset=utf-8", payload: Data((authorized && !failed ? "下一章\n我來到\n窗前。" : "public error").utf8)); return
        }
        if path.hasPrefix("/audio?") {
          let value = URLComponents(string: "http://127.0.0.1" + path)?.queryItems?.first { $0.name == "text" }?.value ?? ""
          self.lock.lock(); self.speechTexts.append(value); self.lock.unlock()
        }
        if path == "/catalog" {
          let rule: [String: Any] = ["id": 122, "name": "Public login voice", "lastUpdateTime": 1,
            "url": "http://127.0.0.1:\(self.port)/protected?text={{speakText}}&speed={{speakSpeed}}&voice={{currentToneID}}&speaker={{currentSpeakerName}}&emotion={{currentEmotionTag}}&emotionName={{currentEmotionName}}",
            "loginUi": "[{\"name\":\"user\"},{\"name\":\"password\",\"type\":\"password\"}]",
            "loginUrl": "function login(){var r=java.post('/login',JSON.stringify(result));if(r.code()!==200)throw Error('Login failed');source.putLoginHeader({Authorization:'Bearer '+JSON.parse(r.body()).token});}",
            "speakersJson": "[{\"speakerName\":\"Public female\",\"toneID\":\"public-female\"}]", "emotionsJson": "[{\"emotionName\":\"Happy\",\"emotionTag\":\"happy\"}]", "contentType": "audio/wav"]
          self.reply(connection, type: "application/json", payload: (try? JSONSerialization.data(withJSONObject: [rule])) ?? Data()); return
        }
        if path == "/login" {
          let body = text.components(separatedBy: "\r\n\r\n").dropFirst().joined(separator: "\r\n\r\n").data(using: .utf8) ?? Data()
          let fields = (try? JSONSerialization.jsonObject(with: body)) as? [String: String]
          let valid = fields?["user"] == "reader" && fields?["password"] == "public-password"
          self.reply(connection, status: valid ? "200 OK" : "401 Unauthorized", type: "application/json", payload: Data((valid ? "{\"token\":\"public\"}" : "{\"error\":\"invalid login\"}").utf8)); return
        }
        if path.hasPrefix("/protected") {
          let authorized = text.lowercased().contains("authorization: bearer public") && path.contains("voice=public-female") && path.contains("emotion=happy")
          self.reply(connection, status: authorized ? "200 OK" : "401 Unauthorized", type: authorized ? "audio/wav" : "text/plain", payload: authorized ? self.wave() : Data("unauthorized".utf8)); return
        }
        if path.hasPrefix("/slow") {
          if path == "/slow-script" { self.lock.lock(); self.dynamicSlow += 1; self.lock.unlock() }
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
  private func readRequest(_ connection: NWConnection, bytes: Data = Data(), completion: @escaping (String) -> Void) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, complete, error in
      guard let self = self, error == nil else { connection.cancel(); return }
      var all = bytes; if let data = data { all.append(data) }
      guard all.count <= 131072 else { connection.cancel(); return }
      if let boundary = all.range(of: Data("\r\n\r\n".utf8)), let header = String(data: all[..<boundary.lowerBound], encoding: .utf8) {
        let size = header.components(separatedBy: "\r\n").first { $0.lowercased().hasPrefix("content-length:") }.flatMap { Int($0.dropFirst(15).trimmingCharacters(in: .whitespaces)) } ?? 0
        if all.count - boundary.upperBound >= size, let text = String(data: all, encoding: .utf8) { completion(text); return }
      }
      if complete { connection.cancel() } else { self.readRequest(connection, bytes: all, completion: completion) }
    }
  }
  private func reply(_ connection: NWConnection, status: String = "200 OK", type: String, payload: Data, headers: String = "") {
    var output = Data("HTTP/1.1 \(status)\r\nContent-Type: \(type)\r\nContent-Length: \(payload.count)\r\n\(headers)Connection: close\r\n\r\n".utf8); output.append(payload)
    connection.send(content: output, completion: .contentProcessed { _ in connection.cancel() })
  }
  private func waitForCancel(_ connection: NWConnection) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] _, _, complete, error in
      guard let self = self else { return }
      if complete || error != nil { self.lock.lock(); self.cancelCount += 1; self.lock.unlock(); connection.cancel() }
      else { self.waitForCancel(connection) }
    }
  }
  private func wave(_ count: Int = 24000) -> Data {
    var value = Data()
    func text(_ text: String) { value.append(contentsOf: text.utf8) }
    func u16(_ number: UInt16) { var n = number.littleEndian; withUnsafeBytes(of: &n) { value.append(contentsOf: $0) } }
    func u32(_ number: UInt32) { var n = number.littleEndian; withUnsafeBytes(of: &n) { value.append(contentsOf: $0) } }
    text("RIFF"); u32(UInt32(36 + count * 2)); text("WAVEfmt "); u32(16); u16(1); u16(1); u32(8000); u32(16000); u16(2); u16(16); text("data"); u32(UInt32(count * 2))
    for i in 0..<count { u16(UInt16(bitPattern: Int16(sin(Double(i) * 2 * .pi * 440 / 8000) * 1000))) }
    return value
  }
  func stop() { listener.cancel(); lock.lock(); let all = connections; connections = []; lock.unlock(); all.forEach { $0.cancel() } }
}

@MainActor
final class HttpSpeechTests: XCTestCase, WKNavigationDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
  private var server: SpeechHTTPServer!, reader: ReadAloud!
  private var selectedTexts = [String]()
  private var webView: WKWebView?, fixtureLoaded: XCTestExpectation?, fixtureResult: (([String: Any]) -> Void)?
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { fixtureLoaded?.fulfill(); fixtureLoaded = nil }
  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) { fixtureResult?(message.body as? [String: Any] ?? [:]) }
  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard let request = message.body as? [String: Any] else { replyHandler(nil, "Invalid public speech command"); return }
    if request["mode"] as? String == "share" {
      guard let text = request["text"] as? String, let title = request["title"] as? String,
            let host = webView?.window?.rootViewController else { replyHandler(nil, "Missing selection or host"); return }
      XCTAssertEqual(title, "分享")
      selectedTexts.append(text)
      let sheet = shareSheet(item: text, title: title, host: host) { completed, error in
        replyHandler(["json": completed ? "{\"value\":true}" : "{\"value\":false}"], error?.localizedDescription)
      }
      if UIDevice.current.userInterfaceIdiom == .pad {
        XCTAssertTrue(sheet.popoverPresentationController?.sourceView === host.view)
        XCTAssertTrue(sheet.popoverPresentationController?.sourceRect.intersects(host.view.bounds) == true)
      }
      let completed = selectedTexts.count == 2
      host.present(sheet, animated: false) {
        XCTAssertTrue(host.presentedViewController === sheet)
        let callback = sheet.completionWithItemsHandler
        sheet.completionWithItemsHandler = nil
        sheet.dismiss(animated: false) { callback?(nil, completed, nil, nil) }
      }
      return
    }
    let result = reader.command(request)
    do { let data = try JSONSerialization.data(withJSONObject: result); replyHandler(["json": String(data: data, encoding: .utf8) ?? "{}"], nil) }
    catch { replyHandler(nil, String(describing: error)) }
  }
  override func setUpWithError() throws {
    server = try SpeechHTTPServer(); let ready = expectation(description: "public HTTP server ready"); server.start { ready.fulfill() }; wait(for: [ready], timeout: 5); reader = ReadAloud()
  }
  override func tearDownWithError() throws {
    webView?.configuration.userContentController.removeScriptMessageHandler(forName: "speechNative", contentWorld: .page)
    webView?.configuration.userContentController.removeScriptMessageHandler(forName: "httpLogin"); webView?.stopLoading(); webView?.navigationDelegate = nil; webView?.removeFromSuperview(); webView = nil; fixtureLoaded = nil; fixtureResult = nil
    _ = reader.command(["action": "stop"]); reader = nil; server.stop(); server = nil
  }
  private func javascript(_ expression: String, timeout: TimeInterval = 25) -> [String: Any] {
    let result = expectation(description: "public speech JavaScript result"), invoked = expectation(description: "public speech JavaScript dispatch")
    var value = [String: Any]()
    fixtureResult = { next in value = next; result.fulfill() }
    webView?.evaluateJavaScript("Promise.resolve().then(async()=>\(expression)).then(value=>window.webkit.messageHandlers.httpLogin.postMessage(value||{}),error=>window.webkit.messageHandlers.httpLogin.postMessage({error:String(error)})); null") { _, error in XCTAssertNil(error); invoked.fulfill() }
    wait(for: [invoked, result], timeout: timeout); if value["state"] == nil { XCTAssertNil(value["error"], "\(value)") }; fixtureResult = nil; return value
  }
  private func openSpeechFixture() throws {
    let file = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "uncached-speech", withExtension: "html")); server.fixtureHTML = try Data(contentsOf: file)
    let configuration = WKWebViewConfiguration(); configuration.websiteDataStore = .nonPersistent(); configuration.userContentController.add(self, name: "httpLogin")
    configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "speechNative")
    // Text uses WKWebView fetch; speech commands reach the production ReadAloud/AVAudioPlayer.
    let bridge = """
    window.isTauri=true;const requests=new Map();
    window.__TAURI_INTERNALS__={invoke:async(name,args)=>{
      if(name==='source_browser')return window.webkit.messageHandlers.speechNative.postMessage(args.request);
      if(name==='text_request_control'){if(args.operation==='prepare')requests.set(args.id,new AbortController());if(args.operation==='cancel')requests.get(args.id)?.abort();if(args.operation==='discard')requests.delete(args.id);return null;}
      if(name==='fetch_text'){const r=args.request,c=requests.get(r.requestId),response=await fetch(r.url,{method:r.method||'GET',headers:r.headers,body:r.body,credentials:'omit',redirect:r.redirect,signal:c?.signal});return {url:response.url,body:await response.text(),status:response.status,headers:Object.fromEntries(response.headers)};}
      throw Error('Unsupported fixture command '+name);
    }};
    """
    configuration.userContentController.addUserScript(WKUserScript(source: bridge, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    let view = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 700), configuration: configuration); webView = view; view.navigationDelegate = self
    UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first?.windows.first?.rootViewController?.view.addSubview(view)
    let loaded = expectation(description: "uncached fixture loaded"); fixtureLoaded = loaded; view.load(URLRequest(url: URL(string: "http://127.0.0.1:\(server.port)/fixture")!)); wait(for: [loaded], timeout: 60)
  }
  func testBoundedRetryWithFinalCheckAndRestore() throws {
    try openSpeechFixture()
    _ = javascript("window.seedRetrySpeech('normal')"); XCTAssertEqual(server.requests, 0)
    _ = javascript("window.startRetrySpeech()")
    until("retry plays audio", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 })
    _ = javascript("new Promise((resolve,reject)=>{const end=Date.now()+4000;const check=async()=>{if((await window.retrySpeechState())['source:checked']?.value===1)resolve({});else if(Date.now()>end)reject(Error('No committed response'));else setTimeout(check,20)};check()})")
    _ = javascript("window.speechCommand('pause')")
    let seconds = reader.snapshot()["audioSeconds"] as? Double ?? 0
    RunLoop.main.run(until: Date().addingTimeInterval(0.2)); XCTAssertEqual(reader.snapshot()["audioSeconds"] as? Double, seconds)
    _ = javascript("window.speechCommand('resume')"); until("retry finishes", { self.reader.snapshot()["state"] as? String == "ended" })
    let rows = server.retries; XCTAssertEqual(rows.count, 3); XCTAssertEqual(server.retryPreparations, 1)
    XCTAssertTrue(rows.allSatisfy { $0.1 == rows.first?.1 && $0.2 == "1" }); XCTAssertLessThan((rows.last?.3 ?? 0) - (rows.first?.3 ?? 0), 3)
    let state = javascript("window.retrySpeechState()")
    XCTAssertEqual((state["source:checked"] as? [String: Any])?["value"] as? Int, 1)
    let count = server.requests; XCTAssertEqual(javascript("window.restoreRetrySpeech()")["restored"] as? Bool, true); XCTAssertEqual(server.requests, count)
    _ = javascript("window.startRetrySpeech()"); until("restored retry plays", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 10)
    _ = javascript("window.speechCommand('stop')"); XCTAssertEqual(server.retries.count, 4)
    for mode in ["exhausted", "login", "network", "redirect", "limit"] {
      _ = javascript("window.seedRetrySpeech('\(mode)').then(()=>window.startRetrySpeech())")
      until("retry error \(mode)", { self.reader.snapshot()["state"] as? String == "error" })
      XCTAssertTrue(javascript("window.retrySpeechState()").isEmpty)
      XCTAssertEqual(server.retries.filter { $0.0 == mode }.count, mode == "network" || mode == "redirect" ? 1 : mode == "limit" ? 2 : 3)
      if mode == "login" {
        XCTAssertTrue((reader.snapshot()["error"] as? String ?? "").contains("登录失效"))
        _ = javascript("window.loginRetrySpeech().then(()=>window.speechCommand('settings',{settings:{engine:'http:128'}})).then(()=>window.speechCommand('resume'))")
        until("login recovery plays", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 })
        _ = javascript("window.speechCommand('stop')"); XCTAssertEqual(server.retries.filter { $0.0 == mode }.count, 4)
      }
    }
    for mode in ["cancel", "invalidate"] {
      _ = javascript("window.seedRetrySpeech('\(mode)').then(()=>window.startRetrySpeech())")
      until("error response begins", { self.server.retries.contains { $0.0 == mode } })
      let cancelled = server.cancellations
      _ = javascript(mode == "cancel" ? "window.speechCommand('pause')" : "window.invalidateRetrySpeech()")
      until("error body cancelled", { self.server.cancellations > cancelled })
      XCTAssertEqual(server.retries.filter { $0.0 == mode }.count, 1); XCTAssertTrue(javascript("window.retrySpeechState()").isEmpty)
    }
    _ = javascript("window.speechCommand('stop')")
  }
  func testRetryUsesOneThirtySecondTransferBudget() throws {
    let request: [String: Any] = ["url": "http://127.0.0.1:\(server.port)/auto-audio?mode=deadline", "method": "POST", "headers": [:], "body": "{}", "retry": 3]
    let start = ProcessInfo.processInfo.systemUptime
    _ = reader.command(["action": "start", "bookId": "public", "chunks": [["text": "Public", "start": 0, "end": 6, "chapter": 0]], "settings": ["engine": "http:128"], "audioRequests": [request]])
    until("one total deadline", { self.reader.snapshot()["state"] as? String == "error" }, timeout: 33)
    XCTAssertGreaterThan(ProcessInfo.processInfo.systemUptime - start, 29); XCTAssertLessThan(ProcessInfo.processInfo.systemUptime - start, 33)
    XCTAssertEqual(server.retries.count, 2)
  }
  func testIconPackTransferWindowsAndCleanup() throws {
    try openSpeechFixture()
    let host = try XCTUnwrap(webView?.window?.rootViewController)
    let encoded = "UEsDBBQAAAAAAAAAIVyCGW4dRgAAAEYAAAAVAAAAc2V0dGluZ3Nfc2VsZWN0ZWQucG5niVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMoyV34HwAFXQKCQwXHOAAAAABJRU5ErkJgglBLAQIUABQAAAAAAAAAIVyCGW4dRgAAAEYAAAAVAAAAAAAAAAAAAAAAAAAAAABzZXR0aW5nc19zZWxlY3RlZC5wbmdQSwUGAAAAAAEAAQBDAAAAeQAAAAAA"
    let transfer = IconPackTransfer()
    // DocumentManager may still deliver layout updates after a simulated dismissal.
    var exportPickers = [UIDocumentPickerViewController]()
    for (action, completed) in [("export", false), ("export", true), ("share", false), ("share", true)] {
      var results = [Bool]()
      transfer.start(action: action, name: "公开图集.zip", base64: encoded, host: host) { ok, error in
        XCTAssertNil(error)
        results.append(ok)
      }
      until("present icon pack " + action, {
        guard let presented = host.presentedViewController else { return false }
        return presented.viewIfLoaded?.window != nil && !presented.isBeingPresented && presented.transitionCoordinator == nil
      })
      let file = try XCTUnwrap(transfer.file)
      XCTAssertEqual(file.lastPathComponent, "公开图集.zip")
      XCTAssertEqual(try Data(contentsOf: file), Data(base64Encoded: encoded))
      if action == "share" {
        let sheet = try XCTUnwrap(host.presentedViewController as? UIActivityViewController)
        if UIDevice.current.userInterfaceIdiom == .pad {
          XCTAssertTrue(sheet.popoverPresentationController?.sourceView === host.view)
          XCTAssertTrue(sheet.popoverPresentationController?.sourceRect.intersects(host.view.bounds) == true)
        }
        let callback = try XCTUnwrap(sheet.completionWithItemsHandler)
        sheet.completionWithItemsHandler = nil
        sheet.dismiss(animated: false) { callback(nil, completed, nil, nil) }
      } else {
        let picker = try XCTUnwrap(host.presentedViewController as? UIDocumentPickerViewController)
        XCTAssertTrue(picker.delegate === transfer)
        exportPickers.append(picker)
        picker.dismiss(animated: true) {
          if completed { transfer.documentPicker(picker, didPickDocumentsAt: [file]) }
          else { transfer.documentPickerWasCancelled(picker) }
          transfer.documentPickerWasCancelled(picker)
        }
      }
      until("finish icon pack " + action, { !results.isEmpty && host.presentedViewController == nil })
      XCTAssertEqual(results, [completed])
      XCTAssertNil(transfer.file)
      XCTAssertFalse(FileManager.default.fileExists(atPath: file.deletingLastPathComponent().path))
    }
    var rejected = false
    transfer.start(action: "export", name: "../公开图集.zip", base64: encoded, host: host) { ok, error in
      XCTAssertFalse(ok)
      rejected = error != nil
    }
    until("reject unsafe pack name", { rejected })
    XCTAssertNil(transfer.file)
    XCTAssertNil(host.presentedViewController)
    for picker in exportPickers {
      XCTAssertNil(picker.presentingViewController)
      XCTAssertNil(picker.viewIfLoaded?.window)
    }
  }
  func testShelfOrientationAndRestore() throws {
    try exerciseShelfLayout("checkShelfOrientation", landscapeWidth: 700)
  }
  func testShelfListColumnsAndRestore() throws {
    try exerciseShelfLayout("checkShelfListColumns", landscapeWidth: 844)
  }
  func testShelfDragScrollAndRestore() throws {
    try exerciseShelfLayout("checkShelfDrag", landscapeWidth: 844)
  }
  func testShelfListCoverWidthAndRestore() throws {
    try exerciseShelfLayout("checkShelfListCoverWidth", landscapeWidth: 844)
  }
  func testShelfImmersiveGridAndRestore() throws {
    try exerciseShelfLayout("checkShelfImmersive", landscapeWidth: 844)
  }
  func testShelfTitleLinesAndRestore() throws {
    try exerciseShelfLayout("checkShelfTitleLines", landscapeWidth: 844)
  }
  func testShelfSearchActionAndRestore() throws {
    try exerciseShelfLayout("checkShelfSearchAction", landscapeWidth: 844)
  }
  func testShelfUpdateTimeAndRestore() throws {
    try exerciseShelfLayout("checkShelfUpdateTime", landscapeWidth: 844)
  }
  func testShelfUpdateBadgeAndRestore() throws {
    try exerciseShelfLayout("checkShelfUpdateBadge", landscapeWidth: 844)
  }
  func testShelfUpdateLimitAndRestore() throws {
    try exerciseShelfLayout("checkShelfUpdateLimit", landscapeWidth: 844)
  }
  func testShelfWaitUpCountAndRestore() throws {
    try exerciseShelfLayout("checkShelfWaitUpCount", landscapeWidth: 844)
  }
  func testShelfGroupBookCountAndRestore() throws {
    try exerciseShelfLayout("checkShelfGroupBookCount", landscapeWidth: 844)
  }
  func testShelfListCardColorsAndRestore() throws {
    try exerciseShelfLayout("checkShelfListCardColors", landscapeWidth: 844)
  }
  func testShelfListDividerAndRestore() throws {
    try exerciseShelfLayout("checkShelfListDivider", landscapeWidth: 844)
  }
  func testShelfListCoverCenterAndRestore() throws {
    try exerciseShelfLayout("checkShelfListCoverCenter", landscapeWidth: 844)
  }
  func testShelfCoverShadowAndRestore() throws {
    try exerciseShelfLayout("checkShelfCoverShadow", landscapeWidth: 844)
  }
  func testShelfTitleSmallFontAndRestore() throws {
    try exerciseShelfLayout("checkShelfTitleSmallFont", landscapeWidth: 844)
  }
  func testShelfTitleCenterAndRestore() throws {
    try exerciseShelfLayout("checkShelfTitleCenter", landscapeWidth: 844)
  }
  func testShelfGridSizingAndRestore() throws {
    try exerciseShelfLayout("checkShelfGridSizing", landscapeWidth: 844)
  }
  func testShelfGroupMenuAndRestore() throws {
    try exerciseShelfLayout("checkShelfGroupMenu", landscapeWidth: 844)
  }
  func testShelfSelectedGroupAndRestore() throws {
    try exerciseShelfLayout("checkShelfSelectedGroup", landscapeWidth: 844)
  }
  func testShelfCompactDetailsAndRestore() throws {
    try exerciseShelfLayout("checkShelfCompactDetails", landscapeWidth: 844)
  }
  func testShelfMoreInfoAndRestore() throws {
    try exerciseShelfLayout("checkShelfMoreInfo", landscapeWidth: 844)
  }
  func testTxtVolumeRuleAndRestore() throws {
    try exerciseShelfLayout("checkTxtVolumeRule", landscapeWidth: 844)
  }
  func testReaderUnderlineAndRestore() throws {
    try exerciseShelfLayout("checkReaderUnderline", landscapeWidth: 844)
  }
  private func exerciseShelfLayout(_ check: String, landscapeWidth: Int) throws {
    try openSpeechFixture()
    let view = try XCTUnwrap(webView)
    for (step, width, height) in [("start", 390, 700), ("landscape", landscapeWidth, 390), ("restore", 507, 768), ("finish", 844, 390)] {
      view.frame = CGRect(x: 0, y: 0, width: width, height: height)
      view.layoutIfNeeded()
      let result = javascript("window.\(check)('\(step)')")["passed"] as? Bool
      XCTAssertEqual(result, true, step)
      guard result == true else { return }
    }
    XCTAssertTrue(server.texts.isEmpty)
  }
  func testFloatingBottomBarAndRestore() throws {
    try openSpeechFixture()
    XCTAssertEqual(javascript("window.checkFloatingBottomBar()")["passed"] as? Bool, true)
    XCTAssertTrue(server.texts.isEmpty)
  }
  func testMainNavigationTransitionAndRestore() throws {
    try openSpeechFixture()
    XCTAssertEqual(javascript("window.checkMainNavigationTransition()")["passed"] as? Bool, true)
    XCTAssertTrue(server.texts.isEmpty)
  }
  func testBottomNavigationVisibilityAndRestore() throws {
    try openSpeechFixture()
    XCTAssertEqual(javascript("window.checkBottomNavigationVisibility()")["passed"] as? Bool, true)
    XCTAssertTrue(server.texts.isEmpty)
  }
  func testMainPageSwipeGroupsAndRestore() throws {
    try openSpeechFixture()
    XCTAssertEqual(javascript("window.checkMainPageSwipe()")["passed"] as? Bool, true)
    XCTAssertTrue(server.texts.isEmpty)
  }
  func testNavigationIconPacksAndRestore() throws {
    try openSpeechFixture()
    XCTAssertEqual(javascript("window.checkNavigationIconPacks()")["passed"] as? Bool, true)
    XCTAssertTrue(server.texts.isEmpty)
  }
  func testMainNavigationIconsAndRestore() throws {
    try openSpeechFixture()
    XCTAssertEqual(javascript("window.checkMainNavigationIcons()")["passed"] as? Bool, true)
    XCTAssertTrue(server.texts.isEmpty)
  }
  func testMainNavigationLabelsAndSelection() throws {
    try openSpeechFixture()
    XCTAssertEqual(javascript("window.checkMainNavigationLabels()")["passed"] as? Bool, true)
    XCTAssertTrue(server.texts.isEmpty)
  }
  func testMainNavigationOrderAndHiddenTab() throws {
    try openSpeechFixture()
    XCTAssertEqual(javascript("window.checkMainNavigationOrder()")["passed"] as? Bool, true)
    XCTAssertTrue(server.texts.isEmpty)
  }
  func testStartRecentReadingAndReturnToHome() throws {
    try openSpeechFixture()
    XCTAssertEqual(javascript("window.checkStartRecentReading()")["passed"] as? Bool, true)
    XCTAssertTrue(server.texts.isEmpty)
  }
  func testReaderRegexSearchAndChapterJump() throws {
    try openSpeechFixture()
    let result = javascript("window.checkReaderRegex()")
    XCTAssertEqual(result["invalid"] as? String, "无效的正则表达式")
    XCTAssertEqual(result["matches"] as? String, "已有正文|净化成功。")
    XCTAssertEqual(result["hit"] as? String, "净化成功。")
    XCTAssertEqual(result["remembered"] as? Bool, true)
    XCTAssertTrue(server.texts.isEmpty)
  }
  func testSelectionShareSheetCancellationAndRetry() throws {
    try openSpeechFixture()
    let result = javascript("""
      (async()=>{
        await window.seedUncachedSpeech();
        await window.selectSpeechText();
        const button=()=>[...document.querySelectorAll('.reader-selection button')].find(e=>e.textContent==='分享');
        for(const retry of [false,true]){
          const share=button();
          share.click();
          await new Promise(resolve=>setTimeout(resolve,0));
          const end=Date.now()+8000;
          while(share.isConnected&&(retry||share.disabled)){
            if(Date.now()>end)throw Error('Share sheet did not settle');
            await new Promise(resolve=>setTimeout(resolve,25));
          }
          if(!retry&&getSelection().toString()!=='正文')throw Error('Selection lost on cancel');
        }
        return {closed:!button()&&!document.querySelector('.selection-share')&&!getSelection().toString()};
      })()
      """)
    XCTAssertEqual(selectedTexts, ["正文", "正文"])
    XCTAssertEqual(result["closed"] as? Bool, true)
    XCTAssertTrue(server.texts.isEmpty)
  }
  func testSelectionSpeechRangeAndContinuation() throws {
    try openSpeechFixture()
    let selected = javascript("window.seedUncachedSpeech().then(()=>window.selectSpeechText())")
    XCTAssertEqual(selected["selected"] as? String, "正文")
    let button = "document.querySelector('.reader-selection [aria-keyshortcuts]')"
    XCTAssertEqual(javascript("({label:\(button).textContent})")["label"] as? String, "朗读")
    _ = javascript("\(button).click()")
    until("selection finishes", { self.server.texts.count == 1 && self.reader.snapshot()["state"] as? String == "ended" })
    XCTAssertEqual(server.texts, ["正文"])
    _ = javascript("document.querySelector('.read-aloud-panel [aria-label=停止]').click()")
    until("speech stops", { self.reader.snapshot()["state"] as? String == "idle" })
    let switched = javascript("""
      (async()=>{
        const closeBy=Date.now()+4000;
        while(document.querySelector('.read-aloud-panel')){
          if(Date.now()>closeBy)throw Error('Speech menu still open');
          await new Promise(resolve=>setTimeout(resolve,20));
        }
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        await window.selectSpeechText();
        const button=\(button);
        button.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
        const end=Date.now()+4000;
        while(button.textContent!=='连续朗读'){
          if(Date.now()>end)throw Error('Speech mode unchanged');
          await new Promise(resolve=>setTimeout(resolve,20));
        }
        return {selected:getSelection().toString()};
      })()
      """)
    XCTAssertEqual(try XCTUnwrap(switched["selected"] as? String), "正文")
    XCTAssertEqual(server.texts, ["正文"])
    _ = javascript("\(button).click()")
    until("continues to the next chapter", { self.reader.snapshot()["chapter"] as? Int == 2 && (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 20)
    XCTAssertEqual(Array(server.texts.prefix(3)), ["正文", "正文。", "下一章"])
    XCTAssertEqual(server.chapters, 1)
    _ = javascript("window.speechCommand('stop')")
  }
  func testUncachedChapterHTTPWorkersAndNativePlayback() throws {
    try openSpeechFixture()
    _ = javascript("window.seedUncachedSpeech('/chapter').then(()=>window.startUncachedSpeech())")
    until("missing chapter reaches real native audio", { self.reader.snapshot()["chapter"] as? Int == 2 && (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 20)
    _ = reader.command(["action": "pause"]); let count = server.requests; XCTAssertGreaterThan(reader.snapshot()["remaining"] as? Int ?? 0, 270)
    _ = reader.command(["action": "resume"]); until("chapter audio resumes", { self.reader.snapshot()["state"] as? String == "playing" }); XCTAssertEqual(server.requests, count)
    until("all chapters finish", { self.reader.snapshot()["state"] as? String == "ended" }, timeout: 25)
    XCTAssertEqual(server.chapters, 1); XCTAssertEqual(server.texts, ["缓存章", "已有正文。", "下一章", "净化成功。", "末章", "净化成功。"])
    let data = javascript("window.uncachedData()"), books = data["books"] as? [[String: Any]], book = books?.first { $0["id"] as? String == "public-uncached-speech" }
    XCTAssertEqual(book?["chapter"] as? Int, 3); XCTAssertEqual((book?["chapters"] as? [[String: Any]])?[2]["content"] as? String, "下一章\n我來到\n窗前。")
    XCTAssertEqual(javascript("window.uncachedRestore()")["defaultExcluded"] as? Bool, true)
    _ = javascript("window.startUncachedSpeech()"); until("restored cached chapter plays", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }); _ = javascript("window.speechCommand('stop')"); XCTAssertEqual(server.chapters, 1)
    _ = javascript("window.seedUncachedSpeech('/retry-chapter').then(()=>window.startUncachedSpeech()).then(()=>window.speechCommand('skip',{direction:1,chapter:true}))")
    until("missing chapter fails", { self.reader.snapshot()["state"] as? String == "error" }); XCTAssertEqual(reader.snapshot()["chapter"] as? Int, 2)
    _ = javascript("window.speechCommand('resume')"); until("retry actual native audio", { self.reader.snapshot()["chapter"] as? Int == 2 && (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 })
    _ = javascript("window.seedUncachedSpeech('/slow-chapter').then(()=>window.startUncachedSpeech()).then(()=>window.speechCommand('skip',{direction:1,chapter:true}))")
    until("slow request begins", { self.reader.snapshot()["loadingChapter"] as? Bool == true && self.reader.snapshot()["state"] as? String == "loading" });
    _ = javascript("new Promise(resolve=>setTimeout(()=>resolve({}),500))"); _ = reader.command(["action": "pause"]); until("native pause cancels text fetch", { self.server.cancellations == 1 })
    _ = javascript("window.speechCommand('stop')")
  }
  func testNativeRequestWindowAndParagraphPauseAfterBackupRestore() throws {
    try openSpeechFixture()
    _ = javascript("window.seedSpeechTiming('/timing','2/6500',1800,124)")
    let backup = javascript("window.timingRestore()")
    XCTAssertEqual(backup["restored"] as? Bool, true)
    XCTAssertEqual((backup["rule"] as? [String: Any])?["pauseDuration"] as? Int, 1800)
    XCTAssertTrue(server.timing.isEmpty)
    let startedAt = ProcessInfo.processInfo.systemUptime
    _ = javascript("window.startTimedSpeech()")
    func observe(_ description: String, _ test: () -> Bool, _ seconds: TimeInterval = 9) {
      let end = ProcessInfo.processInfo.systemUptime + seconds
      while !test() && ProcessInfo.processInfo.systemUptime < end { RunLoop.main.run(until: Date().addingTimeInterval(0.02)) }
      XCTAssertTrue(test(), description)
    }
    func waiting(_ kind: String) -> Bool { reader.snapshot()["waitingFor"] as? String == kind }
    func plays(_ index: Int) -> Bool { reader.snapshot()["index"] as? Int == index && (reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.04 }
    observe("AVAudioPlayer advances", { plays(0) }); observe("paragraph pause", { waiting("paragraph") })
    let gapStart = ProcessInfo.processInfo.systemUptime
    _ = reader.command(["action": "pause"])
    RunLoop.main.run(until: Date().addingTimeInterval(1.85))
    XCTAssertEqual(server.timing.count, 1); XCTAssertEqual(reader.snapshot()["state"] as? String, "paused")
    _ = reader.command(["action": "resume"]); XCTAssertTrue(waiting("paragraph"))
    observe("second paragraph plays after remaining pause", { plays(1) })
    let second = try XCTUnwrap(server.timing.last); XCTAssertGreaterThanOrEqual(second.1 - gapStart, 3.43)
    observe("next chapter waits for the rule's window", { waiting("rate") && self.reader.snapshot()["chapter"] as? Int == 1 })
    XCTAssertGreaterThan(reader.snapshot()["remaining"] as? Int ?? 0, 0)
    observe("first paragraph of next chapter plays", { plays(2) })
    let first = try XCTUnwrap(server.timing.first), third = try XCTUnwrap(server.timing.last)
    // Admission precedes URLSession connection setup and server receipt.
    XCTAssertLessThan(first.1 - startedAt, 1)
    XCTAssertGreaterThanOrEqual(third.1 - startedAt, 6.5)
    observe("last paragraph pause", { waiting("paragraph") }); let lastGap = ProcessInfo.processInfo.systemUptime
    observe("last paragraph plays", { plays(3) }); let fourth = try XCTUnwrap(server.timing.last)
    XCTAssertGreaterThanOrEqual(fourth.1 - lastGap, 1.65)
    observe("no trailing pause", { self.reader.snapshot()["state"] as? String == "ended" })
    XCTAssertEqual(server.timing.map { $0.0 }, ["甲。","乙。","丙。","丁。"])
    _ = javascript("window.startTimedSpeech()"); observe("same rule still held after restart", { waiting("rate") })
    _ = reader.command(["action":"skip","direction":1,"chapter":true])
    observe("skip changes target without bypassing rule", { waiting("rate") && self.reader.snapshot()["chapter"] as? Int == 1 })
    _ = javascript("window.speechCommand('settings',{settings:{engine:''}})")
    let remaining = max(0, 6.5 - (ProcessInfo.processInfo.systemUptime - third.1))
    RunLoop.main.run(until: Date().addingTimeInterval(remaining + 0.15))
    XCTAssertEqual(server.timing.count, 4); XCTAssertEqual(reader.snapshot()["state"] as? String, "paused")
  }
  func testMixedRequestChainOptionsNativeAudioRestoreAndCancellation() throws {
    try openSpeechFixture()
    XCTAssertEqual(javascript("window.seedRequestSpeech()")["unavailable"] as? String, "")
    XCTAssertEqual(server.requests, 0)
    _ = javascript("window.startRequestSpeech()")
    until("request chain native audio", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 15)
    _ = reader.command(["action":"pause"]); let count = server.requests
    RunLoop.main.run(until: Date().addingTimeInterval(0.5)); XCTAssertEqual(server.requests, count)
    _ = reader.command(["action":"resume"])
    until("both request chain segments end", { self.reader.snapshot()["state"] as? String == "ended" }, timeout: 10)
    XCTAssertEqual(server.chainAudio, ["请求甲&乙。", "请求第二段。"])
    _ = javascript("new Promise(resolve=>setTimeout(()=>resolve({}),250))")
    XCTAssertEqual(javascript("window.restoreRequestSpeech()")["restored"] as? Bool, true)
    _ = javascript("window.startRequestSpeech()")
    until("restored request chain audio", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 12)
    _ = javascript("window.seedRequestSpeech('form').then(()=>window.startRequestSpeech())")
    until("form request audio", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 12)
    _ = javascript("window.seedRequestSpeech('login').then(()=>window.startRequestSpeech())")
    until("request login expired", { (self.reader.snapshot()["error"] as? String ?? "").contains("登录已失效") })
    XCTAssertTrue(javascript("window.requestSpeechState()").isEmpty)
    _ = javascript("window.loginRequestSpeech().then(()=>window.speechCommand('settings',{settings:{engine:'http:127'}})).then(()=>window.speechCommand('resume'))")
    until("request login recovered", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 12)
    _ = javascript("window.seedRequestSpeech('retry').then(()=>window.startRequestSpeech())")
    until("request retry needed", { (self.reader.snapshot()["error"] as? String ?? "").contains("503") })
    XCTAssertTrue(javascript("window.requestSpeechState()").isEmpty)
    _ = javascript("window.speechCommand('resume')")
    until("request same segment retry", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 12)
    let cancelled = server.cancellations, audio = server.chainAudio.count
    _ = javascript("window.seedRequestSpeech('cancel').then(()=>window.startRequestSpeech())")
    until("request js waits on server", { self.server.chainSlowRequests == 1 })
    _ = reader.command(["action":"pause"])
    until("request js actually cancelled", { self.server.cancellations > cancelled })
    XCTAssertEqual(server.chainAudio.count, audio); XCTAssertEqual(server.chainInvalidRequests, 0)
    XCTAssertTrue(javascript("window.requestSpeechState()").isEmpty)
    _ = javascript("window.speechCommand('stop')")
  }
  func testBinaryResponseCheckLoginRestoreAndCancellation() throws {
    try openSpeechFixture()
    XCTAssertEqual(javascript("window.seedResponseSpeech()")["unavailable"] as? String, "")
    XCTAssertEqual(server.requests, 0)
    _ = javascript("window.startResponseSpeech()")
    until("binary checked native audio plays", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 15)
    until("both checked segments end", { self.reader.snapshot()["state"] as? String == "ended" }, timeout: 10)
    XCTAssertEqual(server.checkedAudio, ["响应第一段。", "响应第二段。"])
    _ = javascript("new Promise(resolve=>setTimeout(()=>resolve({}),250))")
    XCTAssertEqual(javascript("window.restoreResponseSpeech()")["restored"] as? Bool, true)
    _ = javascript("window.startResponseSpeech()")
    until("restored checked audio plays", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 12)
    _ = javascript("window.seedResponseSpeech('reject').then(()=>window.startResponseSpeech())")
    until("explicit check error", { (self.reader.snapshot()["error"] as? String ?? "").contains("公开拒绝") })
    XCTAssertTrue(javascript("window.responseSpeechState()").isEmpty)
    _ = javascript("window.seedResponseSpeech('login').then(()=>window.startResponseSpeech())")
    until("expired login rejected", { (self.reader.snapshot()["error"] as? String ?? "").contains("登录已失效") })
    _ = javascript("window.loginResponseSpeech().then(()=>window.speechCommand('settings',{settings:{engine:'http:126'}})).then(()=>window.speechCommand('resume'))")
    until("explicit login recovers audio", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 12)
    _ = javascript("window.seedResponseSpeech('retry').then(()=>window.startResponseSpeech())")
    until("server response error", { (self.reader.snapshot()["error"] as? String ?? "").contains("503") })
    _ = javascript("window.speechCommand('resume')")
    until("retry audio plays", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 12)
    let cancelled = server.cancellations
    _ = javascript("window.seedResponseSpeech('cancel').then(()=>window.startResponseSpeech())")
    until("actual response checker waits", { self.server.checkSlowRequests == 1 })
    XCTAssertEqual(reader.snapshot()["state"] as? String, "loading")
    _ = reader.command(["action":"pause"])
    until("native pause cancels response check", { self.server.cancellations > cancelled })
    XCTAssertTrue(javascript("window.responseSpeechState()").isEmpty)
    _ = javascript("window.speechCommand('stop')")
  }
  func testDynamicRequestLibraryNativeAudioRestoreAndCancellation() throws {
    try openSpeechFixture()
    XCTAssertEqual(javascript("window.seedScriptSpeech()")["unavailable"] as? String, "")
    XCTAssertEqual(server.requests, 0)
    _ = javascript("window.startScriptSpeech()")
    until("dynamic native audio advances", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 15)
    _ = reader.command(["action":"pause"]); let count = server.requests
    RunLoop.main.run(until: Date().addingTimeInterval(0.9)); XCTAssertEqual(server.requests, count)
    _ = reader.command(["action":"resume"])
    until("dynamic paragraphs finish", { self.reader.snapshot()["state"] as? String == "ended" }, timeout: 15)
    XCTAssertEqual(server.scriptAudio, ["甲&乙。", "第二段。", "第三段。"])
    XCTAssertEqual(server.scriptLibraries, 3); XCTAssertEqual(server.scriptTokens, 3)
    _ = javascript("new Promise(resolve=>setTimeout(()=>resolve({}),250))")
    XCTAssertEqual(javascript("window.restoreScriptSpeech()")["restored"] as? Bool, true)
    _ = javascript("window.startScriptSpeech()")
    until("restored dynamic audio", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 })
    _ = javascript("window.speechCommand('stop')")
    _ = javascript("window.seedScriptSpeech('/slow-script').then(()=>window.startScriptSpeech())")
    let tokens = server.scriptTokens, cancels = server.cancellations, audio = server.scriptAudio.count
    until("script waits for response", { self.reader.snapshot()["loadingRequest"] as? Bool == true && self.server.scriptSlowRequests == 1 })
    _ = reader.command(["action":"pause"]); until("native pause cancels script transport", { self.server.cancellations > cancels })
    XCTAssertEqual(server.scriptTokens, tokens); XCTAssertEqual(server.scriptAudio.count, audio)
    _ = javascript("window.seedScriptSpeech('/script-retry').then(()=>window.startScriptSpeech())")
    until("generated audio fails", { self.reader.snapshot()["state"] as? String == "error" }, timeout: 12)
    _ = javascript("window.speechCommand('resume')")
    until("same paragraph script retry plays", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }, timeout: 12)
    XCTAssertEqual(server.scriptAudio.last, "甲&乙。")
    _ = javascript("window.speechCommand('stop')")
  }
  private func start(_ path: String = "/audio", two: Bool = false) {
    let chunks: [[String: Any]] = [["text": "Public first", "chapter": 0, "start": 0, "end": 12, "title": "Public chapter"]] + (two ? [["text": "Public second", "chapter": 1, "start": 14, "end": 27, "title": "Second chapter"]] : [])
    let request: [String: Any] = ["url": "http://127.0.0.1:\(server.port)\(path)", "method": "GET", "headers": [String: String](), "contentType": "audio/wav"]
    _ = reader.command(["action": "start", "bookId": "public", "bookName": "Public HTTP speech", "chunks": chunks, "settings": ["engine": "http:121"], "audioRequests": chunks.map { _ in request }])
  }
  private func until(_ description: String, _ check: @escaping () -> Bool, timeout: TimeInterval = 8, file: StaticString = #filePath, line: UInt = #line) {
    let deadline = ProcessInfo.processInfo.systemUptime + timeout
    while !check() {
      if ProcessInfo.processInfo.systemUptime >= deadline {
        XCTFail("\(description): \(reader.snapshot())", file: file, line: line); return
      }
      // Predicate expectations can skip the entire 600 ms fixture playback window.
      RunLoop.main.run(until: Date().addingTimeInterval(0.01))
    }
  }
  func testActualAudioPauseResumeAndParagraphCompletion() {
    start(two: true); until("audio progresses", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 })
    _ = reader.command(["action": "pause"]); let paused = reader.snapshot(); XCTAssertEqual(paused["state"] as? String, "paused"); XCTAssertEqual(paused["position"] as? Int, 0); XCTAssertEqual(server.requests, 1)
    _ = reader.command(["action": "resume"]); until("second paragraph plays", { self.reader.snapshot()["index"] as? Int == 1 && self.reader.snapshot()["state"] as? String == "playing" && (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }); XCTAssertEqual(server.requests, 2)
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
  func testRealLoginCatalogEncryptedRestoreAndNativeAudio() throws {
    let file = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "http-login", withExtension: "html")); server.fixtureHTML = try Data(contentsOf: file)
    let configuration = WKWebViewConfiguration(); configuration.websiteDataStore = .nonPersistent(); configuration.userContentController.add(self, name: "httpLogin")
    let view = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 700), configuration: configuration); webView = view; view.navigationDelegate = self
    UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first?.windows.first?.rootViewController?.view.addSubview(view)
    // Navigation and module initialization can finish in either order.
    let loaded = XCTestExpectation(description: "HTTP login fixture loaded")
    let ready = XCTestExpectation(description: "HTTP login functions registered")
    fixtureLoaded = loaded
    fixtureResult = { value in if value["ready"] as? String == "http-login" { ready.fulfill() } }
    view.load(URLRequest(url: URL(string: "http://127.0.0.1:\(server.port)/fixture")!))
    guard XCTWaiter.wait(for: [loaded, ready], timeout: 60) == .completed else {
      throw NSError(domain: "SourceBrowserChecks", code: 3, userInfo: [NSLocalizedDescriptionKey: "HTTP login fixture did not become ready"])
    }
    let prepared = javascript("window.httpLoginNativeFlow('http://127.0.0.1:\(server.port)')", timeout: 20)
    let request = try XCTUnwrap(prepared["request"] as? [String: Any]), chunks = try XCTUnwrap(prepared["chunks"] as? [[String: Any]])
    XCTAssertEqual((request["headers"] as? [String: String])?["authorization"], "Bearer public")
    XCTAssertEqual((prepared["backup"] as? [String: Any])?["restored"] as? Bool, true)
    let baseline = server.requests
    _ = reader.command(["action": "start", "bookId": "public", "chunks": chunks, "settings": ["engine": "http:122"], "audioRequests": chunks.map { _ in request }])
    until("authenticated native audio advances", { (self.reader.snapshot()["audioSeconds"] as? Double ?? 0) > 0.1 }); XCTAssertEqual(server.requests, baseline + 1)
    _ = reader.command(["action": "pause"]); _ = reader.command(["action": "resume"]); XCTAssertEqual(server.requests, baseline + 1)
    until("authenticated second paragraph", { self.reader.snapshot()["index"] as? Int == 1 }); until("authenticated queue ended", { self.reader.snapshot()["state"] as? String == "ended" })
    XCTAssertEqual(server.requests, baseline + 2)
  }
  func testExpiredLoginCookieRejectedBeforeNetwork() {
    let baseline = server.requests
    let request: [String: Any] = ["url": "http://127.0.0.1:\(server.port)/audio", "method": "GET", "headers": ["Cookie": "sid=expired"], "credentialsExpireAt": Date().timeIntervalSince1970 * 1000 - 1000]
    _ = reader.command(["action": "start", "bookId": "public", "chunks": [["text": "Public", "start": 0, "end": 6, "chapter": 0]], "settings": ["engine": "http:122"], "audioRequests": [request]])
    XCTAssertEqual(reader.snapshot()["state"] as? String, "error"); XCTAssertEqual(server.requests, baseline)
    XCTAssertTrue((reader.snapshot()["error"] as? String ?? "").contains("过期"))
  }
}
