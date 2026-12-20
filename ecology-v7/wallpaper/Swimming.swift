import Foundation
import simd
typealias V3 = SIMD3<Float>
typealias V4 = SIMD4<Float>
struct Pose {
    var xyzSize, direction: V4
    var center: V3 { V3(xyzSize.x, xyzSize.y, xyzSize.z) }
}
struct Fish: Decodable {
    let id, species, cell, stage: String
    let visualKind: Int
    let lengthCM: Float
    let kind, member, age, maturity, count: Int
    let deep, adult: Bool
}
struct Death: Decodable {
    let day: Int
    let cause: String
}
struct Hunt: Decodable {
    let pred_id, prey_id, pred_species, prey_species, layer, result, event_id: String
    let time: Int
    let pred_cm, prey_cm: Float
}
struct Snapshot: Decodable {
    let predation_events: [Hunt]?
    let trackable: [Fish]?
    let deaths: [String:Death]?
    func actor(_ id: String) -> Fish? {
        (trackable ?? fish).first { $0.id == id && $0.member == 0 }
    }
    func confirmedDeath(_ id: String) -> Death? {
        guard estimated != true, online != false, !actors.contains(id),
              let death = deaths?[id], death.day <= day else { return nil }
        return death
    }
    let online, estimated: Bool?
    let revision, pending: Int?
    let digest: String
    let moina: Double
    let water, food, film, litter, sediment: Float
    let catalog: [String]
    let population: [String:Int]
    let deepFood, deepFilm: Float?
    let schema: String
    let day: Int
    let flood, night: Bool
    let minute: Int?
    let darkness: Float?
    var clockTitle: String {
        let m = minute ?? (night ? 0 : 720)
        let label = (300..<420).contains(m) ? "晨曦" : (1020..<1140).contains(m) ? "黃昏" : night ? "夜" : "晝"
        let hhmm = String(format: "%02d:%02d", m / 60, m % 60)
        return "第 \(day) 日 · \(hhmm) \(label) · \(flood ? "高水位" : "低水位") · 12×"
    }
    let actors: [String]
    let fish: [Fish]
}

private func unit(_ v: V3, _ fallback: V3 = V3(0,1,0)) -> V3 {
    let d = simd_length_squared(v)
    return d > 1e-8 ? v / sqrt(d) : fallback
}
private func clamp(_ n: Float, _ low: Float, _ high: Float) -> Float { max(low,min(high,n)) }
private func hash(_ s: String) -> UInt64 {
    s.utf8.reduce(14695981039346656037) { ($0 ^ UInt64($1)) &* 1099511628211 }
}

struct Clearance {
    static let w = 193, h = 113, d = 81
    let values: [Float]
    init(_ url: URL) throws {
        let data = try Data(contentsOf: url)
        guard data.count == Self.w * Self.h * Self.d * 4 else {
            throw CocoaError(.fileReadCorruptFile)
        }
        values = data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
    }
    func distance(_ p: V3) -> Float {
        let q = (p + V3(12,6,1)) * 8
        let x = Int(q.x), y = Int(q.y), z = Int(q.z)
        guard q.x >= 0, q.y >= 0, q.z >= 0, x < Self.w - 1, y < Self.h - 1, z < Self.d - 1 else { return 0 }
        let f = q - V3(Float(x),Float(y),Float(z))
        let i = (z * Self.h + y) * Self.w + x, dz = Self.w * Self.h
        func blend(_ a: Float,_ b: Float,_ t: Float) -> Float { a + (b-a)*t }
        func layer(_ i: Int) -> Float {
            blend(blend(values[i],values[i+1],f.x),blend(values[i+Self.w],values[i+Self.w+1],f.x),f.y)
        }
        // Margin covers quantization and the spacing of rasterized triangle samples.
        return max(0,blend(layer(i),layer(i+dz),f.z)-0.13)
    }
    func clear(_ a: V3,_ b: V3,_ radius: Float) -> Bool {
        let n = max(1,Int(ceil(simd_distance(a,b)/0.20)))
        for i in 1...n where distance(a + (b-a)*(Float(i)/Float(n))) < radius { return false }
        return true
    }
}

extension Fish {
    var key: String { "\(id):\(member)" }
    var size: Float {
        // Compress the physical size range monotonically for an 18 m wide scene.
        return 0.12 + 0.265 * sqrt(lengthCM)
    }
    var radius: Float { size * 0.65 }
}

final class Swimming {
    static let step: Float = 1/20
    private(set) var tick = 0
    private(set) var skippedSteps = 0
    let field: Clearance
    enum Behavior: String { case explore, rest, shelter, school, forage }
    struct Body {
        var fish: Fish
        var rng: UInt64
        var p, v, heading, goal: V3
        var size: Float
        var due = 0, blocked = 0, escapeUntil = 0
        var escape = V3.zero
        var behavior = Behavior.explore
        var phase: Float?
        mutating func random() -> Float {
            rng = rng &* 6364136223846793005 &+ 1442695040888963407
            return Float((rng >> 40) & 0xffffff) / 16777216
        }
        var radius: Float { size * 0.65 }
        var pose: Pose {
            Pose(xyzSize: V4(p,size), direction: V4(heading,phase ?? (Float(fish.kind)*1.3+Float(fish.member))))
        }
    }
    private(set) var bodies = [String:Body]()
    private var active = [String]()
    private var snapshot: Snapshot?
    private var lastTime: Double?
    private var remainder: Double = 0
    init(_ field: Clearance) { self.field = field }

    // The live path never spawns or steps local bodies, including during outages.
    private(set) var shaderClock: Float?
    func present(_ remote: [String:Body], at ms: Double) {
        bodies = remote
        shaderClock = Float(ms.truncatingRemainder(dividingBy: 3_600_000) / 1000)
    }

    func receive(_ s: Snapshot) {
        snapshot = s
        let render = Set(s.fish.map(\.key))
        // Keep all primary individuals live, even if a screen cannot render them.
        let population = s.fish + (s.trackable ?? []).filter { !render.contains($0.key) }
        active = population.map(\.key).sorted()
        let living = Set(active)
        for key in bodies.keys where !living.contains(key) {
            if s.confirmedDeath(bodies[key]!.fish.id) != nil || (s.estimated != true && s.online != false) {
                bodies.removeValue(forKey:key)
            }
        }
        for f in population {
            if var b = bodies[f.key], s.water > 0.20 || b.p.x <= 3 { b.fish = f; bodies[f.key] = b }
            else { bodies[f.key] = spawn(f,s) }
        }
    }
    func resetWallClock() { lastTime = nil; remainder = 0 }
    func advance(to now: Double) {
        defer { lastTime = now }
        guard let lastTime else { return }
        // Clamp a long suspension; do not fast-forward fish through obstacles on wake.
        remainder += max(0, now-lastTime)
        let n = Int(remainder / Double(Self.step))
        if n > 0 {
            remainder -= Double(n)*Double(Self.step)
            skippedSteps += max(0,n-10)
            for _ in 0..<min(n,10) { step() }
        }
    }
    func pose(_ fish: Fish) -> Pose? { bodies[fish.key]?.pose }

    private func home(_ f: Fish, _ s: Snapshot) -> V3 {
        let depth: [Float] = [5.87,5.15,3.85,4.18,2.93,0.95]
        let x: Float = f.cell == "A" ? -4.8 : f.cell == "C" && s.water > 0.2 ? 5.2 : 0
        let place = f.deep ? Float(4.55) : Float(-1.25)
        return V3(x, place, depth[f.kind]+s.water*(f.kind == 5 ? 0.1 : 0.46))
    }
    private func bounds(_ p: V3,_ s: Snapshot) -> V3 {
        V3(clamp(p.x,-11.5,s.water <= 0.20 ? 3.0 : 11.5),clamp(p.y,-5.35,7.55),clamp(p.z,0.48,7.05+s.water*0.45))
    }
    private func spawn(_ f: Fish,_ s: Snapshot) -> Body? {
        let h = home(f,s)
        var b = Body(fish:f,rng:hash(f.key),p:h,v:.zero,heading:V3(0,1,0),goal:h,size:f.size)
        for _ in 0..<180 {
            let p = bounds(h + V3((b.random()-0.5)*17,(b.random()-0.5)*5,(b.random()-0.5)*0.8),s)
            if field.distance(p) > b.radius+0.18 {
                b.p = p
                b.goal = p
                let angle = b.random()*2*Float.pi
                b.heading = V3(cos(angle),sin(angle),0)
                return b
            }
        }
        // Elevated deep riverbed can cover the entire nominal benthic band.
        // Find the closest free cell to a seeded anchor, not the obstructed default.
        let anchor = h + V3((b.random()-0.5)*14,(b.random()-0.5)*3,0)
        var best: V3?
        var cost: Float = .infinity
        for ix in -22...22 {
            for iy in -10...14 {
                for iz in 1...14 {
                    let p = V3(Float(ix)*0.5,Float(iy)*0.5,Float(iz)*0.5)
                    let d = p-anchor
                    let value = simd_length_squared(d*V3(1,1.25,1.3))
                    if value<cost && p == bounds(p,s) && field.distance(p)>b.radius+0.18 { best=p; cost=value }
                }
            }
        }
        guard let p = best else { return nil }
        b.p = p
        b.goal = p
        let angle = b.random()*2*Float.pi
        b.heading = V3(cos(angle),sin(angle),0)
        return b
    }

    private func choose(_ b: inout Body,_ s: Snapshot,_ dark: Float,_ prey: Float,_ film: Float) {
        let f = b.fish, h = home(f,s), n = !f.adult && f.stage != "S" && f.kind != 5
        let r = b.random()
        let cover = dark > 0.5 && f.kind != 5 || n && r < 0.35
        b.behavior = cover ? .shelter : r < (f.kind == 5 ? 0.80*film+0.12 : 0.55*prey+0.08) ? .forage : .explore
        let roaming: Float = f.kind == 1 && f.adult ? 11.45 : n ? 3.9 : 8.6
        var best = b.p, score: Float = -.infinity
        for _ in 0..<22 {
            let x = (b.random()*2-1)*roaming
            let y = (b.random()-0.5)*(cover ? 4.2 : 5.5)
            let z = f.kind == 5 && f.deep ? (b.random()*0.8+0.1) : (b.random()-0.5)*(f.kind == 5 ? 0.45 : 1.45)
            var p = bounds(h + V3(x,y,z-(cover && !n ? 0.75 : 0)),s)
            if b.behavior == .forage && f.kind == 5 && film > 0.33 { p.z -= 0.10 }
            if b.behavior == .forage && f.kind != 5 && !f.deep {
                // Art's existing Moina-patch distribution, not an individual prey tracker.
                p = bounds(p*0.65+V3(4.2,0.5,4.5)*0.35,s)
            }
            let d = field.distance(p)
            guard d > b.radius+0.12 else { continue }
            let diff = p-b.p
            let dst = simd_length(diff)
            guard dst > 0.85 else { continue }
            let ray = b.p+unit(diff)*min(dst,1.7)
            let open = field.clear(b.p,ray,b.radius+0.03)
            let sheltered = cover ? 1.4/(0.3+abs(d-b.radius-0.5)) : 0
            let value = (open ? 2 : 0) + 0.6*simd_dot(unit(diff),b.heading)
                      + sheltered*0.24 - 0.08*abs(dst-(n ? 2.8 : 4.6)) + b.random()*1.25
            if value > score { best = p; score = value }
        }
        b.goal = best
        b.due = tick+Int(105+b.random()*200)
        b.blocked = 0
        if best == b.p {
            if let exit = escapeDirection(b,s) {
                b.goal = b.p+exit*1.15
                b.due = tick+55
            } else {
                b.due = tick+1
            }
        }
    }

    private func escapeDirection(_ b: Body,_ s: Snapshot) -> V3? {
        var best: V3?
        var score: Float = -.infinity
        for i in 0..<16 {
            let a = Float(i)*Float.pi/8
            for z: Float in [-0.40,0,0.40,0.59] {
                let n = V3(cos(a)*sqrt(1-z*z),sin(a)*sqrt(1-z*z),z)
                let p = b.p+n*0.82
                let v = field.distance(p)-b.radius
                guard field.clear(b.p,p,b.radius), simd_distance(p,bounds(p,s))<0.01 else { continue }
                let value = min(0.95,v) + 0.22*simd_dot(n,b.heading) + (b.fish.kind == 5 ? -0.46*z : 0)
                if value > score { best = n; score = value }
            }
        }
        return best
    }

    func step() {
        guard let s = snapshot else { return }
        tick += 1
        let old = bodies
        let neighbors = active.compactMap { key in old[key].map { (key,$0) } }
        let dark = s.darkness ?? (s.night ? 1 : 0)
        for key in active {
            guard var b = old[key] else { continue }
            let f = b.fish, k = f.kind
            if b.size > f.size { b.size = max(f.size,b.size-0.008) }
            let enlarged = min(f.size,b.size+0.006)
            if enlarged > b.size, field.distance(b.p) > enlarged*0.65+0.08 { b.size = enlarged }
            let prey = f.deep ? (s.deepFood ?? s.food) : s.food
            let film = f.deep ? (s.deepFilm ?? s.film) : s.film
            let base: [Float] = [0.94,1.02,0.78,0.81,0.67,0.56]
            let growth = min(1,Float(f.age)/Float(max(1,f.maturity)))
            let cruise = base[k]*(0.74+0.26*sqrt(growth))*(1-dark*(k == 5 ? 0.12 : 0.31))*(0.99+s.water*0.10)
            var speed = cruise
            if b.behavior == .school { b.behavior = .explore }
            if b.behavior == .rest {
                if tick >= b.due { choose(&b,s,dark,prey,film) }
                else { speed = 0 }
            } else if simd_distance(b.p,b.goal) < 0.43 && b.due > tick && b.blocked < 14 && b.goal != b.p {
                if b.random() < 0.28+dark*0.45 || b.behavior == .shelter {
                    b.behavior = .rest
                    b.due = tick+Int(20+b.random()*100+dark*65)
                    speed = 0
                } else { choose(&b,s,dark,prey,film) }
            } else if tick >= b.due || b.blocked > 14 { choose(&b,s,dark,prey,film) }
            if b.behavior == .forage && k == 5 { speed *= 0.66 }
            if b.behavior == .shelter { speed *= 0.75 }

            var repel = V3.zero, group = V3.zero, heading = V3.zero
            var count: Float = 0
            let social: [Float] = [0.26,0.28,0.49,0.56,0.15,0]
            for (otherKey,other) in neighbors where otherKey != key {
                let delta = other.p-b.p
                let d2 = simd_length_squared(delta)
                if d2 >= 4.25 { continue }
                let gap = (b.radius+other.radius)*0.82+0.24
                if d2 < gap*gap && d2 > 1e-6 { repel -= unit(delta)*(1-sqrt(d2)/gap) }
                if other.fish.species == f.species && other.fish.deep == f.deep && d2 < 4.25 && d2 > gap*gap {
                    group += delta; heading += other.heading; count += 1
                }
            }
            var want = unit(b.goal-b.p,b.heading)
            if b.behavior != .rest {
                speed *= clamp(simd_distance(b.goal,b.p)*0.85,0.40,1)
            }
            if b.behavior == .explore && count > 0 && social[k] > 0 {
                want = unit(want + social[k]*(unit(group)*0.64 + unit(heading)*0.54))
                if count >= 2 { b.behavior = .school }
            }
            want = unit(want + repel*1.20,b.heading)
            if b.behavior == .rest { want = b.heading }
            // In tight roots a small incremental search can get stuck pointing into a
            // wall. Commit to an open exit direction long enough to turn and move.
            let margin = field.distance(b.p)-b.radius
            if tick >= b.escapeUntil && b.behavior != .rest &&
               (b.blocked >= 7 || (margin < 0.095 && !field.clear(b.p,b.p+b.heading*0.35,b.radius+0.025))),
               let exit = escapeDirection(b,s) {
                b.escape = exit
                b.escapeUntil = tick+55
            }
            let escaping = tick < b.escapeUntil
            if escaping { want = b.escape; speed = max(speed,cruise*0.62) }
            let horizontal = unit(V3(b.heading.x,b.heading.y,0))
            let desired = unit(V3(want.x,want.y,0),horizontal)
            let yaw = atan2(simd_cross(horizontal,desired).z,simd_dot(horizontal,desired))
            let reach = speed*0.63+0.24
            let yawLimit = (k == 5 ? Float(1.62) : 2.12)*Self.step
            var bestHeading = b.heading, bestScore: Float = -.infinity
            let move = clamp(yaw,-yawLimit,yawLimit)
            let turns = [move, -yawLimit,yawLimit,Float(0)]
            let slopes = [clamp(want.z,-0.48,escaping ? 0.59 : 0.48),Float(0.40),Float(-0.40)]
            for turn in turns {
                let flat = horizontal*cos(turn)+V3(-horizontal.y,horizontal.x,0)*sin(turn)
                for slope in slopes {
                    let z = b.heading.z + clamp(slope-b.heading.z,-0.085,0.085)
                    let head = V3(flat.x*sqrt(1-z*z),flat.y*sqrt(1-z*z),z)
                    let future = b.p + head*reach
                    let clear = field.clear(b.p,future,b.radius+0.025)
                    let room = field.distance(future)
                    let wall = simd_distance(future,bounds(future,s))
                    let affinity = simd_dot(head,want)
                    let score = escaping ? affinity : affinity*0.66 + (clear ? 2 : 0) + min(room-b.radius,0.25)*1.3 - wall*6
                    if score > bestScore { bestHeading = head; bestScore = score }
                }
            }
            let clearAhead = field.clear(b.p,b.p+bestHeading*(escaping ? 0.24 : reach),b.radius+(escaping ? 0 : 0.025))
            let brake = clearAhead ? Float(1) : 0
            let wantedV = bestHeading*speed*brake
            let impulse = wantedV-b.v
            var newV = b.v + impulse*min(1,Self.step*(brake < 1 ? 8.5 : 4.3))
            let p = b.p+newV*Self.step
            if simd_distance(p,bounds(p,s)) <= simd_distance(b.p,bounds(b.p,s))+0.000001,
               field.clear(b.p,p,b.radius) {
                b.p = p
                if brake < 1 && speed > 0.05 { b.blocked += 1 }
                else { b.blocked = max(0,b.blocked-1) }
            } else {
                newV = .zero
                b.blocked += 1
            }
            b.v = newV
            // Keep turning slowly when blocked, but face actual travel whenever moving.
            b.heading = simd_length(newV) > 0.095 ? unit(newV,bestHeading) : bestHeading
            bodies[key] = b
        }
    }
}
