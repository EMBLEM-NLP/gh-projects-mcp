import Foundation
import CoreImage
import CoreGraphics

// The owner runs this at a local TTY. The one-time secret travels over stdin,
// never a process argument, network request, file, or tool output.
guard let value = readLine(), let url = URL(string: value), url.scheme == "https", let host = url.host, host.hasSuffix(".ts.net"), let fragment = url.fragment, fragment.range(of: #"^enroll=[A-Za-z0-9_-]{32}$"#, options: .regularExpression) != nil else { exit(2) }
let filter = CIFilter(name: "CIQRCodeGenerator")!
filter.setValue(Data(value.utf8), forKey: "inputMessage")
filter.setValue("M", forKey: "inputCorrectionLevel")
guard let qr = filter.outputImage else { exit(3) }
let n = Int(qr.extent.width)
let context = CIContext(options: [.useSoftwareRenderer: true])
let scaled = qr.transformed(by: CGAffineTransform(scaleX: 8, y: 8))
// Verify the *actual* matrix encodes the exact owner-only URL before emitting it.
let detector = CIDetector(ofType: CIDetectorTypeQRCode, context: context, options: [CIDetectorAccuracy: CIDetectorAccuracyHigh])
guard detector?.features(in: scaled).compactMap({ ($0 as? CIQRCodeFeature)?.messageString }).contains(value) == true else { exit(4) }
guard let image = context.createCGImage(qr, from: qr.extent) else { exit(5) }
var pixels = [UInt8](repeating: 255, count: n*n)
let ok = pixels.withUnsafeMutableBytes { data -> Bool in
    guard let bitmap = CGContext(data: data.baseAddress, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
    bitmap.interpolationQuality = .none
    bitmap.draw(image, in: CGRect(x: 0, y: 0, width: n, height: n))
    return true
}
guard ok else { exit(6) }
// Terminal columns are half as wide as line height: use upper-half blocks.
// Explicit black/white and four modules of quiet zone work in dark/light themes.
func dark(_ x: Int, _ y: Int) -> Bool { x >= 0 && y >= 0 && x < n && y < n && pixels[y*n+x] < 128 }
for y in stride(from: -4, to: n+4, by: 2) {
    var line = ""
    for x in -4..<n+4 {
        let fg = dark(x,y) ? 30 : 97
        let bg = dark(x,y+1) ? 40 : 107
        line += "\u{001B}[\(fg);\(bg)m▀"
    }
    print(line + "\u{001B}[0m")
}
