import Foundation
@main struct Check {
    static func main() throws {
        let e:[String:Any]=["event_id":"5:1917","result":"accepted","layer":"B","pred_id":"B-OB-A-1","prey_id":"B-TA-J-1","pred_species":"OB","prey_species":"TA","time":5,"pred_cm":57.75,"prey_cm":6.30]
        func scene(_ day:Int,_ online:Bool=true,_ events:[[String:Any]]=[] )throws->Snapshot {
            let data:[String:Any]=["schema":"world-aquarium.wallpaper.v1","online":online,"estimated": !online,"predation_events":events,"actors":[],"fish":[],"deaths":["B-TA-J-1":["day":0,"cause":"caught"]],"digest":"unit","moina":0,"day":day,"water":0,"food":0,"film":0,"litter":0,"sediment":0,"flood":false,"night":false,"population":[:],"catalog":["TA","OB"]]
            return try JSONDecoder().decode(Snapshot.self,from:JSONSerialization.data(withJSONObject:data))
        }
        let p=HuntPlayer(), first=try scene(0), second=try scene(1,true,[e,e])
        func step(_ now:Double,wide:Bool=true){ _=p.tick(now,panorama:wide,exercise:false) }
        p.observe(first);step(1);precondition(!p.ready)
        p.observe(second);step(3,wide:false);step(8,wide:false)
        precondition(p.frame==nil)
        step(9);step(10);precondition(p.frame?.event.event_id=="5:1917")
        step(14);precondition(p.frame?.gap==0 && p.frame?.visible==true)
        step(15);precondition(p.frame?.visible==false)
        step(17);p.observe(second);step(18)
        precondition(p.ready && p.frame==nil && p.status["auto_count"] as? Int == 1)
        p.replay();precondition(p.frame != nil);p.stop();precondition(p.frame==nil && p.ready)
        p.observe(try scene(1,false,[e]));precondition(!p.ready)
        p.observe(second);step(30);step(31);precondition(p.ready && p.frame==nil)
        let q=HuntPlayer();q.observe(second);_=q.tick(1,panorama:true,exercise:false);_=q.tick(5,panorama:true,exercise:false)
        precondition(q.ready && q.frame==nil)
        print("PASS: first sync, offline, reconnect, POV deferral, duplicate ID, contact, swallowing, stop")
    }
}
