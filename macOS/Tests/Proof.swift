import AppKit
@main struct Test {
    @MainActor static func main() async {
        _ = NSApplication.shared
        do {
            let url = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
            let engine = LocalEngine(resources: url)
            let run = try await engine.read(Data(contentsOf: url.appendingPathComponent("sample-run.tcx")), name: "sample.tcx")
            precondition(run.distanceMeters == 6400 && run.durationSeconds == 2220)
            print("TCX 6400 m")
            let gpx = Data("<gpx><trk><trkseg><trkpt lat='0' lon='0'/><trkpt lat='0' lon='0.01'/></trkseg></trk></gpx>".utf8)
            let walk = try await engine.read(gpx, name: "sample.gpx")
            precondition(walk.distanceMeters == 1111)
            print("GPX 1111 m")
            let fit = try await engine.read(Data(contentsOf: URL(fileURLWithPath:"Tests/Synthetic.fit")), name: "Synthetic.fit")
            precondition(fit.distanceMeters == 6400 && fit.durationSeconds == 2220)
            print("FIT 6400 m")
            let address = "0x" + String(repeating: "1", count: 40)
            let milestone = try await engine.prove(run, goal: 5000, wallet: address, chain: 46630)
            let valid = try await engine.check(Data(milestone.json.utf8))
            precondition(valid.goal == 5000 && valid.chain == 46630 && valid.wallet == address && milestone.svg.contains("KILOMETERS"))
            print("Synthetic 5 km proof generated, SVG exported, public verification passed")
            if CommandLine.arguments.count > 2 { try Data(milestone.json.utf8).write(to:URL(fileURLWithPath: CommandLine.arguments[2])) }
            exit(0)
        } catch {
            let issue = error as NSError
            print(issue, issue.userInfo)
            exit(1)
        }
    }
}
