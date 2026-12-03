import UIKit
import WebKit

class SourceBrowserController: UIViewController, WKNavigationDelegate, WKUIDelegate {
  private let request: [String: Any]
  private let completion: ([String: Any]) -> Void
  private var web: WKWebView!
  private let status = UILabel(), address = UILabel(), code = UITextField(), progress = UIProgressView(progressViewStyle: .default)
  private var observation: NSKeyValueObservation?, timeout: DispatchWorkItem?, captureWork: DispatchWorkItem?
  private var finished = false, pageFailed = false, visited = Set<String>()
  private var originalURL: URL?
  private var desktop = false, mobileAgent: String?
  private var rendersInBackground: Bool { request["mode"] as? String == "render" }
  init(request: [String: Any], completion: @escaping ([String: Any]) -> Void) { self.request = request; self.completion = completion; super.init(nibName: nil, bundle: nil) }
  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }
  func show(in host: UIViewController) {
    if rendersInBackground {
      host.addChild(self)
      view.frame = host.view.bounds
      view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      view.alpha = 0
      view.isUserInteractionEnabled = false
      view.accessibilityElementsHidden = true
      host.view.addSubview(view)
      didMove(toParent: host)
    } else {
      modalPresentationStyle = .fullScreen
      host.present(self, animated: true)
    }
  }
  override func viewDidLoad() {
    super.viewDidLoad(); view.backgroundColor = .systemBackground
    guard let text = request["url"] as? String, let url = URL(string: text), ["http", "https"].contains(url.scheme ?? "") else { DispatchQueue.main.async { self.finish(["error": "浏览器地址必须为 HTTP(S)"]) }; return }
    originalURL = url; visited.insert(url.absoluteString)
    let config = WKWebViewConfiguration(); config.websiteDataStore = .default()
    if let script = request["preloadJs"] as? String { config.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentEnd, forMainFrameOnly: true)) }
    web = WKWebView(frame: .zero, configuration: config); web.navigationDelegate = self; web.uiDelegate = self
    if rendersInBackground {
      web.frame = view.bounds; web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      view.addSubview(web)
    } else {
      let toolbar = UIStackView(); toolbar.axis = .horizontal; toolbar.distribution = .fillEqually
      for (title, selector) in [("关闭", #selector(cancel)), ("后退", #selector(back)), ("刷新", #selector(reload)), ("电脑版", #selector(toggleDesktop(_:))), ("完成", #selector(capture))] { let button = UIButton(type: .system); button.setTitle(title, for: .normal); button.addTarget(self, action: selector, for: .touchUpInside); toolbar.addArrangedSubview(button) }
      address.text = request["title"] as? String ?? "书源网页登录"; address.font = .preferredFont(forTextStyle: .headline); address.numberOfLines = 2
      status.font = .preferredFont(forTextStyle: .footnote); status.numberOfLines = 3
      code.placeholder = "输入验证码"; code.borderStyle = .roundedRect; code.isHidden = request["mode"] as? String != "code"
      let stack = UIStackView(arrangedSubviews: [toolbar, address, progress, status, web, code]); stack.axis = .vertical; stack.spacing = 6; stack.translatesAutoresizingMaskIntoConstraints = false
      view.addSubview(stack)
      NSLayoutConstraint.activate([stack.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 10), stack.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -10), stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor), stack.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -8), toolbar.heightAnchor.constraint(equalToConstant: 44)])
      web.setContentHuggingPriority(.defaultLow, for: .vertical)
      observation = web.observe(\.estimatedProgress, options: [.new]) { [weak self] web, _ in self?.progress.progress = Float(web.estimatedProgress) }
    }
    let headers = request["headers"] as? [String: String] ?? [:]
    if let ua = headers.first(where: { $0.key.lowercased() == "user-agent" })?.value { web.customUserAgent = ua }
    mobileAgent = web.customUserAgent
    let group = DispatchGroup()
    if let cookies = headers.first(where: { $0.key.lowercased() == "cookie" })?.value {
      for pair in cookies.split(separator: ";") {
        let parts = pair.split(separator: "=", maxSplits: 1).map(String.init)
        if parts.count == 2, let cookie = HTTPCookie(properties: [.domain: url.host ?? "", .path: "/", .name: parts[0].trimmingCharacters(in: .whitespaces), .value: parts[1], .secure: url.scheme == "https" ? "TRUE" : "FALSE"]) { group.enter(); web.configuration.websiteDataStore.httpCookieStore.setCookie(cookie) { group.leave() } }
      }
    }
    group.notify(queue: .main) { [weak self] in self?.loadOriginal() }
    let item = DispatchWorkItem { [weak self] in self?.finish(["error": "书源浏览器等待超时"]) }; timeout = item
    DispatchQueue.main.asyncAfter(deadline: .now() + (request["mode"] as? String == "render" ? 30 : 300), execute: item)
  }
  private func loadOriginal() {
    guard !finished, let url = originalURL else { return }; pageFailed = false; status.text = "正在加载…"
    if let html = request["html"] as? String { web.loadHTMLString(html, baseURL: url) }
    else { var req = URLRequest(url: url); for (key, value) in request["headers"] as? [String: String] ?? [:] { if key.lowercased() != "user-agent" { req.setValue(value, forHTTPHeaderField: key) } }; web.load(req) }
  }
  @objc private func cancel() { finish(["error": "已取消书源验证"]) }
  @objc private func back() { if web.canGoBack { web.goBack() } }
  @objc private func reload() { pageFailed = false; if web.url != nil { web.reload() } else { loadOriginal() } }
  @objc private func toggleDesktop(_ button: UIButton) { desktop.toggle(); button.setTitle(desktop ? "手机版" : "电脑版", for: .normal); web.customUserAgent = desktop ? "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15" : mobileAgent; loadOriginal() }
  @objc private func capture() {
    guard !finished else { return }
    if request["mode"] as? String == "code" { finish(["value": code.text ?? ""]); return }
    guard !pageFailed else { status.text = "网页尚未加载成功，请刷新重试。"; return }
    web.evaluateJavaScript(request["js"] as? String ?? "document.documentElement.outerHTML") { [weak self] value, error in
      guard let self = self, !self.finished else { return }
      if error != nil { self.status.text = "页面脚本执行失败，请刷新重试。"; if self.rendersInBackground { self.finish(["error": self.status.text!]) }; return }
      let final = self.web.url ?? self.originalURL!
      self.web.configuration.websiteDataStore.httpCookieStore.getAllCookies { cookies in
        var stored: [String: String] = [:]
        for text in self.visited.union([final.absoluteString]) {
          guard let url = URL(string: text), let host = url.host else { continue }
          let matched = cookies.filter { c in let domain = c.domain.hasPrefix(".") ? String(c.domain.dropFirst()) : c.domain; return (host == domain || host.hasSuffix("." + domain)) && url.path.hasPrefix(c.path) && (!c.isSecure || url.scheme == "https") }
          stored[text] = matched.map { "\($0.name)=\($0.value)" }.joined(separator: "; ")
        }
        DispatchQueue.main.async { self.finish(["value": ["url": final.absoluteString, "body": value.map { String(describing: $0) } ?? "", "status": 200, "cookie": stored[final.absoluteString] ?? "", "cookies": stored]]) }
      }
    }
  }
  private func finish(_ result: [String: Any]) {
    guard !finished else { return }; finished = true
    timeout?.cancel(); captureWork?.cancel(); observation?.invalidate()
    web?.navigationDelegate = nil; web?.uiDelegate = nil; web?.stopLoading()
    if parent != nil { willMove(toParent: nil); view.removeFromSuperview(); removeFromParent(); completion(result) }
    else if presentingViewController != nil { dismiss(animated: true) { self.completion(result) } }
    else { completion(result) }
  }
  func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { captureWork?.cancel(); pageFailed = false; status.text = "正在加载…" }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    if let url = webView.url { visited.insert(url.absoluteString) }; if !pageFailed { status.text = "页面已加载，登录后点击完成。" }
    if rendersInBackground && !pageFailed && !finished { captureWork?.cancel(); let item = DispatchWorkItem { [weak self] in self?.capture() }; captureWork = item; DispatchQueue.main.asyncAfter(deadline: .now() + 0.4, execute: item) }
  }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }
  private func failed(_ error: Error) { let e = error as NSError; if e.code == NSURLErrorCancelled { return }; pageFailed = true; status.text = "网页加载失败（\(e.code)）。请检查网络或代理后刷新。"; if request["mode"] as? String == "render" { finish(["error": status.text!]) } }
  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) { let scheme = action.request.url?.scheme ?? ""; decisionHandler(["http", "https", "about"].contains(scheme) ? .allow : .cancel) }
  func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
    if response.isForMainFrame, let http = response.response as? HTTPURLResponse, http.statusCode >= 400 { pageFailed = true; status.text = "网页返回 HTTP \(http.statusCode)，请稍后重试。"; if request["mode"] as? String == "render" { finish(["error": status.text!]) } }
    decisionHandler(.allow)
  }
  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? { if action.targetFrame == nil, let scheme = action.request.url?.scheme, ["http", "https"].contains(scheme) { webView.load(action.request) }; return nil }
}
