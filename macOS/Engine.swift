import AppKit
import WebKit
import CryptoKit

struct LocalError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

struct Run: Decodable {
    let distanceMeters: Int
    let durationSeconds: Int?
    let format: String
}

struct Milestone: Decodable {
    let json: String
    let svg: String
}

struct Verified: Decodable {
    let goal: Int
    let wallet: String
    let chain: Int
}

/// A private, non-persistent execution context for the original activity parsers
/// and the same development circuit as the public verifier. It has no UI.
@MainActor
final class LocalEngine: NSObject, WKNavigationDelegate {
    private let view: WKWebView
    private let folder: URL
    private var loading: CheckedContinuation<Void, Error>?
    private var ready = false
    private let pin = [
        "wasm":"fe5b1742d550ecc90cf18d003e38660ddd4979c71f93de89d1ca40ee5911025c",
        "zkey":"c3536ee89d9d0c6573d22adcd2c07ba60f76515c19775687362d2c96139f1b6d",
        "vkey.json":"56134fcb0d6e2663672d8a824eb48c0b8f2129437aacdb470df19110d01fde4c"
    ]
    init(resources: URL) {
        folder = resources.appendingPathComponent("Engine", isDirectory: true)
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        view = WKWebView(frame: .zero, configuration: config)
        super.init()
        view.navigationDelegate = self
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let allowed = action.request.url?.standardizedFileURL.path == folder.appendingPathComponent("local.html").standardizedFileURL.path
        decisionHandler(action.request.url?.isFileURL == true && allowed ? .allow : .cancel)
    }
    private func finish(_ error: Error? = nil) {
        let waiter = loading
        loading = nil
        if let error { waiter?.resume(throwing: error) } else { waiter?.resume() }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { finish() }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { finish(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { finish(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        ready = false
        finish(LocalError("The local engine stopped. Try again."))
    }
    private func prepare() async throws {
        guard !ready else { return }
        guard loading == nil else { throw LocalError("The local engine is starting.") }
        var files = [String:String]()
        for (ext, hash) in pin {
            let name = "distance-threshold-v1-dev." + ext
            let data = try Data(contentsOf: folder.appendingPathComponent("zk/" + name))
            guard SHA256.hash(data: data).map({String(format:"%02x", $0)}).joined() == hash else {
                throw LocalError("A bundled proof file failed its integrity check.")
            }
            files[name] = data.base64EncodedString()
        }
        try await withCheckedThrowingContinuation { continuation in
            loading = continuation
            view.loadFileURL(folder.appendingPathComponent("local.html"), allowingReadAccessTo: folder)
        }
        let ok = try await view.callAsyncJavaScript("return localMiles.install(files)", arguments: ["files":files], in: nil, contentWorld: .page)
        guard ok as? Bool == true else { throw LocalError("The offline proof engine could not start.") }
        ready = true
    }
    private func perform<T: Decodable>(_ task: String, _ params: [String:Any]) async throws -> T {
        try await prepare()
        let script = """
        try { return JSON.stringify(await localMiles[operation](...inputs)) }
        catch (e) { return {problem: String(e.message || 'Could not read this file.')} }
        """
        let output = try await view.callAsyncJavaScript(script, arguments: params.merging(["operation":task]) { $1 }, in: nil, contentWorld: .page)
        if let error = output as? [String:String], let problem = error["problem"] { throw LocalError(problem) }
        guard let string = output as? String else { throw LocalError("No response from local engine.") }
        return try JSONDecoder().decode(T.self, from: Data(string.utf8))
    }
    func read(_ data: Data, name: String) async throws -> Run {
        let ext = (name as NSString).pathExtension.uppercased()
        guard ["FIT","TCX","GPX"].contains(ext), (1...20*1024*1024).contains(data.count) else {
            throw LocalError("Choose one FIT, TCX or GPX activity up to 20 MiB.")
        }
        return try await perform("read", ["inputs": [data.base64EncodedString(), ext]])
    }
    func prove(_ run: Run, goal: Int, wallet: String, chain: Int) async throws -> Milestone {
        try await perform("create", ["inputs": [run.distanceMeters, goal, wallet, chain] as [Any]])
    }
    func check(_ json: Data) async throws -> Verified {
        guard json.count <= 102400, let value = String(data: json, encoding: .utf8) else { throw LocalError("Choose a public milestone under 100 KiB.") }
        return try await perform("check", ["inputs":[value]])
    }
}
