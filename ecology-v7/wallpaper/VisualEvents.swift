import Foundation
import CryptoKit

struct VisualEvent: Decodable {
    let event_id, kind, source, layer, zone, actor_id, species, result: String
    let time: Int
    let prey_id, prey_species, cause: String?
    let amount: Double?
    var duration: Double { kind == "feeding" ? 2.5 : 4 }
}

private struct VisualPacket: Decodable {
    let schema, ecology_digest, digest: String
    let source_t: Int
}

struct VisualFrame {
    let event: VisualEvent
    let source: String
    let start: Double
    var elapsed: Double
    var opacity: Double { event.kind == "feeding" ? 1 : min(1, (4-elapsed)/2) }
}

final class VisualEvents {
    private let prefs: UserDefaults
    private static let key = "worldaquarium.autoFeedCloseup"
    private(set) var autoFeed: Bool
    init(prefs: UserDefaults = .standard) {
        self.prefs = prefs
        autoFeed = prefs.bool(forKey: Self.key)
    }
    func setAutoFeed(_ on: Bool) {
        autoFeed = on
        prefs.set(on, forKey: Self.key)
        if !on, frame?.source == "auto", frame?.event.kind == "feeding" { stop() }
    }
    private var epoch: UUID?
    var bound: Bool { epoch != nil }
    private var ecology = "", digest = ""
    private var day = -1
    private var schedule = [String:Int]()
    private var queue = [(event:VisualEvent, start:Double)]()
    private(set) var latestFeed: VisualEvent?
    private(set) var latestDeath: VisualEvent?
    private(set) var frame: VisualFrame?
    private let causes: Set<String> = ["dry","host_death","lost_root","old_age","egg_reserve",
                                       "oxygen_debt","body_depletion","starvation"]

    func matches(_ w: MotionWindow, _ s: Snapshot) -> Bool {
        epoch == w.epoch && ecology == w.digest && ecology == s.digest && day == s.day &&
        digest == w.visual_digest && schedule == w.visual && s.online == true && s.estimated != true
    }

    func accept(_ data: Data, snapshot s: Snapshot, motion w: MotionWindow, nowMS: Double) throws {
        let bad = CocoaError(.fileReadCorruptFile)
        // Hash the exact canonical bytes, not a re-encoding of JSON floating-point values.
        guard data.count <= 131072, data.last == 125,
              let key = data.range(of: Data(",\"events\":".utf8), options: .backwards) else { throw bad }
        let raw = data[key.upperBound..<data.index(before: data.endIndex)]
        guard raw.first == 91, raw.last == 93 else { throw bad }
        let sha = SHA256.hash(data: raw).map { String(format:"%02x",$0) }.joined()
        let p = try JSONDecoder().decode(VisualPacket.self, from: data)
        let events = try JSONDecoder().decode([VisualEvent].self, from:raw)
        guard p.schema == "wa.visual.1", p.digest == sha, w.visual_digest == sha,
              let times = w.visual, w.matches(s), p.ecology_digest == s.digest,
              p.source_t >= 0, p.source_t % 24 == 0, p.source_t / 24 == s.day,
              events.count <= 64 else { throw bad }

        var ids = Set<String>(), eligible = [String:VisualEvent]()
        var previous: (Int,String)?
        var death: VisualEvent?, feed: VisualEvent?
        for e in events {
            let id = e.event_id.split(separator: ":", omittingEmptySubsequences:false)
            guard id.count == 2, id[0] == String(e.time), !id[1].isEmpty,
                  id[1].utf8.allSatisfy({ (48...57).contains($0) }), ids.insert(e.event_id).inserted,
                  e.time >= 0, e.time < p.source_t, e.source == "r2",
                  ["A","A2","B","B2","C","C2"].contains(e.layer), e.zone == String(e.layer.prefix(1)),
                  !e.actor_id.isEmpty, s.catalog.contains(e.species) else { throw bad }
            if let previous, previous >= (e.time,e.event_id) { throw bad }
            previous = (e.time,e.event_id)
            switch e.kind {
            case "feeding":
                guard let amount = e.amount, amount.isFinite, amount > 0, e.result == "accepted",
                      e.cause == nil, e.prey_id == nil, e.prey_species == nil,
                      s.actors.contains(e.actor_id), s.actor(e.actor_id)?.species == e.species else { throw bad }
                feed = e
                if e.time >= p.source_t-24 { eligible[e.event_id] = e }
            case "natural_death":
                guard e.result == "dead", let cause = e.cause, causes.contains(cause),
                      e.prey_id == nil, e.prey_species == nil, e.amount == nil,
                      let d = s.confirmedDeath(e.actor_id), d.day == e.time/24,
                      d.cause == cause, s.actor(e.actor_id) == nil else { throw bad }
                death = e
            case "predation":
                guard e.result == "accepted", e.cause == "caught",
                      s.predation_events?.contains(where: {
                          $0.event_id == e.event_id && $0.time == e.time && $0.layer == e.layer &&
                          $0.pred_id == e.actor_id && $0.pred_species == e.species &&
                          $0.prey_id == e.prey_id && $0.prey_species == e.prey_species
                      }) == true else { throw bad }
            default: throw bad
            }
        }
        if let death, death.time >= p.source_t-24 { eligible[death.event_id] = death }
        var next = [(event:VisualEvent, start:Double)]()
        for (id, ms) in times {
            guard let event = eligible[id], ms > 0 else { throw bad }
            if Double(ms) > nowMS { next.append((event,Double(ms))) }
        }
        // Polling an unchanged timeline never re-arms consumed or stopped events.
        if matches(w,s) { return }
        stop()
        queue = next.sorted { $0.start < $1.start }
        epoch = w.epoch; ecology = s.digest; digest = sha; day = s.day; schedule = times
        latestFeed = feed; latestDeath = death
    }

    func reset() {
        stop()
        epoch = nil; latestFeed = nil; latestDeath = nil; schedule.removeAll()
    }
    func stop() { frame = nil }
    func replay(nowMS: Double) {
        guard frame == nil, let feed = latestFeed else { return }
        frame = VisualFrame(event:feed, source:"manual", start:nowMS, elapsed:0)
    }

    // Consume due slots even while another replay owns the camera. Never catch up later.
    func tick(nowMS: Double, hunting: Bool, panorama: Bool) -> Bool {
        let before = frame?.event.event_id
        if let f = frame {
            let t = max(f.elapsed,(nowMS-f.start)/1000)
            if hunting || t >= f.event.duration { stop() }
            else { frame?.elapsed = t }
        }
        while let due = queue.first, due.start <= nowMS {
            queue.removeFirst()
            if due.event.kind == "feeding" && !autoFeed { continue }
            let t = (nowMS-due.start)/1000
            guard !hunting, frame == nil, t < 1,
                  panorama || due.event.kind == "natural_death" else { continue }
            frame = VisualFrame(event:due.event, source:"auto", start:due.start, elapsed:t)
        }
        return before != frame?.event.event_id
    }

    var status: [String:Any] {
        let e = frame?.event
        return ["auto_feed":autoFeed, "event_id":e?.event_id ?? "", "kind":e?.kind ?? "", "actor_id":e?.actor_id ?? "",
                "species":e?.species ?? "", "cause":e?.cause ?? "", "elapsed":frame?.elapsed ?? 0,
                "source":frame?.source ?? ""]
    }
}
