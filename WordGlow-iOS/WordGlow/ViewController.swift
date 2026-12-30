import UIKit
import WebKit
import AVFoundation

final class ViewController: UIViewController, WKScriptMessageHandler {
    private var webView: WKWebView!
    private let synthesizer = AVSpeechSynthesizer()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.96, green: 0.97, blue: 0.99, alpha: 1.0)
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        try? AVAudioSession.sharedInstance().setActive(true)

        let config = WKWebViewConfiguration()
        let content = WKUserContentController()
        content.add(self, name: "AndroidBridge")

        // 注入 JS 桥接，让与 Android 共用的 app.js 在 iOS 上也能调用原生 TTS / 震动 / 持久化
        let bridge = WKUserScript(
            source: """
            (function(){
              function call(method, args){
                try { window.webkit.messageHandlers.AndroidBridge.postMessage([method].concat(args || [])); } catch(e) {}
              }
              window.AndroidBridge = {
                speak: function(t, r){ call('speak', [String(t || ''), Number(r || 0.85)]); },
                vibrate: function(ms){ call('vibrate', []); },
                saveData: function(k, v){ call('saveData', [String(k), String(v)]); },
                loadData: function(k){ return ''; },
                toast: function(m){ call('toast', [String(m || '')]); },
                exitApp: function(){}
              };
            })();
            """,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        content.addUserScript(bridge)

        // 从 UserDefaults 预载学习进度，避免 WKWebView file:// 下 localStorage 被清理
        let saved = UserDefaults.standard.string(forKey: "wg_v1_english_state") ?? ""
        let preload = WKUserScript(
            source: "window.__WG_SAVED_STATE__ = \(Self.jsString(saved));",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        content.addUserScript(preload)
        config.userContentController = content
        config.preferences.javaScriptEnabled = true

        webView = WKWebView(frame: .zero, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.scrollView.bounces = false
        webView.allowsBackForwardNavigationGestures = false
        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])

        let dir = Bundle.main.url(forResource: "WebAssets", withExtension: nil)
            ?? Bundle.main.resourceURL?.appendingPathComponent("WebAssets")
        if let dir = dir {
            let index = dir.appendingPathComponent("index.html")
            if FileManager.default.fileExists(atPath: index.path) {
                webView.loadFileURL(index, allowingReadAccessTo: dir)
            } else {
                let html = "<html><body style='font-family:-apple-system;padding:24px'>资源缺失，请重新安装</body></html>"
                webView.loadHTMLString(html, baseURL: nil)
            }
        }
    }

    private static func jsString(_ s: String) -> String {
        let data = try? JSONSerialization.data(withJSONObject: s, options: [])
        return String(data: data ?? Data("\"\"".utf8), encoding: .utf8) ?? "\"\""
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard let args = message.body as? [Any], !args.isEmpty, let method = args[0] as? String else { return }
        switch method {
        case "speak":
            guard args.count >= 2, let text = args[1] as? String else { return }
            let rate = args.count >= 3 ? (args[2] as? Double ?? 0.85) : 0.85
            speak(text, rate: rate)
        case "vibrate":
            DispatchQueue.main.async {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
        case "saveData":
            if args.count >= 3, let key = args[1] as? String, let value = args[2] as? String {
                UserDefaults.standard.set(value, forKey: key)
            }
        case "toast":
            if args.count >= 2, let msg = args[1] as? String {
                DispatchQueue.main.async { [weak self] in
                    self?.webView.evaluateJavaScript("toast(\(Self.jsString(msg)))", completionHandler: nil)
                }
            }
        default:
            break
        }
    }

    private func speak(_ text: String, rate: Double) {
        synthesizer.stopSpeaking(at: .immediate)
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = AVSpeechSynthesisVoice(language: "en-US") ?? AVSpeechSynthesisVoice(language: "en")
        utterance.rate = Float(max(0.2, min(0.75, rate * 0.55)))
        utterance.pitchMultiplier = 1.0
        utterance.volume = 1.0
        synthesizer.speak(utterance)
    }
}
