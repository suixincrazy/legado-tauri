import Foundation
import UIKit
import UniformTypeIdentifiers
import Tauri

final class LocalFolderPicker: NSObject, UIDocumentPickerDelegate {
  private let invoke: Invoke
  private let folders: LocalFolders
  private let done: () -> Void
  init(invoke: Invoke, folders: LocalFolders, done: @escaping () -> Void) { self.invoke=invoke; self.folders=folders; self.done=done }
  func present(_ host: UIViewController) {
    let picker=UIDocumentPickerViewController(forOpeningContentTypes:[.folder],asCopy:false)
    picker.delegate=self; host.present(picker,animated:true)
  }
  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { invoke.resolve(["json":"{\"directory\":null}"]); done() }
  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    defer { done() }
    guard let url=urls.first else { invoke.resolve(["json":"{\"directory\":null}"]); return }
    do {
      let value=try folders.select(url)
      let data=try JSONSerialization.data(withJSONObject:value)
      invoke.resolve(["json":String(decoding:data,as:UTF8.self)])
    } catch { invoke.reject(error.localizedDescription) }
  }
}

final class LocalFolders {
  private final class Session {
    let root: URL
    let scoped: Bool
    var files: [String:Opened]=[:]
    var closed=false
    init(_ root: URL, _ scoped: Bool) { self.root=root; self.scoped=scoped }
  }
  private struct Opened { let handle:FileHandle; let url:URL; let size:Int; let modified:Double }
  final class Request {
    let directory:String
    private let lock=NSLock()
    private var cancelled=false
    private var file:FileHandle?
    init(_ directory:String) { self.directory=directory }
    func check() throws { lock.lock(); let stopped=cancelled; lock.unlock(); if stopped { throw LocalFolders.failure("读取已取消") } }
    func attach(_ handle:FileHandle) throws {
      lock.lock(); file=handle; let stopped=cancelled; lock.unlock()
      if stopped { try? handle.close(); throw LocalFolders.failure("读取已取消") }
    }
    func cancel() { lock.lock(); cancelled=true; let handle=file; lock.unlock(); try? handle?.close() }
  }
  private let lock=NSLock()
  private var sessions:[String:Session]=[:]
  private var requests:[String:Request]=[:]
  let queue=DispatchQueue(label:"local-folder-read",qos:.userInitiated)
  private let keys:Set<URLResourceKey>=[.isDirectoryKey,.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey,.contentModificationDateKey]
  private func locked<T>(_ block:() throws -> T) rethrows -> T { lock.lock(); defer { lock.unlock() }; return try block() }
  static func failure(_ text:String)->NSError { NSError(domain:"LocalFolder",code:1,userInfo:[NSLocalizedDescriptionKey:text]) }
  private static func validName(_ name:String)->Bool { !name.isEmpty && name != "." && name != ".." && !name.contains("/") && !name.contains("\\") && !name.unicodeScalars.contains { $0.value<32 || $0.value==127 } }
  func select(_ root:URL) throws -> [String:Any] {
    let scoped=root.startAccessingSecurityScopedResource()
    do {
      let values=try root.resourceValues(forKeys:keys)
      guard values.isDirectory==true, values.isSymbolicLink != true else { throw Self.failure("请选择实际目录，不读取符号链接") }
      let id=UUID().uuidString
      locked { sessions[id]=Session(root,scoped) }
      return ["directory":id,"name":root.lastPathComponent]
    } catch { if scoped { root.stopAccessingSecurityScopedResource() }; throw error }
  }
  func begin(_ request:[String:Any]) throws -> Request {
    guard let id=request["requestId"] as? String, !id.isEmpty, id.count<=100, let directory=request["directory"] as? String else { throw Self.failure("无效的读取请求") }
    return try locked {
      guard requests[id]==nil else { throw Self.failure("重复的读取请求") }
      let work=Request(directory); requests[id]=work; return work
    }
  }
  func finish(_ request:[String:Any]) { if let id=request["requestId"] as? String { _=locked { requests.removeValue(forKey:id) } } }
  func control(_ request:[String:Any]) throws -> [String:Any] {
    guard let directory=request["directory"] as? String else { throw Self.failure("无效目录会话") }
    switch request["action"] as? String {
    case "cancel":
      if let id=request["requestId"] as? String, let work=locked({ requests[id] }), work.directory==directory { work.cancel() }
    case "closeFile":
      if let id=request["file"] as? String { let file=locked { sessions[directory]?.files.removeValue(forKey:id) }; try? file?.handle.close() }
    case "close": close(directory)
    default: throw Self.failure("未知操作")
    }
    return [:]
  }
  private func close(_ id:String) {
    let result:(Session?,[Request])=locked {
      let session=sessions.removeValue(forKey:id); session?.closed=true
      return (session,requests.values.filter { $0.directory==id })
    }
    result.1.forEach { $0.cancel() }
    if let session=result.0 {
      for file in session.files.values { try? file.handle.close() }
      if session.scoped { session.root.stopAccessingSecurityScopedResource() }
    }
  }
  deinit { Array(sessions.keys).forEach { close($0) } }
  private func path(_ request:[String:Any]) throws -> [String] {
    guard let parts=request["path"] as? [String], parts.count<=64, parts.allSatisfy(Self.validName) else { throw Self.failure("本地目录路径无效") }
    return parts
  }
  private func resolve(_ session:Session,_ parts:[String],_ work:Request) throws -> URL {
    try work.check()
    guard !locked({ session.closed }) else { throw Self.failure("目录已关闭") }
    var url=session.root
    let root=session.root.resolvingSymlinksInPath().standardizedFileURL.path
    for part in parts {
      url=url.appendingPathComponent(part)
      let info=try url.resourceValues(forKeys:[.isSymbolicLinkKey])
      let target=url.resolvingSymlinksInPath().standardizedFileURL.path
      guard info.isSymbolicLink != true, target.hasPrefix(root=="/" ? root : root+"/") else { throw Self.failure("不读取符号链接或目录外的文件") }
      try work.check()
    }
    return url
  }
  func execute(_ request:[String:Any],_ work:Request) throws -> [String:Any] {
    guard let session=locked({ sessions[work.directory] }) else { throw Self.failure("目录授权已结束，请重新选择") }
    try work.check()
    switch request["action"] as? String {
    case "list":
      let parts=try path(request), url=try resolve(session,parts,work)
      let children=try FileManager.default.contentsOfDirectory(at:url,includingPropertiesForKeys:Array(keys))
      guard children.count<=10000 else { throw Self.failure("目录超过 10000 项，请选择较小的目录") }
      var entries:[[String:Any]]=[]
      for child in children {
        try work.check()
        let info=try child.resourceValues(forKeys:keys), name=child.lastPathComponent
        if info.isSymbolicLink==true { continue }
        guard Self.validName(name) else { throw Self.failure("目录包含无效文件名") }
        _=try resolve(session,parts+[name],work)
        if info.isDirectory != true && info.isRegularFile != true { continue }
        entries.append(["path":parts+[name],"name":name,"directory":info.isDirectory==true,"size":info.isDirectory==true ? 0 : info.fileSize ?? 0,"modified":(info.contentModificationDate?.timeIntervalSince1970 ?? 0)*1000])
      }
      try work.check(); return ["entries":entries]
    case "open":
      let url=try resolve(session,path(request),work), info=try url.resourceValues(forKeys:keys)
      let size=info.fileSize ?? -1, modified=(info.contentModificationDate?.timeIntervalSince1970 ?? 0)*1000
      guard info.isRegularFile==true, ["txt","epub"].contains(url.pathExtension.lowercased()) else { throw Self.failure("仅支持 TXT 和文字 EPUB") }
      guard size>=0, size<=50*1024*1024 else { throw Self.failure("单本文件请小于 50 MB") }
      guard (request["size"] as? NSNumber)?.intValue==size, (request["modified"] as? NSNumber)?.doubleValue==modified else { throw Self.failure("文件已变化，请刷新后重试") }
      let handle=try FileHandle(forReadingFrom:url)
      do {
        try work.attach(handle); try work.check()
        let id=UUID().uuidString
        try locked { guard !session.closed else { throw Self.failure("目录已关闭") }; session.files[id]=Opened(handle:handle,url:url,size:size,modified:modified) }
        return ["file":id,"size":size]
      } catch { try? handle.close(); throw error }
    case "read":
      guard let id=request["file"] as? String, let file=locked({ session.files[id] }) else { throw Self.failure("文件读取已关闭") }
      try work.attach(file.handle); try work.check()
      let data=try file.handle.read(upToCount:256*1024) ?? Data()
      try work.check()
      if data.isEmpty {
        var current=file.url
        current.removeAllCachedResourceValues()
        let info=try current.resourceValues(forKeys:keys)
        guard info.isSymbolicLink != true, info.fileSize==file.size, (info.contentModificationDate?.timeIntervalSince1970 ?? 0)*1000==file.modified else { throw Self.failure("文件在读取期间变化，请刷新后重试") }
      }
      return ["base64":data.base64EncodedString()]
    default: throw Self.failure("未知的本地目录操作")
    }
  }
}
