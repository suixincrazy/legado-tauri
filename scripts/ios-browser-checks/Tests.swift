import XCTest
import WebKit
@testable import SourceBrowserHost

@MainActor
final class SourceBrowserTests: XCTestCase, WKNavigationDelegate, WKScriptMessageHandler {
  private var host: UIViewController!
  private var window: UIWindow!
  private var runtimeWebView: WKWebView?
  private var runtimeLoaded: XCTestExpectation?
  private var runtimeResult: (([String: Any]) -> Void)?

  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
    runtimeResult?(message.body as? [String: Any] ?? [:])
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    runtimeLoaded?.fulfill()
    runtimeLoaded = nil
  }

  private func checkRuntime(_ scenario: String) throws {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .nonPersistent()
    let webView = WKWebView(frame: host.view.bounds, configuration: configuration)
    runtimeWebView = webView
    host.view.addSubview(webView)
    host.view.layoutIfNeeded()
    let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "runtime", withExtension: "html"))
    let loaded = XCTestExpectation(description: "WebKit fixture ready")
    runtimeLoaded = loaded
    webView.navigationDelegate = self
    webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
    guard XCTWaiter.wait(for: [loaded], timeout: 60) == .completed else {
      throw NSError(domain: "SourceBrowserChecks", code: 1, userInfo: [NSLocalizedDescriptionKey: "WebKit fixture did not become ready: \(scenario)"])
    }
    configuration.userContentController.add(self, name: "runtimeCheck")
    defer {
      configuration.userContentController.removeScriptMessageHandler(forName: "runtimeCheck")
      runtimeResult = nil
    }
    let done = expectation(description: "runtime \(scenario)")
    let invoked = expectation(description: "runtime invocation \(scenario)")
    runtimeResult = { value in
      XCTAssertEqual(value["passed"] as? Bool, true, "Runtime \(scenario): \(value)")
      done.fulfill()
    }
    webView.evaluateJavaScript("window.runSourceRuntimeCheck('\(scenario)').then(value => window.webkit.messageHandlers.runtimeCheck.postMessage(value), error => window.webkit.messageHandlers.runtimeCheck.postMessage({error: String(error)})); null") { _, error in
      XCTAssertNil(error, "Runtime invocation \(scenario): \(String(describing: error))")
      invoked.fulfill()
    }
    wait(for: [invoked, done], timeout: 20)
  }

  func testScriptRuntimeRepeatedInitialization() throws { try checkRuntime("initialization-loop") }
  func testScriptRuntimeExecutesRulesAndAsyncHostRequests() throws { try checkRuntime("execution") }
  func testScriptRuntimeInterruptsUnboundedScripts() throws { try checkRuntime("timeout") }
  func testScriptRuntimeCancelsAsyncHostRequests() throws { try checkRuntime("cancel") }
  func testBookRuntimeCancelsTransportAndLibrary() throws { try checkRuntime("book-transport-cancel") }
  func testBookSearchAndDiscoveryCancellationAndPersistence() throws { try checkRuntime("book-search-cancel") }
  func testSearchShelfAndReadingRecordIndicators() throws { try checkRuntime("search-indicators") }
  func testShelfTagContentFilteringAndBack() throws { try checkRuntime("shelf-tag-content") }
  func testShelfRecentReadingCopyGesturesAndRemoval() throws { try checkRuntime("shelf-recent") }
  func testDiscoveryFastScrollingAndCategories() throws { try checkRuntime("discovery-fast-scroll") }
  func testShelfFastScrollingAndFiltering() throws { try checkRuntime("shelf-fast-scroll") }
  func testShelfTagColorsPreviewCycleAndBack() throws { try checkRuntime("shelf-tag-colors") }
  func testLibraryIntervalAndFilteredBatchScope() throws { try checkRuntime("library-interval") }
  func testLibraryTitleDetailsAndSelection() throws { try checkRuntime("library-title-detail") }
  func testLibraryGroupFilterSortAndBatchScope() throws { try checkRuntime("library-group-filter") }
  func testLibraryCatalogUpdateSelectionCancellationAndProgress() throws { try checkRuntime("library-catalog-update") }
  func testLibrarySourceChange() throws { try checkRuntime("library-source-change") }
  func testLibraryCoverPersistenceSelectionCancellationAndFailures() throws { try checkRuntime("library-cover-persistence") }
  func testLibraryCoverRestoreScopeConfirmationAndCustomCover() throws { try checkRuntime("library-cover-restore") }
  func testLibrarySourceCoverRestoreAndDefaultFallback() throws { try checkRuntime("library-source-cover-restore") }
  func testLibraryGroupManagerRenameAndReturn() throws { try checkRuntime("library-group-manager") }
  func testSearchSourceResultsPagingCancellationNavigationAndPersistence() throws { try checkRuntime("search-source-results") }
  func testSearchSourceGroupedLayoutPagingAndPersistence() throws { try checkRuntime("search-source-layout") }
  func testSearchResultPreviewCandidatesCancellationAndShelfPersistence() throws { try checkRuntime("search-result-preview") }
  func testSearchPreviewActionsStayVisibleDuringLoadFailureAndScroll() throws { try checkRuntime("search-preview-actions") }
  func testSearchResultsClearCancellationResetAndPersistence() throws { try checkRuntime("search-results-clear") }
  func testSearchHistoryFilteringClearConfirmationAndPersistence() throws { try checkRuntime("search-history") }
  func testSearchEmptyRecoveryPrecisionScopeErrorsAndPersistence() throws { try checkRuntime("search-empty-recovery") }
  func testSearchScopeCleanupSwitchingAndPersistence() throws { try checkRuntime("search-scope") }
  func testSourceDebuggerEntriesCancellationResponsesAndPersistence() throws { try checkRuntime("source-debugger") }
  func testSourceCheckCancellationSafeResultsAndPersistence() throws { try checkRuntime("source-check") }
  func testSourceCheckOptionsBranchesTimeoutAndPersistence() throws { try checkRuntime("source-check-options") }
  func testSourceKeywordSelectionDebugEntriesAndPersistence() throws { try checkRuntime("source-keyword") }
  func testSourceConcurrencyBoundsCancellationDeadlinesAndPersistence() throws { try checkRuntime("source-concurrency") }
  func testSourceQuickModeBranchesStateBoundCancellationAndPersistence() throws { try checkRuntime("source-quick-mode") }
  func testSourceCheckAnnotationsRetryCancellationAndPersistence() throws { try checkRuntime("source-check-annotations") }
  func testSearchRelevancePrecisionOriginsAndPersistence() throws { try checkRuntime("search-relevance") }
  func testDiscoveryCacheRefreshCancellationAndPersistence() throws { try checkRuntime("discovery-cache") }
  func testRssLibrariesExecuteBeforeHeadersAndRules() throws { try checkRuntime("rss-library") }
  func testRssLibraryTimeoutRetainsInterruptProtection() throws { try checkRuntime("rss-library-timeout") }
  func testRssLibraryDownloadCancellation() throws { try checkRuntime("rss-library-cancel") }
  func testRssSessionCookiesAndLoginCheck() throws { try checkRuntime("rss-session") }
  func testRssSessionRequestCancellation() throws { try checkRuntime("rss-session-cancel") }
  func testRssImageRulesAndResolvedAddresses() throws { try checkRuntime("rss-presentation") }
  func testRssRichContentUsesSafeResolvedMarkup() throws { try checkRuntime("rss-rich-content") }
  func testSubscriptionHttpTtsDefinitionsAndPersistence() throws { try checkRuntime("subscription-tts") }
  func testSubscriptionListScopedDeletionAndPersistence() throws { try checkRuntime("subscription-list") }
  func testSubscriptionEditConflictsOrderingAndPersistence() throws { try checkRuntime("subscription-edit") }
  func testSubscriptionTxtRulesAndPersistence() throws { try checkRuntime("subscription-txt") }
  func testSubscriptionThemeWithoutActivation() throws { try checkRuntime("subscription-theme") }
  func testSubscriptionDictionaryAndPersistence() throws { try checkRuntime("subscription-dictionary") }
  func testSubscriptionDetectionAndAtomicImport() throws { try checkRuntime("subscription-detection") }

  override func setUpWithError() throws {
    try super.setUpWithError()
    UIView.setAnimationsEnabled(false)
    window = UIWindow(frame: UIScreen.main.bounds)
    host = UIViewController()
    window.rootViewController = host
    window.makeKeyAndVisible()
    host.loadViewIfNeeded()
    window.layoutIfNeeded()
  }

  override func tearDown() {
    runtimeWebView?.stopLoading()
    runtimeWebView?.navigationDelegate = nil
    runtimeWebView?.removeFromSuperview()
    runtimeWebView = nil; runtimeLoaded = nil; runtimeResult = nil
    window.isHidden = true
    window = nil; host = nil
    UIView.setAnimationsEnabled(true)
    super.tearDown()
  }

  private func buttons(_ view: UIView) -> [UIButton] {
    (view as? UIButton).map { [$0] } ?? view.subviews.flatMap { buttons($0) }
  }

  func testBackgroundRenderReturnsHTMLWithoutPresentingOrTakingTouches() {
    let done = expectation(description: "render completes")
    var output: [String: Any] = [:]
    let browser = SourceBrowserController(request: ["mode":"render", "url":"https://example.com/chapter", "html":"<html><body><p>Public chapter</p></body></html>"]) { result in output = result; done.fulfill() }
    browser.show(in: host)
    XCTAssertNil(host.presentedViewController)
    XCTAssertTrue(browser.parent === host)
    XCTAssertEqual(browser.view.alpha, 0)
    XCTAssertFalse(browser.view.isUserInteractionEnabled)
    XCTAssertTrue(browser.view.accessibilityElementsHidden)
    XCTAssertTrue(browser.view.window === window)
    XCTAssertFalse(host.view.hitTest(CGPoint(x:100,y:100),with:nil)?.isDescendant(of:browser.view) ?? false)
    // Allow the controller's 30-second render deadline to report its own error.
    wait(for:[done],timeout:35)
    XCTAssertNil(output["error"])
    XCTAssertTrue(((output["value"] as? [String:Any])?["body"] as? String)?.contains("Public chapter") == true)
    XCTAssertNil(browser.parent)
    XCTAssertNil(browser.view.superview)
    XCTAssertNil(host.presentedViewController)
  }

  func testBackgroundRenderUsesSharedCookies() {
    let ready = expectation(description:"seed shared cookie")
    let store = WKWebsiteDataStore.default().httpCookieStore
    let cookie = HTTPCookie(properties:[.domain:"example.com",.path:"/",.name:"reader_check",.value:"shared"])!
    store.setCookie(cookie) { ready.fulfill() }
    wait(for:[ready],timeout:5)
    let done = expectation(description:"read shared cookie")
    var output: [String:Any] = [:]
    let browser = SourceBrowserController(request:["mode":"render","url":"https://example.com/chapter","html":"<html><body>Cookies</body></html>","js":"document.cookie"]) { output = $0; done.fulfill() }
    browser.show(in:host)
    wait(for:[done],timeout:10)
    let value = output["value"] as? [String:Any]
    XCTAssertTrue((value?["body"] as? String)?.contains("reader_check=shared") == true)
    XCTAssertTrue((value?["cookie"] as? String)?.contains("reader_check=shared") == true)
    let cleaned = expectation(description:"remove test cookie")
    store.delete(cookie) { cleaned.fulfill() }
    wait(for:[cleaned],timeout:5)
  }

  func testScriptFailureRemovesBackgroundViewAndCompletesOnce() {
    let done = expectation(description:"script error")
    done.assertForOverFulfill = true
    var output: [String:Any] = [:]
    let browser = SourceBrowserController(request:["mode":"render","url":"https://example.com/chapter","html":"<html><body>Fixture</body></html>","js":"throw new Error('fixture')"]) { output = $0; done.fulfill() }
    browser.show(in:host)
    wait(for:[done],timeout:10)
    XCTAssertNotNil(output["error"])
    XCTAssertNil(browser.parent)
    XCTAssertNil(browser.view.superview)
  }

  func testInvalidAddressCleansUpBackgroundController() {
    let done = expectation(description:"invalid address")
    var output: [String:Any] = [:]
    let browser = SourceBrowserController(request:["mode":"render","url":"file:///fixture"]) { output = $0; done.fulfill() }
    browser.show(in:host)
    wait(for:[done],timeout:5)
    XCTAssertNotNil(output["error"])
    XCTAssertNil(browser.parent)
    XCTAssertNil(browser.view.superview)
  }

  func testInteractiveLoginStillPresentsAndCancels() {
    let done = expectation(description:"user cancels login")
    var output: [String:Any] = [:]
    let browser = SourceBrowserController(request:["mode":"login","url":"https://example.com/login","html":"<html><body>Login fixture</body></html>"]) { output = $0; done.fulfill() }
    browser.show(in:host)
    XCTAssertTrue(host.presentedViewController === browser)
    XCTAssertEqual(browser.view.alpha,1)
    XCTAssertTrue(browser.view.isUserInteractionEnabled)
    let close = buttons(browser.view).first { $0.title(for:.normal) == "关闭" }
    XCTAssertNotNil(close)
    close?.sendActions(for:.touchUpInside)
    wait(for:[done],timeout:5)
    XCTAssertNotNil(output["error"])
    XCTAssertNil(host.presentedViewController)
  }

  func testInteractiveLoginCompletesWithCookiesAndRemovesPresentation() throws {
    let done = expectation(description:"login completes")
    done.assertForOverFulfill = true
    var output: [String:Any] = [:]
    let browser = SourceBrowserController(request:["mode":"login","url":"https://example.com/login","html":"<html><body>Public login</body></html>","headers":["Cookie":"rss_session=public"]]) { output = $0; done.fulfill() }
    browser.show(in:host)
    host.view.layoutIfNeeded(); browser.view.layoutIfNeeded()
    let finish = buttons(browser.view).first { $0.title(for:.normal) == "完成" }
    XCTAssertNotNil(finish)
    XCTAssertGreaterThanOrEqual(finish?.bounds.height ?? 0,44)
    func labels(_ view:UIView)->[UILabel] { (view as? UILabel).map { [$0] } ?? view.subviews.flatMap { labels($0) } }
    let loaded = expectation(for:NSPredicate { _,_ in labels(browser.view).contains { $0.text?.contains("页面已加载") == true } }, evaluatedWith:browser)
    guard XCTWaiter.wait(for:[loaded],timeout:60) == .completed else {
      throw NSError(domain:"SourceBrowserChecks",code:2,userInfo:[NSLocalizedDescriptionKey:"Login fixture did not become ready"])
    }
    finish?.sendActions(for:.touchUpInside)
    wait(for:[done],timeout:10)
    let result = output["value"] as? [String:Any]
    XCTAssertTrue((result?["cookie"] as? String)?.contains("rss_session=public") == true)
    XCTAssertNil(host.presentedViewController)
    let cleared = expectation(description:"clear public cookie")
    let store = WKWebsiteDataStore.default().httpCookieStore
    store.getAllCookies { cookies in
      let group = DispatchGroup()
      for cookie in cookies where cookie.name == "rss_session" { group.enter(); store.delete(cookie) { group.leave() } }
      group.notify(queue:.main) { cleared.fulfill() }
    }
    wait(for:[cleared],timeout:5)
  }
}
