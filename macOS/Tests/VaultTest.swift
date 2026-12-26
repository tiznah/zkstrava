import Foundation
@main struct TestVault {
    static func main() throws {
        let root = URL(fileURLWithPath: CommandLine.arguments[1])
        let data = try Data(contentsOf: URL(fileURLWithPath:"Resources/sample-run.tcx"))
        let archive = Archive(json: try Data(contentsOf: root.appendingPathComponent("js.json")),
                              key: try String(contentsOf: root.appendingPathComponent("js.txt"), encoding: .utf8))
        let result = try archive.open()
        precondition(result.data == data && result.name == "Résumé.tcx")
        let local = try Archive.seal(data, name: result.name)
        try local.json.write(to: root.appendingPathComponent("swift.json"))
        try Data(local.key.utf8).write(to: root.appendingPathComponent("swift.txt"))
        precondition((try? Archive(json: local.json, key:archive.key).open()) == nil)
        precondition((try? Archive(json: local.json.dropLast(), key:local.key).open()) == nil)
        for count in [1, 65535, 65536, 131072, Archive.limit] {
            let input = Data(repeating: 1, count: count)
            let output = try Archive.seal(input, name: "test.fit").open()
            precondition(output.data == input)
        }
        print("Swift opened a web archive. Boundary sizes and invalid inputs passed.")
    }
}
