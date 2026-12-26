import Foundation
import CryptoKit

struct Archive: Sendable {
    let json: Data
    let key: String
    static let limit = 20 * 1024 * 1024
    static let block = 65536
    static let maxJSON = ((limit + 1024 + block + 26) / 3) * 4 + 1024
    static let schema = "zkstrava-encrypted-activity/v2"
    private static let context = Data((schema + "|AES-256-GCM|pad64k").utf8)
    private static func keyString(_ raw: Data) -> String {
        raw.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
    static func seal(_ data: Data, name: String) throws -> Archive {
        let filename = Data(name.utf8)
        guard (1...limit).contains(data.count), filename.count <= 1024 else {
            throw LocalError("Choose a file up to 20 MiB with a shorter name.")
        }
        let key = SymmetricKey(size: .bits256)
        var content = Data()
        for count in [filename.count, data.count] {
            var n = UInt32(count).bigEndian
            withUnsafeBytes(of: &n) { content.append(contentsOf: $0) }
        }
        content.append(filename)
        content.append(data)
        content.append(Data(count: (block - content.count % block) % block))
        defer { content.resetBytes(in: 0..<content.count) }
        let box = try AES.GCM.seal(content, using: key, authenticating: context)
        let fields = ["schema": schema, "cipher":"AES-256-GCM", "padding":"pad64k",
                      "iv": Data(box.nonce).base64EncodedString(),
                      "ciphertext": (box.ciphertext + box.tag).base64EncodedString()]
        return Archive(json: try JSONSerialization.data(withJSONObject: fields, options: [.withoutEscapingSlashes]),
                       key: key.withUnsafeBytes { keyString(Data($0)) })
    }
    func open() throws -> (data: Data, name: String) {
        let invalid = LocalError("Choose a valid encrypted zkStrava v2 archive.")
        let normalized = key.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        guard key.utf8.count == 43, let raw = Data(base64Encoded: normalized + "="),
              raw.count == 32, Self.keyString(raw) == key else {
            throw LocalError("Enter the 43-character recovery key.")
        }
        guard json.count <= Self.maxJSON,
              let fields = try? JSONSerialization.jsonObject(with: json) as? [String:String],
              fields.count == 5, fields["schema"] == Self.schema,
              fields["cipher"] == "AES-256-GCM", fields["padding"] == "pad64k",
              let ivString = fields["iv"], let iv = Data(base64Encoded: ivString), iv.count == 12,
              iv.base64EncodedString() == ivString, let encoded = fields["ciphertext"],
              let encrypted = Data(base64Encoded: encoded), encrypted.base64EncodedString() == encoded,
              (Self.block + 16...Self.limit + Self.block + 16).contains(encrypted.count),
              (encrypted.count - 16) % Self.block == 0 else { throw invalid }
        let box = try AES.GCM.SealedBox(nonce: AES.GCM.Nonce(data: iv), ciphertext: encrypted.dropLast(16), tag: encrypted.suffix(16))
        guard var bytes = try? AES.GCM.open(box, using: SymmetricKey(data: raw), authenticating: Self.context) else {
            throw LocalError("Unable to open this archive. Check the recovery key and file.")
        }
        defer { bytes.resetBytes(in: 0..<bytes.count) }
        let a = bytes.prefix(4).reduce(0) { $0 * 256 + Int($1) }
        let b = bytes[4..<8].reduce(0) { $0 * 256 + Int($1) }
        guard a <= 1024, (1...Self.limit).contains(b), 8 + a + b <= bytes.count,
              let name = String(data: bytes[8..<(8 + a)], encoding: .utf8) else { throw invalid }
        return (bytes.subdata(in: (8 + a)..<(8 + a + b)), name)
    }
}

func readBounded(_ file: URL, limit: Int) throws -> Data {
    let meta = try file.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
    guard meta.isRegularFile == true, let size = meta.fileSize, (1...limit).contains(size) else {
        throw LocalError("That file is empty, too large or unreadable.")
    }
    let handle = try FileHandle(forReadingFrom: file)
    defer { try? handle.close() }
    guard let data = try handle.read(upToCount: limit + 1), data.count == size else {
        throw LocalError("Could not read a complete file. Try again.")
    }
    return data
}
