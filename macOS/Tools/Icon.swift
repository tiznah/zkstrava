import AppKit

// Vector artwork, drawn independently at every Finder and Dock size.
func rgb(_ h: Int, _ alpha: CGFloat = 1) -> NSColor {
    NSColor(srgbRed: CGFloat(h >> 16)/255, green: CGFloat(h >> 8 & 255)/255,
            blue: CGFloat(h & 255)/255, alpha: alpha)
}
func dot(_ x: CGFloat, _ y: CGFloat, _ radius: CGFloat, _ color: NSColor) {
    color.setFill()
    NSBezierPath(ovalIn:NSRect(x:x-radius,y:y-radius,width:radius*2,height:radius*2)).fill()
}
func stroke(_ path: NSBezierPath, _ width: CGFloat, _ color: NSColor) {
    path.lineWidth = width
    path.lineCapStyle = .round
    path.lineJoinStyle = .round
    color.setStroke()
    path.stroke()
}
func line(_ points:[(CGFloat,CGFloat)], _ width:CGFloat, _ color:NSColor) {
    let p = NSBezierPath()
    for (i, pt) in points.enumerated() {
        let v = NSPoint(x:pt.0,y:pt.1)
        if i == 0 { p.move(to:v) } else { p.line(to:v) }
    }
    stroke(p,width,color)
}
func paint() {
    let plate = NSBezierPath(roundedRect: NSRect(x: 86,y:86,width:852,height:852), xRadius:186,yRadius:186)
    let bg = (0x0b342b,0x236044)
    NSGradient(starting:rgb(bg.0),ending:rgb(bg.1))!.draw(in:plate,angle:90)
    stroke(plate,6,rgb(0xffffff,0.22))
    plate.addClip()
    let accent = rgb(0xd1fa78)
    for i in 0...5 {
        let dx = CGFloat(65*i)
        let p = NSBezierPath()
        p.move(to:NSPoint(x:-10,y:420-dx))
        p.line(to:NSPoint(x:270+dx*0.3,y:420-dx))
        p.curve(to:.init(x:711+dx*0.41,y:865-dx), controlPoint1:.init(x:550+dx*0.3,y:420-dx),controlPoint2:.init(x:490+dx*0.41,y:865-dx))
        p.line(to:.init(x:990,y:865-dx))
        stroke(p,17,rgb(0xd1fa78, 0.22))
    }
    line([(282,284),(743,745)],89,accent)
    line([(361,745),(743,745),(743,363)],89,accent)
    dot(292,290,99,accent)
    dot(292,290,42,rgb(0x163f30))
}
let out = URL(fileURLWithPath:CommandLine.arguments[1], isDirectory:true)
let folder = out.appendingPathComponent("AppIcon.iconset",isDirectory:true)
try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
for side in [16,32,128,256,512] {
    for scale in [1,2] {
        let n = side * scale
        let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:n,pixelsHigh:n,bitsPerSample:8,
            samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        let gc = NSGraphicsContext(bitmapImageRep:bitmap)!
        NSGraphicsContext.current = gc
        gc.cgContext.scaleBy(x:CGFloat(n)/1024,y:CGFloat(n)/1024)
        paint()
        NSGraphicsContext.current = nil
        let filename = "icon_\(side)x\(side)"+(scale == 2 ? "@2x":"")+".png"
        try bitmap.representation(using:.png, properties:[:])!.write(to:folder.appendingPathComponent(filename))
    }
}
