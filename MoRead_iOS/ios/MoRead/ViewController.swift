import UIKit
import WebKit
import UniformTypeIdentifiers

/// 墨悦 MoRead · iOS 原生外壳
/// 与 Android 版等价：只负责承载 WKWebView（本地 127.0.0.1 HTTP 服务提供前端资源）、
/// 原生网络代理、文件选择、分享、触感反馈与系统栏配色；阅读与书库逻辑都在 www 前端里。
final class ViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, UIDocumentPickerDelegate {

    private var webView: WKWebView!
    private var server: LocalServer?
    private var darkStatusIcons = false
    private var fullscreen = false
    private var pageReady = false
    private var toastLabel: UILabel?
    private var pickerCallbackId: Int = 0
    private var pickerActive = false

    private static let shimJS = #"""
    (function () {
      if (window.__moreadIosShim) return;
      window.__moreadIosShim = true;
      var pending = {};
      var seq = 1;
      function post(fn, args) {
        try { window.webkit.messageHandlers.moread.postMessage({ fn: fn, args: args || [] }); } catch (e) {}
      }
      window.AndroidBridge = {
        getVersion: function () { return "1.17"; },
        httpRequest: function (id, url, method, headersJson, body) {
          post("httpRequest", [id, String(url), String(method || "GET"), String(headersJson || "{}"), body == null ? null : String(body)]);
        },
        setSystemBars: function (a, b, c, d) { post("setSystemBars", [a || "", b || "", !!c, !!d]); },
        setFullscreen: function (on) { post("setFullscreen", [!!on]); },
        keepScreenOn: function (on) { post("keepScreenOn", [!!on]); },
        haptic: function () { post("haptic", []); },
        shareText: function (t, title) { post("shareText", [String(t || ""), String(title || "分享")]); },
        openExternal: function (url) { post("openExternal", [String(url || "")]); },
        toast: function (msg) { post("toast", [String(msg || "")]); },
        exitApp: function () {}
      };
      window.__iosPickNative = function (accept, multiple, cb) {
        var id = seq++;
        pending[id] = cb || function () {};
        post("pickFiles", [id, String(accept || ""), !!multiple]);
      };
      function b64ToU8(b64) {
        var bin = atob(String(b64 || ""));
        var u8 = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        return u8;
      }
      window.__iosPickResolve = function (id, list) {
        var cb = pending[id];
        if (!cb) return;
        delete pending[id];
        var files = [];
        try {
          for (var i = 0; i < (list || []).length; i++) {
            var f = list[i];
            files.push(new File([b64ToU8(f.b64)], f.name, { type: f.type || "application/octet-stream" }));
          }
        } catch (e) {}
        cb(files);
      };
    })();
    """#

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.906, green: 0.918, blue: 0.941, alpha: 1.0)

        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = false
        cfg.userContentController.addUserScript(WKUserScript(source: ViewController.shimJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        cfg.userContentController.add(self, name: "moread")

        webView = WKWebView(frame: view.bounds, configuration: cfg)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.showsVerticalScrollIndicator = false
        webView.scrollView.showsHorizontalScrollIndicator = false
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.906, green: 0.918, blue: 0.941, alpha: 1.0)
        view.addSubview(webView)

        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(appDidPause), name: UIApplication.willResignActiveNotification, object: nil)
        nc.addObserver(self, selector: #selector(appDidResume), name: UIApplication.didBecomeActiveNotification, object: nil)

        guard let www = Bundle.main.url(forResource: "www", withExtension: nil) else {
            showFatal("缺少内置资源目录 www")
            return
        }
        let srv = LocalServer(root: www)
        let port = srv.start()
        server = srv
        if port == 0 {
            showFatal("本地资源服务启动失败")
            return
        }
        let url = URL(string: "http://127.0.0.1:\(port)/index.html")!
        webView.load(URLRequest(url: url))
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        server?.stop()
    }

    private func showFatal(_ text: String) {
        let label = UILabel()
        label.text = text
        label.textColor = UIColor(white: 0.25, alpha: 1)
        label.font = UIFont.systemFont(ofSize: 15)
        label.textAlignment = .center
        label.numberOfLines = 0
        label.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(label)
        NSLayoutConstraint.activate([
            label.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            label.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            label.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 24),
            label.trailingAnchor.constraint(lessThanOrEqualTo: view.trailingAnchor, constant: -24),
        ])
    }

    // MARK: - 状态栏 / 全屏

    override var prefersStatusBarHidden: Bool { fullscreen }
    override var prefersHomeIndicatorAutoHidden: Bool { fullscreen }
    override var preferredStatusBarStyle: UIStatusBarStyle { darkStatusIcons ? .darkContent : .lightContent }

    private func hexColor(_ hex: String, fallback: UIColor) -> UIColor {
        var s = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.hasPrefix("#") { s.removeFirst() }
        if s.count == 8 { s.removeLast(2) }
        guard s.count == 6, let v = UInt32(s, radix: 16) else { return fallback }
        return UIColor(
            red: CGFloat((v >> 16) & 0xFF) / 255.0,
            green: CGFloat((v >> 8) & 0xFF) / 255.0,
            blue: CGFloat(v & 0xFF) / 255.0,
            alpha: 1.0
        )
    }

    // MARK: - WKNavigationDelegate

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow)
            return
        }
        let scheme = url.scheme?.lowercased() ?? ""
        if url.host == "127.0.0.1" || scheme == "about" || scheme == "data" || scheme == "blob" {
            decisionHandler(.allow)
            return
        }
        if scheme == "http" || scheme == "https" {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url, let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
        }
        return nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        pageReady = true
        webView.evaluateJavaScript("window.__androidResume&&window.__androidResume()", completionHandler: nil)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {}
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {}

    // MARK: - 生命周期

    @objc private func appDidPause() {
        guard pageReady else { return }
        webView.evaluateJavaScript("window.__androidPause&&window.__androidPause()", completionHandler: nil)
    }

    @objc private func appDidResume() {
        guard pageReady else { return }
        webView.evaluateJavaScript("window.__androidResume&&window.__androidResume()", completionHandler: nil)
    }

    // MARK: - 原生桥

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "moread", let body = message.body as? [String: Any], let fn = body["fn"] as? String else { return }
        let args = body["args"] as? [Any] ?? []
        switch fn {
        case "httpRequest":
            handleHttp(args)
        case "setSystemBars":
            let bgHex = (args.count > 0 ? args[0] as? String : nil) ?? "#E7EAF0"
            let dark = (args.count > 2 ? args[2] as? Bool : nil) ?? false
            let bg = hexColor(bgHex, fallback: UIColor(red: 0.906, green: 0.918, blue: 0.941, alpha: 1))
            view.backgroundColor = bg
            webView.backgroundColor = bg
            darkStatusIcons = dark
            overrideUserInterfaceStyle = dark ? .light : .dark
            setNeedsStatusBarAppearanceUpdate()
        case "setFullscreen":
            fullscreen = (args.first as? Bool) ?? false
            setNeedsStatusBarAppearanceUpdate()
            setNeedsUpdateOfHomeIndicatorAutoHidden()
        case "keepScreenOn":
            UIApplication.shared.isIdleTimerDisabled = (args.first as? Bool) ?? false
        case "haptic":
            let gen = UIImpactFeedbackGenerator(style: .light)
            gen.impactOccurred()
        case "shareText":
            let text = (args.count > 0 ? args[0] as? String : nil) ?? ""
            let title = (args.count > 1 ? args[1] as? String : nil) ?? "分享"
            let vc = UIActivityViewController(activityItems: [text], applicationActivities: nil)
            if let pop = vc.popoverPresentationController {
                pop.sourceView = view
                pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY - 80, width: 1, height: 1)
                pop.permittedArrowDirections = []
            }
            DispatchQueue.main.async { self.present(vc, animated: true, completion: nil) }
        case "openExternal":
            if let s = args.first as? String, let url = URL(string: s), let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" {
                DispatchQueue.main.async { UIApplication.shared.open(url, options: [:], completionHandler: nil) }
            }
        case "toast":
            if let msg = args.first as? String { showToast(msg) }
        case "pickFiles":
            let cbId = (args.count > 0 ? args[0] as? NSNumber : nil)?.intValue ?? 0
            let multiple = (args.count > 2 ? args[2] as? Bool : nil) ?? false
            presentPicker(callbackId: cbId, multiple: multiple)
        default:
            break
        }
    }

    private func showToast(_ msg: String) {
        DispatchQueue.main.async {
            self.toastLabel?.removeFromSuperview()
            let label = UILabel()
            label.text = msg
            label.textColor = .white
            label.font = UIFont.systemFont(ofSize: 13.5, weight: .medium)
            label.textAlignment = .center
            label.numberOfLines = 0
            label.backgroundColor = UIColor(white: 0.1, alpha: 0.86)
            label.layer.cornerRadius = 14
            label.layer.masksToBounds = true
            label.translatesAutoresizingMaskIntoConstraints = false
            self.view.addSubview(label)
            NSLayoutConstraint.activate([
                label.centerXAnchor.constraint(equalTo: self.view.centerXAnchor),
                label.bottomAnchor.constraint(equalTo: self.view.safeAreaLayoutGuide.bottomAnchor, constant: -96),
                label.widthAnchor.constraint(lessThanOrEqualTo: self.view.widthAnchor, constant: -56),
            ])
            let pad = UIEdgeInsets(top: 9, left: 16, bottom: 9, right: 16)
            let wrap = UIView()
            wrap.translatesAutoresizingMaskIntoConstraints = false
            // 直接用内边距容器会更复杂，这里用 attributedText 增加左右留白
            let para = NSMutableParagraphStyle()
            para.alignment = .center
            para.firstLineHeadIndent = pad.left
            para.headIndent = pad.left
            para.tailIndent = -pad.right
            label.attributedText = NSAttributedString(string: msg, attributes: [.paragraphStyle: para, .font: label.font as Any, .foregroundColor: UIColor.white])
            label.layer.cornerRadius = 14
            label.layoutMargins = UIEdgeInsets(top: 9, left: 16, bottom: 9, right: 16)
            let h = max(38, label.sizeThatFits(CGSize(width: self.view.bounds.width - 72, height: 200)).height + 18)
            label.heightAnchor.constraint(equalToConstant: h).isActive = true
            label.alpha = 0
            UIView.animate(withDuration: 0.22, animations: { label.alpha = 1 })
            self.toastLabel = label
            DispatchQueue.main.asyncAfter(deadline: .now() + 2.2) { [weak self, weak label] in
                guard let label = label, self?.toastLabel === label else { return }
                UIView.animate(withDuration: 0.3, animations: { label.alpha = 0 }, completion: { _ in label.removeFromSuperview() })
            }
        }
    }

    // MARK: - 文件选择

    private func presentPicker(callbackId: Int, multiple: Bool) {
        DispatchQueue.main.async {
            if self.pickerActive {
                self.finishPicker(id: callbackId, list: [])
                return
            }
            self.pickerActive = true
            self.pickerCallbackId = callbackId
            let picker: UIDocumentPickerViewController
            if #available(iOS 14.0, *) {
                picker = UIDocumentPickerViewController(forOpeningContentTypes: [UTType.item], asCopy: true)
            } else {
                picker = UIDocumentPickerViewController(documentTypes: ["public.data", "public.item"], in: .import)
            }
            picker.delegate = self
            picker.allowsMultipleSelection = multiple
            picker.modalPresentationStyle = .formSheet
            self.present(picker, animated: true, completion: nil)
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        let cbId = pickerCallbackId
        pickerActive = false
        guard !urls.isEmpty else {
            finishPicker(id: cbId, list: [])
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            var list: [[String: Any]] = []
            let maxBytes = 400 * 1024 * 1024
            for url in urls {
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                if let data = try? Data(contentsOf: url), data.count <= maxBytes {
                    let name = url.lastPathComponent
                    let ext = url.pathExtension.lowercased()
                    var mime = "application/octet-stream"
                    if #available(iOS 14.0, *) {
                        if let t = UTType(filenameExtension: ext), let m = t.preferredMIMEType { mime = m }
                    }
                    list.append(["name": name, "type": mime, "b64": data.base64EncodedString()])
                }
            }
            DispatchQueue.main.async {
                self.finishPicker(id: cbId, list: list)
            }
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        pickerActive = false
        finishPicker(id: pickerCallbackId, list: [])
    }

    private func finishPicker(id: Int, list: [[String: Any]]) {
        guard let data = try? JSONSerialization.data(withJSONObject: list, options: []), let json = String(data: data, encoding: .utf8) else {
            webView.evaluateJavaScript("window.__iosPickResolve&&window.__iosPickResolve(\(id),[])", completionHandler: nil)
            return
        }
        webView.evaluateJavaScript("window.__iosPickResolve&&window.__iosPickResolve(\(id),\(json))", completionHandler: nil)
    }

    // MARK: - HTTP 代理

    private func handleHttp(_ args: [Any]) {
        guard args.count >= 4 else { return }
        let id = (args[0] as? NSNumber)?.intValue ?? 0
        guard let urlStr = args[1] as? String, let url = URL(string: urlStr) else {
            resolveHttp(id: id, ok: false, status: 0, body: "", error: "无效的 URL")
            return
        }
        let method = ((args[2] as? String) ?? "GET").trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        let headersJson = (args[3] as? String) ?? "{}"
        let bodyStr: String? = args.count > 4 ? args[4] as? String : nil

        var b64Req = false
        var b64Res = false
        var headers: [String: String] = [:]
        if let hdata = headersJson.data(using: .utf8),
           let obj = try? JSONSerialization.jsonObject(with: hdata, options: []),
           let dict = obj as? [String: Any] {
            for (k, v) in dict {
                let lk = k.lowercased()
                let sv: String
                if let s = v as? String { sv = s } else if let n = v as? NSNumber { sv = n.stringValue } else { sv = "\(v)" }
                if lk == "x-moread-res-b64" { b64Res = sv == "1"; continue }
                if lk == "x-moread-req-b64" { b64Req = sv == "1"; continue }
                headers[k] = sv
            }
        }

        var req = URLRequest(url: url)
        req.httpMethod = method.isEmpty ? "GET" : method
        req.timeoutInterval = 65
        if method != "GET" && method != "HEAD" && method != "OPTIONS" {
            // OPTIONS 也可以无体；只有有请求体时才设置
        }
        var hasCT = false
        for (k, v) in headers {
            let lk = k.lowercased()
            if ["host", "connection", "content-length", "accept-encoding", "content-encoding"].contains(lk) { continue }
            if lk == "content-type" { hasCT = true }
            req.setValue(v, forHTTPHeaderField: k)
        }
        let m = req.httpMethod
        if m != "GET" && m != "HEAD" && bodyStr != nil {
            let data: Data?
            if b64Req {
                data = Data(base64Encoded: bodyStr ?? "", options: .ignoreUnknownCharacters)
            } else {
                data = (bodyStr ?? "").data(using: .utf8)
            }
            if let d = data {
                req.httpBody = d
                if !hasCT {
                    req.setValue(b64Req ? "application/octet-stream" : "application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
                }
            }
        }

        let session = URLSession(configuration: .ephemeral)
        let task = session.dataTask(with: req) { [weak self] data, response, error in
            defer { session.finishTasksAndInvalidate() }
            if let error = error {
                let ns = error as NSError
                if let http = response as? HTTPURLResponse, http.statusCode > 0 {
                    let rb = data ?? Data()
                    self?.completeHttp(id: id, status: http.statusCode, data: rb, b64Res: b64Res, errorText: "")
                } else {
                    self?.resolveHttp(id: id, ok: false, status: 0, body: "", error: "\(ns.localizedDescription)")
                }
                return
            }
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            self?.completeHttp(id: id, status: status, data: data ?? Data(), b64Res: b64Res, errorText: "")
        }
        task.resume()
    }

    private func completeHttp(id: Int, status: Int, data: Data, b64Res: Bool, errorText: String) {
        let ok = status >= 200 && status < 400
        let body: String
        if b64Res {
            body = data.base64EncodedString()
        } else {
            if let s = String(data: data, encoding: .utf8) {
                body = s
            } else {
                body = String(data: data, encoding: .isoLatin1) ?? ""
            }
        }
        resolveHttp(id: id, ok: ok, status: status, body: body, error: errorText)
    }

    private func resolveHttp(id: Int, ok: Bool, status: Int, body: String, error: String) {
        let dict: [String: Any] = [
            "ok": ok,
            "status": status,
            "body": body,
            "error": error,
        ]
        let json: String
        if let data = try? JSONSerialization.data(withJSONObject: dict, options: []), let s = String(data: data, encoding: .utf8) {
            json = s
        } else {
            json = "{\"ok\":false,\"status\":0,\"body\":\"\",\"error\":\"serialize failed\"}"
        }
        DispatchQueue.main.async {
            guard let wv = self.webView else { return }
            wv.evaluateJavaScript("window.__bridgeResolve&&window.__bridgeResolve(\(id),\(json))", completionHandler: nil)
        }
    }
}