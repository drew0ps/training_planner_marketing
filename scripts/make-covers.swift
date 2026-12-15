#!/usr/bin/env swift
// Draws the blog's covers: the picture a link to a post shows (og:image) and the card on the
// blog's list. 1200 × 630, in the Slate look of the app and the site: the post's eyebrow and
// title on the left, the mark and the name below them, and the first phone screen the post
// shows on the right, from blog/media (scripts/update-blog-media.py puts it there first), in the
// iPhone it was taken on: Apple's chrome from Xcode's simulator profiles, as on the App Store. A
// post can name another screen with <meta name="tp:cover-screen" content="media/iphone/….jpg">.
//
//   swift scripts/make-covers.swift            every post in _drafts/ and blog/
//   swift scripts/make-covers.swift <slug> …   those posts
//
//   → blog/media/covers/<slug>.jpg, as JPEG: a link preview is fetched by every app it's shared to
//
//   swift scripts/make-covers.swift --social <slug> …
//
//   → _social/<slug>.jpg, 1080 × 1350 (4:5) for Instagram, where a wide picture is cropped on the
//   profile's grid: the mark and the name at the top, the eyebrow and title below them, and the
//   phone screen centred under the words, running off the bottom edge. Not on the site: Jekyll
//   leaves out folders that start with _
import AppKit

let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let fm = FileManager.default
let size = CGSize(width: 1200, height: 630)
let srgb = CGColorSpace(name: CGColorSpace.sRGB)!

func rgb(_ hex: UInt32, _ alpha: CGFloat = 1) -> NSColor {
    NSColor(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255, alpha: alpha)
}

// Slate (Branding/BRAND.md in the app repository)
let ground = rgb(0x222831), deep = rgb(0x1A1E24), text = rgb(0xEEEEEE), muted = rgb(0xB5BCC4)
let teal = rgb(0x76ABAE), steel = rgb(0x909D9E)

struct Post {
    let slug: String
    let title: String
    let eyebrow: String
    let screen: URL?
}

func firstMatch(_ pattern: String, in text: String) -> String? {
    guard let regex = try? NSRegularExpression(pattern: pattern, options: [.dotMatchesLineSeparators]),
          let match = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
          let range = Range(match.range(at: 1), in: text) else { return nil }
    return String(text[range])
}

func plain(_ html: String) -> String {
    let stripped = html.replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
    let data = Data(stripped.utf8)
    let decoded = try? NSAttributedString(data: data, options: [.documentType: NSAttributedString.DocumentType.html,
                                                                .characterEncoding: String.Encoding.utf8.rawValue],
                                          documentAttributes: nil)
    return (decoded?.string ?? stripped).trimmingCharacters(in: .whitespacesAndNewlines)
}

func posts(_ wanted: [String]) -> [Post] {
    var found: [Post] = []
    for folder in ["_drafts", "blog"] {
        let dir = root.appendingPathComponent(folder)
        let names = ((try? fm.contentsOfDirectory(atPath: dir.path)) ?? []).filter { $0.hasSuffix(".html") && $0 != "index.html" }
        for name in names.sorted() {
            let slug = String(name.dropLast(5))
            guard wanted.isEmpty || wanted.contains(slug),
                  let html = try? String(contentsOf: dir.appendingPathComponent(name), encoding: .utf8) else { continue }
            let title = plain(firstMatch("<h1[^>]*>(.*?)</h1>", in: html) ?? slug)
            let eyebrow = plain(firstMatch("<p class=\"eyebrow\">(.*?)</p>", in: html) ?? "")
            // The screen the post names for its cover (<meta name="tp:cover-screen" content="media/…">),
            // else its first phone screen: a capture of the iPhone, or a program's on the iPhone
            let screen = firstMatch("<meta name=\"tp:cover-screen\" content=\"(media/[^\"]+\\.jpg)\">", in: html)
                ?? firstMatch("src=\"(media/(?:iphone/[^\"]+|programs/[^\"]+/iphone-[^\"]+)\\.jpg)\"", in: html)
                ?? firstMatch("poster=\"(media/clips/iphone/[^\"]+\\.jpg)\"", in: html)
            found.append(Post(slug: slug, title: title, eyebrow: eyebrow,
                              screen: screen.map { root.appendingPathComponent("blog").appendingPathComponent($0) }))
        }
    }
    return found
}

/// The mark: three rising bars and the chevron over the tallest, in its 729-unit square.
func drawMark(in rect: CGRect, context ctx: CGContext) {
    let scale = rect.width / 729
    func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        // SVG units (origin top-left, viewBox from 180, 131) to the context's (origin bottom-left)
        CGPoint(x: rect.minX + (x - 180) * scale, y: rect.maxY - (y - 131) * scale)
    }
    let bars: [(CGFloat, CGFloat, CGFloat, CGFloat, NSColor)] = [
        (212, 620, 150, 240, steel), (437, 470, 150, 390, teal), (662, 320, 150, 540, text)]
    for (x, y, w, h, color) in bars {
        let origin = point(x, y + h)
        let bar = CGRect(x: origin.x, y: origin.y, width: w * scale, height: h * scale)
        ctx.addPath(CGPath(roundedRect: bar, cornerWidth: 42 * scale, cornerHeight: 42 * scale, transform: nil))
        ctx.setFillColor(color.cgColor)
        ctx.fillPath()
    }
    ctx.setStrokeColor(text.cgColor)
    ctx.setLineWidth(58 * scale)
    ctx.setLineCap(.round)
    ctx.setLineJoin(.round)
    ctx.move(to: point(625, 260))
    ctx.addLine(to: point(737, 160))
    ctx.addLine(to: point(849, 260))
    ctx.strokePath()
}

func glow(_ ctx: CGContext, center: CGPoint, radius: CGFloat, color: NSColor) {
    let colors = [color.cgColor, color.withAlphaComponent(0).cgColor] as CFArray
    guard let gradient = CGGradient(colorsSpace: srgb, colors: colors, locations: [0, 1]) else { return }
    ctx.drawRadialGradient(gradient, startCenter: center, startRadius: 0, endCenter: center, endRadius: radius, options: [])
}

/// Apple's own iPhone 17 Pro Max, the simulator the blog's captures are taken on, as the app's
/// App Store pictures draw it (Branding/make-screenshots.swift in the app repository): the chrome
/// artwork, 474 × 990 pt around a 440 × 956 pt display, and the display's mask, from the
/// simulator profiles Xcode installs.
let chrome: (composite: CGPDFPage, mask: CGPDFPage) = {
    let bundle = URL(fileURLWithPath: "/Library/Developer/CoreSimulator/Profiles/DeviceTypes")
        .appendingPathComponent("iPhone 17 Pro Max.simdevicetype")
    let profileURL = bundle.appendingPathComponent("Contents/Resources/profile.plist")
    if let data = try? Data(contentsOf: profileURL),
       let profile = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
       let chromeID = profile["chromeIdentifier"] as? String,
       let maskID = profile["framebufferMask"] as? String {
        let chromeName = chromeID.split(separator: ".").last.map(String.init) ?? ""
        let compositeURL = URL(fileURLWithPath: "/Library/Developer/DeviceKit/Chrome")
            .appendingPathComponent("\(chromeName).devicechrome/Contents/Resources/PhoneComposite.pdf")
        let maskURL = bundle.appendingPathComponent("Contents/Resources/\(maskID).pdf")
        if let composite = CGPDFDocument(compositeURL as CFURL)?.page(at: 1),
           let mask = CGPDFDocument(maskURL as CFURL)?.page(at: 1) {
            return (composite, mask)
        }
    }
    fatalError("The iPhone 17 Pro Max simulator's device chrome wasn't found under /Library/Developer; "
               + "install the iOS simulator runtime (Xcode › Settings › Components) and run again")
}()

/// An iPhone showing `screen`, its display `screenWidth` wide, centred on `centerX` with the
/// top of the phone at `top` (the context's origin is bottom-left): Apple's chrome, the capture
/// clipped to the display's mask, and the Dynamic Island, which a simulator's capture leaves out.
func drawPhone(_ screen: CGImage, centerX: CGFloat, top: CGFloat, screenWidth: CGFloat, in ctx: CGContext) {
    let unit = screenWidth / 440
    let box = CGRect(x: centerX - 237 * unit, y: top - 990 * unit, width: 474 * unit, height: 990 * unit)
    let display = box.insetBy(dx: 17 * unit, dy: 17 * unit)

    // The body's shadow on the ground
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -18 * unit), blur: 60 * unit,
                  color: NSColor.black.withAlphaComponent(0.6).cgColor)
    ctx.addPath(CGPath(roundedRect: box, cornerWidth: 80 * unit, cornerHeight: 80 * unit, transform: nil))
    ctx.setFillColor(deep.cgColor)
    ctx.fillPath()
    ctx.restoreGState()

    // The chrome, as vectors
    let chromeBox = chrome.composite.getBoxRect(.mediaBox)
    ctx.saveGState()
    ctx.translateBy(x: box.minX, y: box.minY)
    ctx.scaleBy(x: box.width / chromeBox.width, y: box.height / chromeBox.height)
    ctx.drawPDFPage(chrome.composite)
    ctx.restoreGState()

    // The capture, kept only where the display's mask is opaque
    let pixels = CGSize(width: display.width.rounded(), height: display.height.rounded())
    if let layer = CGContext(data: nil, width: Int(pixels.width), height: Int(pixels.height),
                             bitsPerComponent: 8, bytesPerRow: 0, space: srgb,
                             bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) {
        layer.interpolationQuality = .high
        layer.draw(screen, in: CGRect(origin: .zero, size: pixels))
        layer.setBlendMode(.destinationIn)
        let maskBox = chrome.mask.getBoxRect(.mediaBox)
        layer.scaleBy(x: pixels.width / maskBox.width, y: pixels.height / maskBox.height)
        layer.drawPDFPage(chrome.mask)
        if let clipped = layer.makeImage() { ctx.draw(clipped, in: display) }
    }

    // The Dynamic Island, between the clock and the status icons
    let island = CGRect(x: display.midX - 63 * unit, y: display.maxY - 11 * unit - 37 * unit,
                        width: 126 * unit, height: 37 * unit)
    ctx.addPath(CGPath(roundedRect: island, cornerWidth: island.height / 2, cornerHeight: island.height / 2,
                       transform: nil))
    ctx.setFillColor(NSColor.black.cgColor)
    ctx.fillPath()
}

/// The title in the largest size, from `largest` down, that fits `lines` lines of the width.
func titleText(_ title: String, width: CGFloat, largest: CGFloat = 66,
               lines: CGFloat = 4) -> NSAttributedString {
    var fontSize = largest
    while true {
        let paragraph = NSMutableParagraphStyle()
        paragraph.lineBreakMode = .byWordWrapping
        paragraph.lineHeightMultiple = 0.98
        let attributed = NSAttributedString(string: title, attributes: [
            .font: NSFont.systemFont(ofSize: fontSize, weight: .heavy), .foregroundColor: text,
            .paragraphStyle: paragraph, .kern: -fontSize * 0.02])
        let height = attributed.boundingRect(with: CGSize(width: width, height: 2000),
                                             options: [.usesLineFragmentOrigin, .usesFontLeading]).height
        if height <= fontSize * 1.05 * lines || fontSize <= 36 { return attributed }
        fontSize -= 2
    }
}

func draw(_ post: Post) -> Data? {
    guard let ctx = CGContext(data: nil, width: Int(size.width), height: Int(size.height), bitsPerComponent: 8,
                              bytesPerRow: 0, space: srgb, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)

    // The ground, with the site's two glows
    let colors = [ground.cgColor, deep.cgColor] as CFArray
    if let gradient = CGGradient(colorsSpace: srgb, colors: colors, locations: [0, 1]) {
        ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: size.height), end: CGPoint(x: 0, y: 0), options: [])
    }
    glow(ctx, center: CGPoint(x: 1050, y: 640), radius: 620, color: teal.withAlphaComponent(0.22))
    glow(ctx, center: CGPoint(x: -80, y: -60), radius: 520, color: teal.withAlphaComponent(0.14))

    // The phone, on the right, running off the bottom edge
    if let url = post.screen, let image = NSImage(contentsOf: url),
       let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) {
        drawPhone(cg, centerX: 965, top: size.height - 56, screenWidth: 318, in: ctx)
    }

    // The words, on the left
    let left: CGFloat = 72
    let width: CGFloat = post.screen == nil ? 1056 : 660
    let eyebrow = NSAttributedString(string: post.eyebrow.uppercased(), attributes: [
        .font: NSFont.systemFont(ofSize: 22, weight: .bold), .foregroundColor: teal, .kern: 2.6])
    eyebrow.draw(at: CGPoint(x: left, y: size.height - 96))
    let title = titleText(post.title, width: width)
    let titleHeight = title.boundingRect(with: CGSize(width: width, height: 2000),
                                         options: [.usesLineFragmentOrigin, .usesFontLeading]).height
    title.draw(with: CGRect(x: left, y: size.height - 124 - titleHeight, width: width, height: titleHeight),
               options: [.usesLineFragmentOrigin, .usesFontLeading])

    // The mark and the name, at the foot
    drawMark(in: CGRect(x: left, y: 56, width: 46, height: 46), context: ctx)
    let name = NSAttributedString(string: "TrainingPlanner", attributes: [
        .font: NSFont.systemFont(ofSize: 28, weight: .heavy), .foregroundColor: text, .kern: -0.5])
    name.draw(at: CGPoint(x: left + 62, y: 62))
    let site = NSAttributedString(string: "trainingplanner.pro", attributes: [
        .font: NSFont.systemFont(ofSize: 22, weight: .semibold), .foregroundColor: muted])
    site.draw(at: CGPoint(x: left + 300, y: 66))

    NSGraphicsContext.restoreGraphicsState()
    guard let image = ctx.makeImage() else { return nil }
    return NSBitmapImageRep(cgImage: image).representation(using: .jpeg, properties: [.compressionFactor: 0.86])
}

/// The 4:5 picture for Instagram: the same ground, words and screen, stacked.
func drawSocial(_ post: Post) -> Data? {
    let canvas = CGSize(width: 1080, height: 1350)
    let alpha = CGImageAlphaInfo.premultipliedLast.rawValue
    guard let ctx = CGContext(data: nil, width: Int(canvas.width), height: Int(canvas.height),
                              bitsPerComponent: 8, bytesPerRow: 0, space: srgb, bitmapInfo: alpha)
    else { return nil }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)

    let colors = [ground.cgColor, deep.cgColor] as CFArray
    if let gradient = CGGradient(colorsSpace: srgb, colors: colors, locations: [0, 1]) {
        ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: canvas.height), end: .zero, options: [])
    }
    glow(ctx, center: CGPoint(x: 940, y: 1380), radius: 780, color: teal.withAlphaComponent(0.22))
    glow(ctx, center: CGPoint(x: -80, y: -60), radius: 640, color: teal.withAlphaComponent(0.14))

    // The mark and the name, at the top; the site on the right
    let left: CGFloat = 72, width = canvas.width - 2 * left
    drawMark(in: CGRect(x: left, y: canvas.height - 72 - 48, width: 48, height: 48), context: ctx)
    let name = NSAttributedString(string: "TrainingPlanner", attributes: [
        .font: NSFont.systemFont(ofSize: 30, weight: .heavy), .foregroundColor: text, .kern: -0.5])
    name.draw(at: CGPoint(x: left + 64, y: canvas.height - 72 - 42))
    let site = NSAttributedString(string: "trainingplanner.pro", attributes: [
        .font: NSFont.systemFont(ofSize: 24, weight: .semibold), .foregroundColor: muted])
    site.draw(at: CGPoint(x: canvas.width - left - site.size().width, y: canvas.height - 72 - 38))

    // The eyebrow and the title
    let eyebrow = NSAttributedString(string: post.eyebrow.uppercased(), attributes: [
        .font: NSFont.systemFont(ofSize: 26, weight: .bold), .foregroundColor: teal, .kern: 3])
    eyebrow.draw(at: CGPoint(x: left, y: canvas.height - 204))
    let title = titleText(post.title, width: width, largest: 80, lines: 3)
    let titleHeight = title.boundingRect(with: CGSize(width: width, height: 2000),
                                         options: [.usesLineFragmentOrigin, .usesFontLeading]).height
    let titleTop = canvas.height - 232
    title.draw(with: CGRect(x: left, y: titleTop - titleHeight, width: width, height: titleHeight),
               options: [.usesLineFragmentOrigin, .usesFontLeading])

    // The phone, centred under the words, running off the bottom edge
    if let url = post.screen, let image = NSImage(contentsOf: url),
       let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) {
        drawPhone(cg, centerX: canvas.width / 2, top: titleTop - titleHeight - 56, screenWidth: 540, in: ctx)
    }

    NSGraphicsContext.restoreGraphicsState()
    guard let image = ctx.makeImage() else { return nil }
    return NSBitmapImageRep(cgImage: image).representation(using: .jpeg,
                                                           properties: [.compressionFactor: 0.9])
}

var arguments = Array(CommandLine.arguments.dropFirst())
let social = arguments.first == "--social"
if social { arguments.removeFirst() }
let folder = social ? "_social" : "blog/media/covers"
let output = root.appendingPathComponent(folder)
try? fm.createDirectory(at: output, withIntermediateDirectories: true)
var written = 0
for post in posts(arguments) {
    if post.screen.map({ !fm.fileExists(atPath: $0.path) }) ?? true {
        print("\(post.slug): its phone screen isn't in blog/media yet; drawn without it")
    }
    let found = Post(slug: post.slug, title: post.title, eyebrow: post.eyebrow,
                     screen: post.screen.flatMap { fm.fileExists(atPath: $0.path) ? $0 : nil })
    guard let data = social ? drawSocial(found) : draw(found) else { continue }
    try data.write(to: output.appendingPathComponent("\(post.slug).jpg"))
    written += 1
}
print("\(written) \(social ? "pictures" : "covers") in \(folder)")
