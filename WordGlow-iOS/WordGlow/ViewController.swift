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

        if let dir = Bundle.main.url(forResource: "WebAssets", withExtension: nil) {
            let index = dir.appendingPathComponent("index.html")
            webView.loadFileURL(index, allowingReadAccessTo: dir)
        }
    }

    private static func jsString(_ s: String) -> String {
        let data = try? JSONSerialization.data(withJSONObject: s, options: [])
        return String(data: data ?? Data("\"\"".utf8), encoding: .utf8) ?? "\"\""
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard let args = message.body as? [Any], let method = args[0] as? String else { return }
        switch method {
        case "speak":
            guard args.count >= 2, let text = args[1] as? String else { return }
            let rate = args.count >= 3 ? (args[2] as? Double ?? 0.85) : 0.85
            speak(text, rate: rate)
        case "vibrate":
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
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
