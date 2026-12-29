import UIKit

private enum IconPackFile {
  static func stage(name: String, base64: String) throws -> URL {
    guard name.utf8.count <= 244, name.count > 4, name.hasSuffix(".zip"), !name.hasPrefix("."),
          !name.contains("/"), !name.contains("\\"), name.rangeOfCharacter(from: .controlCharacters) == nil,
          base64.utf8.count <= 1400000, let data = Data(base64Encoded: base64),
          data.count <= 1024 * 1024, data.starts(with: [0x50,0x4b,0x03,0x04]) else {
      throw NSError(domain: "IconPack", code: 1, userInfo: [NSLocalizedDescriptionKey: "图集 ZIP 无效"])
    }
    let manager = FileManager.default
    let directory = manager.temporaryDirectory.appendingPathComponent("legado-icons-" + UUID().uuidString, isDirectory: true)
    try manager.createDirectory(at: directory, withIntermediateDirectories: false)
    let file = directory.appendingPathComponent(name)
    do { try data.write(to: file, options: .atomic); return file }
    catch { try? manager.removeItem(at: directory); throw error }
  }
}

@MainActor
final class IconPackTransfer: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
  private var completion: ((Bool, Error?) -> Void)?
  private(set) var file: URL?

  func start(action: String, name: String, base64: String, host: UIViewController, completion: @escaping (Bool, Error?) -> Void) {
    guard self.completion == nil, action == "export" || action == "share" else {
      completion(false, NSError(domain: "IconPack", code: 2, userInfo: [NSLocalizedDescriptionKey: "图集操作不可用"]))
      return
    }
    self.completion = completion
    DispatchQueue.global(qos: .userInitiated).async {
      let result = Result { try IconPackFile.stage(name: name, base64: base64) }
      DispatchQueue.main.async {
        do {
          let file = try result.get()
          self.file = file
          guard host.viewIfLoaded?.window != nil, host.presentedViewController == nil else {
            self.finish(false, NSError(domain: "IconPack", code: 3, userInfo: [NSLocalizedDescriptionKey: "请先关闭其他窗口"]))
            return
          }
          if action == "share" {
            let sheet = shareSheet(item: file, title: "分享底栏图集", host: host) { completed, error in
              self.finish(completed, error)
            }
            host.present(sheet, animated: true)
          } else {
            let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
            picker.delegate = self
            picker.modalPresentationStyle = .fullScreen
            host.present(picker, animated: true)
            picker.presentationController?.delegate = self
          }
        } catch { self.finish(false, error) }
      }
    }
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { finish(false) }
  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { finish(!urls.isEmpty) }
  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { finish(false) }
  private func finish(_ completed: Bool, _ error: Error? = nil) {
    guard let callback = completion else { return }
    completion = nil
    if let file = file { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
    file = nil
    callback(completed, error)
  }
}
