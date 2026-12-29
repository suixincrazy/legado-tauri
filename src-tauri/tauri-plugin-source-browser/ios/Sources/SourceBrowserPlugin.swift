import Tauri
import UIKit
import WebKit

struct BrowserArgs: Decodable { let payload: String }
class SourceBrowserPlugin: Plugin {
  private var coverImages: CoverImages?
  @objc override public func load(webview: WKWebView) { coverImages=CoverImages(web:webview) }
  private var browser: SourceBrowserController?
  private var readerBrightness: CGFloat?
  private var sharing = false
  private var iconTransfer: IconPackTransfer?
  private var scanner: QrScannerController?
  private var backupPicker: BackupDirectoryPicker?
  private var folderPicker: LocalFolderPicker?
  private let localFolders=LocalFolders()
  private lazy var readAloud = ReadAloud()
  @objc public func open(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(BrowserArgs.self)
    guard let data = args.payload.data(using: .utf8), let request = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { invoke.reject("Invalid browser request"); return }
    DispatchQueue.main.async {
      if request["mode"] as? String == "localFolder" {
        if request["action"] as? String == "pick" {
          guard self.folderPicker==nil, let host=self.manager.viewController else { invoke.reject("目录选择窗口已经打开"); return }
          let picker=LocalFolderPicker(invoke:invoke,folders:self.localFolders) { self.folderPicker=nil }
          self.folderPicker=picker; picker.present(host)
        } else if ["cancel","close","closeFile"].contains(request["action"] as? String ?? "") {
          do { let result=try self.localFolders.control(request); let data=try JSONSerialization.data(withJSONObject:result); invoke.resolve(["json":String(decoding:data,as:UTF8.self)]) }
          catch { invoke.reject(error.localizedDescription) }
        } else {
          do {
            let work=try self.localFolders.begin(request)
            self.localFolders.queue.async {
              defer { self.localFolders.finish(request) }
              do { let result=try self.localFolders.execute(request,work); let data=try JSONSerialization.data(withJSONObject:result); invoke.resolve(["json":String(decoding:data,as:UTF8.self)]) }
              catch { invoke.reject(error.localizedDescription) }
            }
          } catch { invoke.reject(error.localizedDescription) }
        }
        return
      }
      if request["mode"] as? String == "coverNetwork" {
        let value=self.coverImages?.network() ?? ["online":false,"wifi":false]
        let bytes=try! JSONSerialization.data(withJSONObject:["value":value])
        invoke.resolve(["json":String(decoding:bytes,as:UTF8.self)]); return
      }
      if request["mode"] as? String == "coverImage" {
        guard let covers=self.coverImages else { invoke.reject("Cover service unavailable"); return }
        covers.load(request) { result in
          switch result {
          case .success(let value):
            if let bytes=try? JSONSerialization.data(withJSONObject:["value":value]) { invoke.resolve(["json":String(decoding:bytes,as:UTF8.self)]) }
            else { invoke.reject("Invalid cover response") }
          case .failure(let error): invoke.reject(error.localizedDescription)
          }
        }
        return
      }
      if request["mode"] as? String == "backupDirectory" {
        if request["action"] as? String == "pick" {
          guard self.backupPicker == nil, let host = self.manager.viewController else { invoke.reject("目录选择窗口已经打开"); return }
          let picker = BackupDirectoryPicker(invoke:invoke) { self.backupPicker = nil }
          self.backupPicker = picker; picker.present(host)
        } else {
          DispatchQueue.global(qos:.userInitiated).async {
            do { let result = try BackupDirectory.execute(request); let data = try JSONSerialization.data(withJSONObject:result); invoke.resolve(["json":String(decoding:data,as:UTF8.self)]) }
            catch { invoke.reject(error.localizedDescription) }
          }
        }
        return
      }
      if request["mode"] as? String == "qrCancel" {
        self.scanner?.finish(nil)
        invoke.resolve(["json": "{\"value\":null}"]); return
      }
      if request["mode"] as? String == "qrScan" {
        guard self.scanner == nil, let host = self.manager.viewController else { invoke.reject("扫描窗口已经打开"); return }
        let scanner = QrScannerController { text in
          self.scanner = nil
          let value: Any = text.map { $0 as Any } ?? NSNull()
          if let bytes = try? JSONSerialization.data(withJSONObject: ["value": value]), let json = String(data: bytes, encoding: .utf8) { invoke.resolve(["json": json]) }
          else { invoke.reject("Invalid QR result") }
        }
        self.scanner = scanner; scanner.modalPresentationStyle = .fullScreen
        host.present(scanner, animated: true); return
      }
      if request["mode"] as? String == "iconPack" {
        guard self.iconTransfer == nil, !self.sharing, let host = self.manager.viewController,
              let action = request["action"] as? String, let name = request["name"] as? String,
              let encoded = request["base64"] as? String else { invoke.reject("无法打开图集操作"); return }
        let transfer = IconPackTransfer()
        self.iconTransfer = transfer
        transfer.start(action: action, name: name, base64: encoded, host: host) { completed, error in
          self.iconTransfer = nil
          if let error = error { invoke.reject(error.localizedDescription) }
          else { invoke.resolve(["json": completed ? "{\"value\":true}" : "{\"value\":false}"]) }
        }
        return
      }
      if request["mode"] as? String == "share" {
        guard !self.sharing, self.iconTransfer == nil else { invoke.reject("分享窗口已经打开"); return }
        guard let host = self.manager.viewController else { invoke.reject("无法打开分享窗口"); return }
        let text = request["text"] as? String ?? ""
        var item: Any = text, directory: URL?
        do {
          if let name = request["name"] as? String {
            guard !name.isEmpty && name != "." && name != ".." && !name.contains("/") && !name.contains("\\") else { invoke.reject("Invalid share filename"); return }
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent("legado-share-" + UUID().uuidString, isDirectory: true)
            directory = folder
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let file = folder.appendingPathComponent(name)
            let bytes: Data
            if let encoded = request["base64"] as? String {
              guard let decoded = Data(base64Encoded: encoded) else { throw NSError(domain: "Share", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid share data"]) }
              bytes = decoded
            } else { bytes = Data(text.utf8) }
            try bytes.write(to: file, options: .atomic)
            item = file
          }
          let sheet = shareSheet(item: item, title: request["title"] as? String ?? "分享", host: host) { completed, error in
            if let folder = directory { try? FileManager.default.removeItem(at: folder) }
            self.sharing = false
            if let error = error { invoke.reject(error.localizedDescription) }
            else { invoke.resolve(["json": completed ? "{\"value\":true}" : "{\"value\":false}"]) }
          }
          self.sharing = true
          host.present(sheet, animated: true)
        } catch {
          if let folder = directory { try? FileManager.default.removeItem(at: folder) }
          invoke.reject(error.localizedDescription)
        }
        return
      }
      if request["mode"] as? String == "clipboard" {
        let value: String
        switch request["action"] as? String {
        case "read": value = UIPasteboard.general.string ?? ""
        case "write": UIPasteboard.general.string = request["text"] as? String ?? ""; value = ""
        default: invoke.reject("Invalid clipboard action"); return
        }
        if let bytes = try? JSONSerialization.data(withJSONObject: ["value": value]), let json = String(data: bytes, encoding: .utf8) { invoke.resolve(["json": json]) }
        else { invoke.reject("Invalid clipboard response") }
        return
      }
      if request["mode"] as? String == "readAloud" {
        let result = self.readAloud.command(request)
        if let bytes = try? JSONSerialization.data(withJSONObject: result), let json = String(data: bytes, encoding: .utf8) { invoke.resolve(["json": json]) }
        else { invoke.reject("Invalid read aloud response") }
        return
      }
      if request["mode"] as? String == "readerScreen" {
        let active = request["active"] as? Bool ?? false
        UIApplication.shared.isIdleTimerDisabled = active && (request["keepScreenOn"] as? Bool ?? false)
        if active && self.readerBrightness == nil { self.readerBrightness = UIScreen.main.brightness }
        let brightness = request["brightness"] as? Double ?? -1
        if active && brightness >= 0 { UIScreen.main.brightness = CGFloat(min(1, max(0.01, brightness))) }
        else if let previous = self.readerBrightness { UIScreen.main.brightness = previous }
        if !active { self.readerBrightness = nil }
        if #available(iOS 16.0, *), let scene = self.manager.viewController?.view.window?.windowScene {
          let orientation = request["orientation"] as? String ?? "auto"
          let mask: UIInterfaceOrientationMask = !active || orientation == "auto" ? .all : orientation == "portrait" ? .portrait : .landscape
          scene.requestGeometryUpdate(.iOS(interfaceOrientations: mask)) { _ in }
        }
        invoke.resolve(["json": "{}"])
        return
      }
      if request["mode"] as? String == "clearCookies" {
        let hosts = (request["urls"] as? [String] ?? []).compactMap { URL(string: $0)?.host }
        let store = WKWebsiteDataStore.default().httpCookieStore
        store.getAllCookies { cookies in
          let group = DispatchGroup()
          for cookie in cookies {
            let domain = cookie.domain.hasPrefix(".") ? String(cookie.domain.dropFirst()) : cookie.domain
            if hosts.contains(where: { $0 == domain || $0.hasSuffix("." + domain) }) { group.enter(); store.delete(cookie) { group.leave() } }
          }
          group.notify(queue: .main) { invoke.resolve(["json": "{\"value\":\"\"}"]) }
        }
        return
      }
      guard self.browser == nil else { invoke.reject("已有书源网页正在打开"); return }
      guard let host = self.manager.viewController else { invoke.reject("无法打开书源窗口"); return }
      let browser = SourceBrowserController(request: request) { result in
        self.browser = nil
        guard let bytes = try? JSONSerialization.data(withJSONObject: result), let json = String(data: bytes, encoding: .utf8) else { invoke.reject("Invalid browser response"); return }
        invoke.resolve(["json": json])
      }
      self.browser = browser
      browser.show(in: host)
    }
  }
}

@_cdecl("init_plugin_source_browser")
public func initPlugin() -> Plugin { SourceBrowserPlugin() }
