import Foundation
import simd

struct MotionWindow: Decodable {
    struct Track: Decodable {
        let key, species: String
        let size: Float
        let frames: [[Float]]
    }
    struct Sample: Encodable {
        let key: String
        let p, dir, v: V3
        let phase: Float
        enum CodingKeys: CodingKey { case key, p, dir, v }
    }
    let schema, digest: String
    let epoch: UUID
    let now, first, step: Int
    let tracks: [Track]
    let hunts: [String:Int]
    let visual: [String:Int]?
    let visual_digest: String?

    private enum CodingKeys: CodingKey {
        case schema, digest, epoch, now, first, step, tracks, hunts, visual, visual_digest
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        schema = try c.decode(String.self, forKey: .schema)
        digest = try c.decode(String.self, forKey: .digest)
        epoch = try c.decode(UUID.self, forKey: .epoch)
        now = try c.decode(Int.self, forKey: .now)
        first = try c.decode(Int.self, forKey: .first)
        step = try c.decode(Int.self, forKey: .step)
        tracks = try c.decode([Track].self, forKey: .tracks)
        hunts = try c.decode([String:Int].self, forKey: .hunts)
        // Bad or legacy visual metadata must not freeze the motion stream.
        visual = try? c.decode([String:Int].self, forKey: .visual)
        visual_digest = try? c.decode(String.self, forKey: .visual_digest)
    }

    static func parse(_ data: Data) throws -> MotionWindow {
        let w = try JSONDecoder().decode(Self.self, from: data)
        guard w.schema == "wa.motion.1", w.step == 250, w.now >= 250,
              w.first == w.now / 250 * 250 - 250,
              w.digest.utf8.count == 64, w.digest.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }),
              Set(w.tracks.map(\.key)).count == w.tracks.count,
              w.tracks.allSatisfy({ track in
                  !track.key.isEmpty && !track.species.isEmpty && track.size > 0 && track.size < 100 &&
                  track.frames.count == 26 && track.frames.allSatisfy { f in
                      f.count == 7 && f.allSatisfy { abs($0) < 1e6 } &&
                      abs(simd_length(V3(f[3], f[4], f[5])) - 1) < 0.01
                  }
              }) else { throw CocoaError(.fileReadCorruptFile) }
        return w
    }

    func matches(_ s: Snapshot) -> Bool {
        guard s.online == true, s.estimated != true, digest == s.digest else { return false }
        let roster = Dictionary((s.fish + (s.trackable ?? [])).map { ($0.key,$0) },
                                uniquingKeysWith:{a,_ in a})
        return roster.count == tracks.count && tracks.allSatisfy { t in
            guard let f = roster[t.key] else {return false}
            return f.species == t.species && abs(f.size - t.size) < 0.001
        }
    }

    func samples(at ms: Double) -> [Sample]? {
        let u = (ms - Double(first)) / Double(step)
        guard u >= 0, u <= 25 else { return nil }
        let i = min(24, Int(u)), t = Float(u - Double(i))
        return tracks.map { track in
            let a = track.frames[i], b = track.frames[i+1]
            let p = V3(a[0],a[1],a[2]), delta = V3(b[0],b[1],b[2]) - p
            let d = V3(a[3],a[4],a[5]), blend = d + (V3(b[3],b[4],b[5]) - d)*t
            let dir = simd_normalize(simd_length_squared(blend) > 1e-12 ? blend : d)
            return Sample(key:track.key, p:p + delta*t, dir:dir, v:delta*4, phase:a[6]+(b[6]-a[6])*t)
        }
    }
}

// All time differences use uptime. A sleeping host must acquire a fresh pair on wake.
struct MotionClock {
    private(set) var window: MotionWindow?
    private var retired = Set<UUID>()
    private var midpoint = 0.0

    mutating func accept(_ w: MotionWindow, sent: Double, received: Double) -> Bool {
        guard received - sent < 2, !retired.contains(w.epoch) else { return false }
        if let old = window {
            guard w.now > old.now, Double(w.now) >= estimate(received) - 3000 else { return false }
            if old.epoch != w.epoch { retired.insert(old.epoch) }
        }
        midpoint = (sent + received) / 2
        window = w
        return true
    }

    func estimate(_ uptime: Double) -> Double {
        Double(window?.now ?? 0) + (uptime - midpoint)*1000
    }
}
