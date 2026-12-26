import SwiftUI
import UniformTypeIdentifiers

struct SelectedRun {
    let stats: Run
    let archive: Archive
    let name: String
}

func kilometers(_ meters: Int) -> String {
    let fraction = String(format: "%03d", meters % 1000).replacingOccurrences(of: "0+$", with: "", options: .regularExpression)
    return String(meters / 1000) + (fraction.isEmpty ? "" : "." + fraction)
}

@MainActor final class Session: ObservableObject {
    @Published var selection: SelectedRun?
    @Published var proof: Milestone?
    @Published var status = "Choose a run or try the 6.4 km sample."
    @Published var issue: String?
    @Published var busy = false
    @Published var goalText = "5" { didSet { discardProof() } }
    @Published var wallet = "" { didSet { discardProof() } }
    @Published var chain = 46630 { didSet { discardProof() } }
    @Published var checked: Verified?
    @Published var archiveURL: URL?
    @Published var entered = ""
    @Published var showKey = false
    private let resources = Bundle.main.resourceURL!
    private lazy var engine = LocalEngine(resources: resources)
    private var savedFolder: URL?
    private var keyFolder: URL?
    var goal: Int? {
        let value = goalText.trimmingCharacters(in: .whitespaces).replacingOccurrences(of:",",with:".")
        guard value.range(of: #"^[0-9]{1,4}(?:[.][0-9]{1,3})?$"#, options: .regularExpression) != nil,
              let d = Double(value), d >= 0.001, d <= 1000 else { return nil }
        return Int((d * 1000).rounded())
    }
    var address: String? {
        let raw = wallet.trimmingCharacters(in: .whitespacesAndNewlines)
        guard raw.range(of: "^0x[0-9a-fA-F]{40}$", options: .regularExpression) != nil,
              raw != "0x" + String(repeating:"0",count:40) else { return nil }
        return raw.lowercased()
    }
    var eligible: Bool {
        guard let goal, let selection, address != nil else { return false }
        return selection.stats.distanceMeters >= goal
    }
    var guidance: String {
        guard let goal else { return "Choose 0.001 to 1,000 km in whole meters." }
        if let selected = selection, selected.stats.distanceMeters < goal { return "This run falls short of the goal." }
        if !wallet.isEmpty && address == nil { return "Check the 42-character public address." }
        return "Use a public address only. Never enter a private key."
    }
    func discardProof() {
        if proof != nil { status = "Your settings changed. Create a new proof." }
        proof = nil
    }
    func clear() {
        selection = nil
        entered = ""
        proof = nil
        showKey = false
        wallet = ""
        goalText = "5"
        chain = 46630
        checked = nil
        archiveURL = nil
        savedFolder = nil
        keyFolder = nil
        engine = LocalEngine(resources: resources)
        status = "Session cleared. Saved files remain on disk."
    }
    private func choose(_ title: String, extensions: [String]) -> URL? {
        let panel = NSOpenPanel()
        panel.title = title
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        panel.allowedContentTypes = extensions.compactMap { UTType(filenameExtension: $0) }
        return panel.runModal() == .OK ? panel.url : nil
    }
    private func perform(_ message: String, _ operation: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return }
        busy = true
        status = message
        Task {
            defer { busy = false }
            do { try await operation() }
            catch {
                issue = error.localizedDescription
                status = "No changes saved."
            }
        }
    }
    func load(sample: Bool) {
        let picked = sample ? resources.appendingPathComponent("sample-run.tcx") :
            choose("Choose a running activity", extensions:["fit","tcx","gpx"])
        guard let url = picked else { return }
        perform("Reading and encrypting this run…") { [self] in
            let data = try await Task.detached { try readBounded(url, limit: Archive.limit) }.value
            let name = sample ? "Synthetic sample.tcx" : url.lastPathComponent
            let stats = try await engine.read(data, name: name)
            let archive = try await Task.detached { try Archive.seal(data, name: name) }.value
            selection = SelectedRun(stats: stats, archive: archive, name: name)
            proof = nil
            savedFolder = nil
            keyFolder = nil
            showKey = false
            status = "Encrypted in memory. Save the archive and key separately."
        }
    }
    func chooseArchive() {
        archiveURL = choose("Choose a private .zkvault.json file", extensions: ["json"])
    }
    func restore(_ entered: String) {
        guard let url = archiveURL else { return }
        archiveURL = nil
        perform("Opening the archive on this Mac…") { [self] in
            let (archive, bytes, name) = try await Task.detached {
                let file = try readBounded(url, limit: Archive.maxJSON)
                let a = Archive(json: file, key: entered.trimmingCharacters(in: .whitespacesAndNewlines))
                let value = try a.open()
                return (a, value.data, value.name)
            }.value
            let run = try await engine.read(bytes, name: name)
            selection = SelectedRun(stats: run, archive: archive, name: name)
            proof = nil
            showKey = false
            savedFolder = url.deletingLastPathComponent().resolvingSymlinksInPath()
            keyFolder = nil
            status = "Restored in memory. No plaintext activity was saved."
        }
    }
    func prove() {
        guard eligible, let selection, let goal, let address else { return }
        perform("Creating and verifying your proof locally…") { [self] in
            proof = try await engine.prove(selection.stats, goal: goal, wallet: address, chain: chain)
            status = "Proof verified. Only share the milestone JSON or artwork."
        }
    }
    func verify() {
        guard let url = choose("Choose a public milestone", extensions:["json"]) else { return }
        perform("Checking the public milestone…") { [self] in
            checked = try await engine.check(readBounded(url, limit: 102400))
            status = "Public milestone verified locally."
        }
    }
    enum Export { case archive, key, json, art }
    func save(_ export: Export) {
        guard let selection else { return }
        let file: String
        let data: Data
        switch export {
        case .archive: file = "private-activity.zkvault.json"; data = selection.archive.json
        case .key: file = "zkstrava-recovery-key.txt"; data = Data((selection.archive.key + "\n").utf8)
        case .json:
            guard let proof, let goal else { return }
            file = "zkstrava-\(goal)m.milestone.json"
            data = Data(proof.json.utf8)
        case .art:
            guard let proof else { return }
            file = "private-miles.svg"
            data = Data(proof.svg.utf8)
        }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = file
        panel.canCreateDirectories = true
        if export == .key { panel.message = "Keep this key private. Store it apart from your encrypted archive." }
        guard panel.runModal() == .OK, let url = panel.url else { return }
        let folder = url.deletingLastPathComponent().resolvingSymlinksInPath()
        if (export == .key && savedFolder == folder) || (export == .archive && keyFolder == folder) {
            issue = "Choose a separate folder for your recovery key and activity archive."
            return
        }
        do {
            if export == .key || export == .archive {
                // Keep private exports owner-only, including while they are written.
                let staging = try FileManager.default.url(for: .itemReplacementDirectory, in: .userDomainMask,
                                                         appropriateFor: url, create: true)
                defer { try? FileManager.default.removeItem(at: staging) }
                let staged = staging.appendingPathComponent("private-export")
                guard FileManager.default.createFile(atPath: staged.path, contents: nil,
                                                     attributes: [.posixPermissions: 0o600]) else {
                    throw LocalError("Cannot create a private file here.")
                }
                let handle = try FileHandle(forWritingTo: staged)
                do { try handle.write(contentsOf: data); try handle.close() }
                catch { try? handle.close(); throw error }
                if FileManager.default.fileExists(atPath: url.path) {
                    _ = try FileManager.default.replaceItemAt(url, withItemAt: staged, options: [.usingNewMetadataOnly])
                } else {
                    try FileManager.default.moveItem(at: staged, to: url)
                }
            } else {
                try data.write(to: url, options: [.atomic])
            }
            if export == .key { keyFolder = folder }
            if export == .archive { savedFolder = folder }
            status = export == .key ? "Key saved. Anyone with both files can read your run." : "Saved \(url.lastPathComponent)."
        } catch { issue = error.localizedDescription }
    }
}
