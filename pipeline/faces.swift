// Face detection for pipeline/faces.py, using the Vision framework built into macOS.
// usage: facedetect <dir>   -> one JSON line per .jpg in <dir>:
//   {"id": "<file stem>", "w": px, "h": px, "faces": [{"x","y","w","h" (px, origin top-left), "conf", "yaw" (radians|null), "q" (capture quality 0-1|null)}]}
import Foundation
import ImageIO
import Vision

let dir = URL(fileURLWithPath: CommandLine.arguments[1])
let files = ((try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [])
    .filter { $0.pathExtension == "jpg" }
    .sorted { $0.lastPathComponent < $1.lastPathComponent }

func emit(_ o: [String: Any]) {
    if let d = try? JSONSerialization.data(withJSONObject: o), let s = String(data: d, encoding: .utf8) { print(s) }
}

for url in files {
    let id = url.deletingPathExtension().lastPathComponent
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil), let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
        emit(["id": id, "error": true]); continue
    }
    let W = Double(cg.width), H = Double(cg.height)
    let rect = VNDetectFaceRectanglesRequest()
    let qual = VNDetectFaceCaptureQualityRequest()
    try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([rect, qual])
    let quals = qual.results ?? []
    let faces: [[String: Any]] = (rect.results ?? []).map { f in
        let b = f.boundingBox
        // the quality request returns its own observations: take the one whose box centre is nearest
        let q = quals.min { hypot($0.boundingBox.midX - b.midX, $0.boundingBox.midY - b.midY) < hypot($1.boundingBox.midX - b.midX, $1.boundingBox.midY - b.midY) }
        let near = q.map { hypot($0.boundingBox.midX - b.midX, $0.boundingBox.midY - b.midY) < b.width / 2 } ?? false
        return [
            "x": (b.minX * W).rounded(), "y": ((1 - b.maxY) * H).rounded(), "w": (b.width * W).rounded(), "h": (b.height * H).rounded(),
            "conf": Double(f.confidence),
            "yaw": f.yaw.map { $0.doubleValue as Any } ?? NSNull(),
            "q": (near ? q?.faceCaptureQuality.map { Double($0) as Any } : nil) ?? NSNull(),
        ]
    }
    emit(["id": id, "w": Int(W), "h": Int(H), "faces": faces])
}
