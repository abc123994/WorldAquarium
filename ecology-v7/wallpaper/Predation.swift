import Foundation
import simd

// The engine supplies identities, length and outcome, not continuous trajectories.
// This is a short, explicitly labelled reconstruction, never an extra simulation.
struct HuntFrame {
    let event: Hunt
    let elapsed: Float
    let predator, prey: Pose
    let phase: String
    let gap, bite, intake: Float
    var visible: Bool { intake < 1 }
    init(_ e:Hunt, _ t:Float) {
        event=e; elapsed=t
        func ease(_ a:Float,_ b:Float)->Float {
            let x=min(1,max(0,(t-a)/(b-a)));return x*x*(3-2*x)
        }
        let approach=ease(0,1.6), flee=ease(1.4,3.22), dash=ease(2.95,4)
        phase = t<1.4 ? "approach" : t<2.95 ? "escape" : t<4 ? "strike" : t<4.9 ? "swallow" : "aftermath"
        intake=ease(4.07,4.84)
        bite=ease(3.48,4.02)*(1-ease(4.48,4.92))
        let push=ease(4,5.98)
        let z=3.8 + 0.04*sin(t*3)
        let x:Float = -0.74 + 0.43*approach + 0.26*flee + 1.07*dash + 0.54*push
        let tilt:Float = -0.11 + 0.17*approach + 0.13*flee - 0.19*dash - 0.12*push
        let forward=simd_normalize(V3(1,0,tilt))
        let jaw=V3(x,-6.6,z+0.13*flee-0.13*dash-0.17*push)
        let size:Float=1.68
        let small=size*sqrt(e.prey_cm/e.pred_cm)
        let tailBeat=t*1.45 + 5*flee + 4*dash
        predator=Pose(xyzSize:V4(jaw-forward*(size*0.48),size),direction:V4(forward,tailBeat))
        let zig:Float=0.31*sin(flee*7.6)*flee + 0.11*sin(t*4)
        let escape:Float=(0.12+zig)*(1-dash)
        let tail=V3(-0.04+0.10*approach+0.75*flee+0.21*dash,-6.6,jaw.z+escape)
        // The snout is not at body height (notably the upturned OB jaw).
        // Seat the caudal fork behind the near lip before any intake. Feed the
        // whole mesh through the gape and into the wider part of the head.
        let lipZ:Float = e.pred_species=="OB" ? 0.05927 : (e.pred_species=="HM" ? 0.028 : 0.0043)
        let up=V3(-forward.z,0,forward.x)
        let mouth = jaw + up*(size*lipZ)
        let seat = mouth - forward*(size*0.052) - up*(size*lipZ*0.28)
        let root = simd_mix(tail,seat,V3(repeating:dash))
        let dir=simd_normalize(V3(1,0,(1-dash)*0.44*cos(flee*7.6)))
        // Upper bound on remaining approach along the predator's forward axis.
        gap=max(0,simd_dot(root-mouth,forward))
        let through = intake*(small+0.095)
        let center=root+dir*(small*0.52-through)+V3(0,0.15*dash,-intake*size*lipZ*0.60)
        prey=Pose(xyzSize:V4(center,small),direction:V4(dir,3*t+12*flee+6*dash))
    }
}

final class HuntPlayer {
    var frame:HuntFrame?
    var latest:Hunt?
    private var lastOnline=false
    private var lastDay=0
    private var queue=[Hunt]()
    private var starts=[String:Double]()
    private var deferredUntil=0.0
    private var synchronized=false
    private var began=0.0
    private var idleFrom=0.0
    private var source=""
    private var automatic=0, manual=0
    private(set) var tested=false
    var ready:Bool { latest != nil && frame == nil && queue.isEmpty }
    var buttonEnabled=false
    func disconnect(){lastOnline=false;latest=nil;stop()}
    func observe(_ s:Snapshot, hunts:[String:Int]? = nil) {
        guard s.online==true,s.estimated != true else {
            lastOnline=false;latest=nil;stop();return
        }
        let valid=(s.predation_events ?? []).filter {
            $0.result=="accepted" && ["A","A2","B","B2","C","C2"].contains($0.layer)
            && s.confirmedDeath($0.prey_id)?.cause=="caught"
            && s.catalog.contains($0.pred_species) && s.catalog.contains($0.prey_species)
            && $0.pred_cm>0 && $0.prey_cm>0 && $0.time>=0 && $0.time/24<s.day
        }
        latest=valid.last
        if lastOnline && s.day>lastDay {
            var known=Set(queue.map { $0.event_id })
            for e in valid where e.time/24>=lastDay && known.insert(e.event_id).inserted {
                if let hunts {
                    guard let ms=hunts[e.event_id] else {continue}
                    starts[e.event_id]=Double(ms)/1000
                }
                queue.append(e)
            }
        }
        if hunts != nil {queue.sort { (starts[$0.event_id] ?? 0) < (starts[$1.event_id] ?? 0) }}
        lastOnline=true; lastDay=s.day
    }
    func stop(){ frame=nil;queue.removeAll();starts.removeAll();deferredUntil=0;idleFrom=0 }
    private func start(_ e:Hunt,_ now:Double,_ origin:String) {
        synchronized=false;began=now;idleFrom=0;source=origin;frame=HuntFrame(e,0)
    }
    func replay(){
        guard ready,let e=latest else{return}
        manual+=1; start(e,ProcessInfo.processInfo.systemUptime,"manual")
    }
    func tick(_ now:Double,panorama:Bool,exercise:Bool, serverTime:Double? = nil)->Bool {
        if let active=frame {
            let t=Float(max(0,(synchronized ? (serverTime ?? began) : now)-began))
            if t<6 { frame=HuntFrame(active.event,t);return false }
            frame=nil;idleFrom=now;return true
        }
        if !panorama {
            deferredUntil=serverTime ?? 0
            idleFrom=0;return false
        }
        if let first=queue.first, let scheduled=starts[first.event_id], scheduled>deferredUntil {
            guard let serverTime, serverTime>=scheduled else {return false}
            starts.removeValue(forKey:first.event_id)
            queue.removeFirst()
            guard serverTime-scheduled<6 else {return true}
            automatic+=1;start(first,scheduled,"auto");synchronized=true
            frame=HuntFrame(first,Float(serverTime-scheduled));return true
        }
        if idleFrom==0 {idleFrom=now}
        if !queue.isEmpty && now-idleFrom>0.65 {
            let e=queue.removeFirst()
            starts.removeValue(forKey:e.event_id)
            automatic+=1;start(e,now,"auto");return true
        }
        if exercise && ready && !tested && now-idleFrom>2 {tested=true;return true}
        return false
    }
    var status:[String:Any] {
        ["phase":frame?.phase ?? "idle","event_id":frame?.event.event_id ?? "",
         "auto_count":automatic,"manual_count":manual,"menu_enabled":buttonEnabled,
         "source":frame == nil ? "" : source,"gap":frame?.gap ?? -1,
         "prey_visible":frame?.visible ?? false,"prey_z":frame?.prey.center.z ?? 0,
         "pred_id":frame?.event.pred_id ?? "","prey_id":frame?.event.prey_id ?? "",
         "elapsed":frame?.elapsed ?? 0,"intake":frame?.intake ?? 0]
    }
}
