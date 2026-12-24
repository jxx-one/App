import Foundation
import SwiftUI
import UIKit
import WebKit
import WidgetKit
import UniformTypeIdentifiers

// App Group 能力：主 App 与小组件共用的容器。
// 名字必须和 iOSWidget/WidgetSnapshotStore.swift 里的 PocketWidgetShared 保持一致。
enum PocketAppGroup {
    static let identifier = "group.com.dailypocket.app"
    static let snapshotFileName = "widget.json"
}

@MainActor
final class WebViewModel: ObservableObject {
    fileprivate weak var webView: WKWebView?
    fileprivate var isPageReady = false
    fileprivate var hasPendingActiveEvent = false

    func notifyPocketActive() {
        // A scene may become active before the local page finishes loading.
        guard isPageReady, let webView else {
            hasPendingActiveEvent = true
            return
        }
        dispatchPocketActive(to: webView)
    }

    fileprivate func pageDidFinishLoading() {
        isPageReady = true
        guard hasPendingActiveEvent, let webView else { return }
        hasPendingActiveEvent = false
        dispatchPocketActive(to: webView)
    }

    private func dispatchPocketActive(to webView: WKWebView) {
        // Dispatch a fixed event name. No page-provided value is interpolated into JavaScript.
        webView.evaluateJavaScript(
            "window.dispatchEvent(new Event('pocketactive'))",
            completionHandler: nil
        )
    }
}

// 深/浅两套网页底色：WKWebView 的 prefers-color-scheme 会自动跟随系统，
// 这里只需保证加载中、回弹和兜底页不露白。
private enum PocketWebBackground {
    static func color(for style: UIUserInterfaceStyle) -> UIColor {
        style == .dark
            ? UIColor(red: 18.0 / 255.0, green: 24.0 / 255.0, blue: 20.0 / 255.0, alpha: 1)
            : UIColor(red: 245.0 / 255.0, green: 246.0 / 255.0, blue: 241.0 / 255.0, alpha: 1)
    }

    static func hex(for style: UIUserInterfaceStyle) -> String {
        style == .dark ? "#121814" : "#F5F6F1"
    }

    static func fallbackHTML(for style: UIUserInterfaceStyle) -> String {
        let hex = hex(for: style)
        return "<!doctype html><html><head><meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\"><meta name=\"theme-color\" content=\"\(hex)\"><style>html,body{margin:0;min-height:100%;background:\(hex)}</style></head><body></body></html>"
    }
}

// 跟随系统外观实时刷新背景色，避免深色模式下闪白。
private final class PocketWebView: WKWebView {
    override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        guard traitCollection.hasDifferentColorAppearance(comparedTo: previousTraitCollection) else { return }
        backgroundColor = PocketWebBackground.color(for: traitCollection.userInterfaceStyle)
        scrollView.backgroundColor = backgroundColor
    }
}

struct WebViewScreen: UIViewRepresentable {
    @ObservedObject var model: WebViewModel

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.addScriptMessageHandler(
            PocketLedgerHandler(),
            contentWorld: .page,
            name: "ledger"
        )

        let webView = PocketWebView(frame: .zero, configuration: configuration)
        webView.backgroundColor = PocketWebBackground.color(for: webView.traitCollection.userInterfaceStyle)
        webView.scrollView.backgroundColor = webView.backgroundColor
        webView.isOpaque = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        // 固定缩放比例：捏合、双击都不改变页面大小。
        webView.scrollView.minimumZoomScale = 1
        webView.scrollView.maximumZoomScale = 1
        webView.scrollView.bouncesZoom = false
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
        webView.scrollView.delegate = context.coordinator
        webView.navigationDelegate = context.coordinator
        context.coordinator.model = model
        model.webView = webView

        if let indexURL = Bundle.main.url(forResource: "Web", withExtension: nil),
           FileManager.default.fileExists(atPath: indexURL.appendingPathComponent("index.html").path) {
            context.coordinator.allowedRootURL = indexURL.standardizedFileURL
            webView.loadFileURL(indexURL.appendingPathComponent("index.html"), allowingReadAccessTo: indexURL)
        } else {
            // The Web folder is installed later. Keep the temporary fallback local and blank.
            webView.loadHTMLString(
                PocketWebBackground.fallbackHTML(for: webView.traitCollection.userInterfaceStyle),
                baseURL: URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
            )
        }
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, UIScrollViewDelegate {
        var allowedRootURL: URL?
        weak var model: WebViewModel?

        // 返回 nil 表示不提供可缩放的视图，双保险禁用捏合缩放。
        func viewForZooming(in scrollView: UIScrollView) -> UIView? { nil }

        func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) {
            scrollView.setZoomScale(1, animated: false)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            model?.pageDidFinishLoading()
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = navigationAction.request.url else {
                decisionHandler(.cancel)
                return
            }
            decisionHandler(isAllowedLocalURL(url) ? .allow : .cancel)
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationResponse: WKNavigationResponse,
            decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
        ) {
            guard let url = navigationResponse.response.url else {
                decisionHandler(.cancel)
                return
            }
            decisionHandler(isAllowedLocalURL(url) ? .allow : .cancel)
        }

        private func isAllowedLocalURL(_ url: URL) -> Bool {
            guard url.isFileURL, let root = allowedRootURL else { return false }
            let path = url.standardizedFileURL.path
            let rootPath = root.path.hasSuffix("/") ? root.path : root.path + "/"
            return path == root.path || path.hasPrefix(rootPath)
        }
    }
}

private final class PocketDocumentPickerDelegate: NSObject, UIDocumentPickerDelegate {
    private let completionHandler: (String?, String?) -> Void

    init(completionHandler: @escaping (String?, String?) -> Void) {
        self.completionHandler = completionHandler
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let url = urls.first else {
            completionHandler(nil, "没有选择账本文件")
            return
        }
        do {
            let data = try Data(contentsOf: url)
            guard let text = String(data: data, encoding: .utf8) else {
                completionHandler(nil, "账本文件不是 UTF-8 文本")
                return
            }
            completionHandler(text, nil)
        } catch {
            completionHandler(nil, error.localizedDescription)
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        completionHandler("", nil)
    }
}

private final class PocketLedgerHandler: NSObject, WKScriptMessageHandlerWithReply {
    private let fileManager = FileManager.default
    private let fileName = "ledger.json"
    private var documentPickerDelegate: PocketDocumentPickerDelegate?

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping (Any?, String?) -> Void
    ) {
        guard let payload = message.body as? [String: Any],
              let operation = payload["op"] as? String else {
            replyHandler(nil, "Invalid ledger request")
            return
        }

        switch operation {
        case "load":
            do {
                guard fileManager.fileExists(atPath: storageURL.path) else {
                    replyHandler("", nil)
                    return
                }
                let data = try Data(contentsOf: storageURL)
                guard let json = String(data: data, encoding: .utf8) else {
                    throw LedgerError.invalidUTF8
                }
                replyHandler(json, nil)
            } catch {
                replyHandler(nil, error.localizedDescription)
            }

        case "save":
            guard let json = payload["data"] as? String,
                  let data = json.data(using: .utf8) else {
                replyHandler(nil, "Invalid ledger JSON string")
                return
            }
            do {
                _ = try JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
                let directory = storageURL.deletingLastPathComponent()
                try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
                try data.write(to: storageURL, options: [.atomic, .completeFileProtectionUnlessOpen])
                replyHandler(true, nil)
            } catch {
                replyHandler(nil, error.localizedDescription)
            }

        case "widget":
            // 网页层算好今日额度后，把快照写到 App Group 容器，并让小组件立即刷新。
            guard let json = payload["data"] as? String,
                  let data = json.data(using: .utf8) else {
                replyHandler(nil, "Invalid widget JSON string")
                return
            }
            do {
                _ = try JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
                guard let container = fileManager.containerURL(
                    forSecurityApplicationGroupIdentifier: PocketAppGroup.identifier
                ) else {
                    throw WidgetBridgeError.missingAppGroup
                }
                try fileManager.createDirectory(at: container, withIntermediateDirectories: true)
                let snapshotURL = container.appendingPathComponent(PocketAppGroup.snapshotFileName, isDirectory: false)
                // 小组件在锁屏后也可能被唤起渲染，因此使用默认保护级别（首次解锁后可读）。
                try data.write(to: snapshotURL, options: [.atomic])
                WidgetCenter.shared.reloadAllTimelines()
                replyHandler(true, nil)
            } catch {
                replyHandler(nil, error.localizedDescription)
            }

        case "pickBackup":
            // 网页层的“导入旧版数据”走这里：系统文档选择器读文本，再从 JS 回调交给 Book.restore 校验。
            guard let presenter = topViewController() else {
                replyHandler(nil, "无法打开文件选择器")
                return
            }
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.json, .plainText], asCopy: true)
            picker.allowsMultipleSelection = false
            let delegate = PocketDocumentPickerDelegate { text, error in
                if let error {
                    replyHandler(nil, error)
                } else {
                    replyHandler(text ?? "", nil)
                }
            }
            documentPickerDelegate = delegate
            picker.delegate = delegate
            presenter.present(picker, animated: true)

        default:
            replyHandler(nil, "Unsupported ledger operation")
        }
    }

    private func topViewController() -> UIViewController? {
        let windows = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }
        let window = windows.first { $0.isKeyWindow } ?? windows.first
        return Self.topViewController(from: window?.rootViewController)
    }

    private static func topViewController(from viewController: UIViewController?) -> UIViewController? {
        guard let viewController else { return nil }
        if let presented = viewController.presentedViewController {
            return topViewController(from: presented)
        }
        if let navigation = viewController as? UINavigationController {
            return topViewController(from: navigation.visibleViewController)
        }
        if let tab = viewController as? UITabBarController {
            return topViewController(from: tab.selectedViewController)
        }
        return viewController
    }

    private var storageURL: URL {
        let supportDirectory = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return supportDirectory.appendingPathComponent(fileName, isDirectory: false)
    }

    private enum LedgerError: LocalizedError {
        case invalidUTF8
        var errorDescription: String? { "Stored ledger is not valid UTF-8" }
    }

    private enum WidgetBridgeError: LocalizedError {
        case missingAppGroup
        var errorDescription: String? { "App Group container unavailable" }
    }
}
