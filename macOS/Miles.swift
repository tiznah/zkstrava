import SwiftUI

private let lime = Color(red: 0.84, green: 0.98, blue: 0.53)
private let paper = Color(red: 0.90, green: 0.94, blue: 0.87)
private let soft = Color(red: 0.66, green: 0.74, blue: 0.69)
private let ink = Color(red: 0.035, green: 0.068, blue: 0.058)
private let panel = Color(red: 0.081, green: 0.128, blue: 0.111)
private let line = Color.white.opacity(0.14)

private struct ActionStyle: ButtonStyle {
    var primary = false
    @Environment(\.isEnabled) var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.system(size: 13, weight: .semibold))
            .padding(.horizontal, 15).frame(height: 36)
            .foregroundStyle(primary ? ink : paper).background(primary ? lime : Color.white.opacity(0.075))
            .overlay(Rectangle().strokeBorder(primary ? Color.clear : line))
            .opacity(!enabled ? 0.4 : configuration.isPressed ? 0.65 : 1)
            .contentShape(Rectangle())
    }
}
private func captionLabel(_ value: String) -> some View {
    Text(value.uppercased()).tracking(1.5).font(.system(size: 10, weight: .semibold, design: .monospaced)).foregroundStyle(soft)
}

private struct Track: View {
    let distance: String
    let completed: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack {
                captionLabel("Private miles")
                Spacer()
                Image(systemName: completed ? "checkmark.seal.fill" : "figure.run").font(.title2).foregroundStyle(lime)
            }
            Spacer()
            captionLabel("At least")
            Text(distance).font(.system(size: 108, weight: .medium)).tracking(-5)
                .foregroundStyle(lime).lineLimit(1).minimumScaleFactor(0.42).monospacedDigit()
                .frame(maxWidth: .infinity, alignment: .leading)
            captionLabel("Kilometers")
            Spacer()
            Canvas { context, size in
                for i in 0..<6 {
                    let y = size.height * 0.56 + CGFloat(i)*7
                    var path = Path()
                    path.move(to: CGPoint(x: -40, y: y))
                    let start = CGPoint(x: size.width * 0.38, y: y)
                    path.addLine(to: start)
                    let end = CGPoint(x: size.width * 0.83 + CGFloat(i)*7, y: CGFloat(i)*7)
                    path.addCurve(to: end, control1: CGPoint(x: size.width * 0.62 + CGFloat(i)*7, y: y),
                                  control2: CGPoint(x: size.width * 0.58, y: end.y))
                    path.addLine(to: CGPoint(x: size.width+40, y: end.y))
                    context.stroke(path, with: .color(lime.opacity(0.52)), lineWidth: 1.4)
                    if i == 0 { context.fill(Path(ellipseIn: CGRect(x:start.x-5, y:y-5, width:10, height:10)), with:.color(lime)) }
                }
            }.frame(height:105).padding(.horizontal,-24)
            Spacer()
            HStack {
                captionLabel(completed ? "Verified" : "Preview")
                Spacer()
                captionLabel("No GPS")
            }
        }.padding(26).clipped().background(Color(red:0.065, green:0.218, blue:0.169))
            .overlay(Rectangle().strokeBorder(lime.opacity(0.24)))
    }
}

struct MilesView: View {
    @ObservedObject var model: Session
    private var header: some View {
        HStack(spacing: 14) {
            Image(systemName: "arrow.up.right").font(.system(size: 22, weight: .heavy))
                .frame(width: 35, height: 35).foregroundStyle(ink).background(lime)
            Text("zkStrava").font(.system(size: 27, weight: .bold)).tracking(-1)
            captionLabel("Offline vault").padding(.leading,8)
            Spacer()
            Button("Check public proof", action: model.verify)
            Button("Clear session", action: model.clear)
        }
    }
    private var activity: some View {
        VStack(alignment: .leading, spacing: 13) {
            captionLabel("01   /   Private activity")
            if let item = model.selection {
                HStack(spacing: 12) {
                    Image(systemName: "lock.fill").foregroundStyle(lime)
                    Text("\(kilometers(item.stats.distanceMeters)) km").font(.title2.bold()).monospacedDigit()
                    if let t = item.stats.durationSeconds {
                        Text("\(t / 60)m \(t % 60)s").foregroundStyle(soft)
                    }
                    Text(item.name).foregroundStyle(soft).lineLimit(1).truncationMode(.middle)
                    Spacer()
                }
                HStack {
                    Button("Save archive") { model.save(.archive) }
                    Button("Save key") { model.save(.key) }
                    Button(model.showKey ? "Hide key" : "Show key") { model.showKey.toggle() }
                    Spacer()
                    Button("Replace") { model.load(sample: false) }
                }
                if model.showKey {
                    Text(item.archive.key).font(.system(size: 13, design: .monospaced)).textSelection(.enabled).privacySensitive()
                } else {
                    Text("Keep the recovery key separate from the archive.").foregroundStyle(soft)
                }
            } else {
                Text("Start with one run.").font(.system(size: 26, weight: .semibold)).tracking(-0.7)
                Text("FIT, TCX or GPX   ·   Up to 20 MiB").foregroundStyle(soft)
                HStack {
                    Button("Open activity") { model.load(sample: false) }.buttonStyle(ActionStyle(primary:true)).keyboardShortcut("o")
                    Button("Try sample") { model.load(sample: true) }
                    Button("Restore archive", action: model.chooseArchive)
                }
            }
        }.padding(21).frame(maxWidth:.infinity, alignment:.leading).background(panel)
    }
    private var goal: some View {
        VStack(alignment: .leading, spacing: 13) {
            captionLabel("02   /   Public milestone")
            HStack(spacing: 12) {
                Text("Goal").font(.headline)
                TextField("5", text:$model.goalText).textFieldStyle(.plain).font(.system(size: 20, weight:.medium, design:.monospaced))
                    .padding(9).frame(width:123).background(ink).border(line)
                Text("km").foregroundStyle(soft)
                Spacer()
                Picker("Network", selection: $model.chain) {
                    Text("Robinhood testnet").tag(46630)
                    Text("Robinhood mainnet").tag(4663)
                }.labelsHidden().frame(width: 188).accessibilityLabel("Network")
            }
            Text("Recipient wallet").font(.headline)
            TextField("0x…", text:$model.wallet).textFieldStyle(.plain).font(.system(size:14,design:.monospaced))
                .padding(11).background(ink).border(line)
            Text(model.guidance).foregroundStyle(soft).font(.system(size:12))
            Button(action:model.prove) {
                Text(model.proof == nil ? "Create & verify proof" : "Create another proof").frame(maxWidth:.infinity)
            }.buttonStyle(ActionStyle(primary:true)).disabled(!model.eligible)
        }.padding(21).frame(maxWidth:.infinity, alignment:.leading).background(panel)
    }
    private var card: some View {
        VStack(alignment: .leading, spacing: 14) {
            Track(distance: model.goal.map(kilometers) ?? "–", completed: model.proof != nil)
            HStack {
                Button { model.save(.json) } label: { Text("Save milestone").frame(maxWidth:.infinity) }
                Button { model.save(.art) } label: { Text("Save SVG").frame(maxWidth:.infinity) }
            }.disabled(model.proof == nil)
        }.frame(width: 340).clipped()
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            header
            Rectangle().fill(line).frame(height:1)
            HStack(alignment: .top, spacing: 18) {
                VStack(spacing: 14) { activity; goal }
                card
            }.fixedSize(horizontal:false, vertical:true)
            HStack(spacing: 10) {
                if model.busy { ProgressView().controlSize(.small) }
                else { Image(systemName: "shield.lefthalf.filled").foregroundStyle(lime) }
                Text(model.status).lineLimit(1).truncationMode(.middle)
                Spacer()
            }
            Text("Development proofs confirm a distance claim. They cannot authenticate a run or its source. No transactions are sent.")
                .font(.system(size: 12)).foregroundStyle(soft).fixedSize(horizontal:false,vertical:true)
        }.padding(26).frame(minWidth:950, maxWidth:1120, minHeight:655, maxHeight:760, alignment:.center)
            .background(ink).foregroundStyle(paper).buttonStyle(ActionStyle()).tint(lime)
            .disabled(model.busy)
            .sheet(isPresented: Binding(get:{ model.archiveURL != nil },set:{ if !$0 { model.archiveURL = nil; model.entered = "" } })) {
                VStack(alignment: .leading, spacing: 18) {
                    Text("Restore an activity").font(.title2.bold())
                    Text(model.archiveURL?.lastPathComponent ?? "").lineLimit(1)
                    SecureField("43-character recovery key", text:$model.entered).textContentType(.password)
                    HStack {
                        Button("Cancel") { model.archiveURL = nil; model.entered = "" }.keyboardShortcut(.cancelAction)
                        Spacer()
                        Button("Restore") { model.restore(model.entered); model.entered = "" }.keyboardShortcut(.defaultAction)
                    }
                }.padding(25).frame(width:460)
            }
            .alert("zkStrava", isPresented:Binding(get:{model.issue != nil},set:{ if !$0 { model.issue = nil } })) {
                Button("OK") { model.issue = nil }
            } message: { Text(model.issue ?? "") }
            .alert("Valid public milestone", isPresented: Binding(get:{ model.checked != nil },set:{ if !$0 { model.checked = nil } })) {
                Button("Done") { model.checked = nil }
            } message: {
                if let value = model.checked {
                    Text("At least \(kilometers(value.goal)) km on chain \(value.chain)\n\(value.wallet)\n\nThe source of the activity remains unverified.")
                }
            }
            .preferredColorScheme(.dark)
    }
}
#if !PREVIEW
@main struct PrivateMiles: App {
    @StateObject private var session = Session()
    var body: some Scene {
        Window("zkStrava", id:"vault") { MilesView(model:session) }
            .windowResizability(.contentSize).defaultSize(width: 978, height: 688)
    }
}
#endif
