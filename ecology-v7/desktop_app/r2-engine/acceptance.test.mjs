import {test} from 'node:test'
import assert from 'node:assert/strict'
import {River,makeFish,bio,vec,fish,level} from './model.mjs'
import {upkeepFish,commitFishUpkeep,fishStages,attackCandidates,wholeFish,fishOrders,starvation,breed} from './fauna.mjs'
import {wetCapacity,feedLevel,feedingSnapshot,poolOrders,produceAndDecay} from './pools.mjs'
import {collect,replay} from './replay.mjs'

const near=(x,y,d=1e-9)=>assert.ok(Math.abs(x-y)<d,`${x} != ${y}`)
const put=(r,l,k,c)=>r.p[l][k]=bio(k,c)
const oxygen=(r,l,c)=>r.p[l].DO=vec(0,0,0,c)
function isolated(){
 const r=new River()
 r.f.clear()
 for(const l of Object.keys(r.p))r.p[l]=r.v(l)?{W:r.p[l].W,DO:r.p[l].DO}:{}
 r.begin()
 return r
}
function add(r,id,s,stage='A',B=null,l='A'){
 const f=makeFish(id,s,stage,l)
 if(B!=null){f.B=f.Bmax=B;f.G=0;f.S=0}
 r.register(f);return f
}
const embryoStep=r=>{const u=upkeepFish(r);commitFishUpkeep(r,u,u.demand)}
test('RD-01: exact paid/unpaid egg hours, early death, and last-hour ordering',()=>{
 for(const scenario of ['lost','interrupted','normal','lastLost']){
  const r=isolated(),f=add(r,'e','MF','E'),H=60,e=fish.MF.e
  put(r,'A','GR',432)
  let stop=31
  if(scenario==='normal'||scenario==='lastLost'){
   const guard=add(r,'guard','MF','A',4)
   guard.nest='nest';f.eggNest='nest';r.nests.nest={c:'A',s:'MF',slot:1,guards:[guard.id],young:[f.id]}
   stop=60
  }
  for(let i=1;i<=stop;i++){
   if(i===60&&scenario==='lastLost')r.f.get('guard').nest=null
   if(i===31&&scenario==='interrupted'){
    oxygen(r,'A',0);embryoStep(r)
    assert.deepEqual([f.paid,f.extra],[30,30]);assert.ok(r.f.has(f.id))
    oxygen(r,'A',100)
   }
   embryoStep(r)
   if(i===30&&stop===31){assert.deepEqual([f.paid,f.extra],[30,30]);near(f.egg,.9*e,1e-14);assert.ok(r.f.has(f.id))}
  }
  fishStages(r)
  if(scenario==='normal'){assert.equal(f.stage,'Y');assert.equal(f.paid,H);near(f.B,.45*e,1e-14)}
  else {assert.ok(!r.f.has(f.id));assert.equal(r.life.e.exit_or_death.why,'egg_reserve')
   if(stop===31)near(r.x('A','FP'),e*269/300,1e-14)
   const d=r.x('A','FP');embryoStep(r);assert.equal(r.x('A','FP'),d)
  }
 }
})
test('RD-02: ordered indivisible kills, oxygen rejection, and shared remaining particle oxygen',()=>{
 for(const [R,B1,B2,accepted,rest] of [[.15,.375,.375,'p1',.05],[.10,.375,.375,'p1',0],[.09,.375,.30,'p2',.01]]){
  for(const order of [0,1]){
   const r=isolated(),a=add(r,'a','AO','A',24),b=add(r,'b','AO','A',24)
   add(r,'p1','CH','J',B1);add(r,'p2','CH','J',B2);oxygen(r,'A',R)
   const data=[['a','p1'],['b','p2']];wholeFish(r,order?data.reverse():data)
   assert.ok(!r.f.has(accepted));near(r.x('A','DO'),rest)
   assert.equal(r.f.has(accepted==='p1'?'p2':'p1'),true)
   assert.equal((accepted==='p1'?b:a).feed_ready_at,0)
   if(R===.15){
    let grant=0
    put(r,'A','IN',.375)
    feedLevel(r,[{id:'test',l:'A',cost:.375,items:[['A','IN']],apply:v=>{grant=v[0];r.oxygenLeg('A',-8/3*.10*v[0],'fixture')}}],feedingSnapshot(r))
    near(grant,.1875)
   }
  }
 }
 const r=isolated();add(r,'a','AO','A',24);add(r,'b','AO','A',24);add(r,'same','CH','J',.375)
 const prev=r.stats.CH.dead;wholeFish(r,[['b','same'],['a','same']]);assert.equal(r.stats.CH.dead,prev+1)
 assert.ok(r.killLock.has('a'));assert.ok(!r.killLock.has('b'))
})
test('RD-03: attached area only, no refill, shrink transfers actual CNP',()=>{
 const r=new River()
 for(const [c,area,pa] of [['A',46.8,70.2],['B',21.6,32.4],['C',0,0],['P',22.8,34.2]]){
  near(r.area(c),area);near(r.x(r.bt(c),'PA'),pa)
 }
 near(r.totals().L[4],154.8)
 near(feedingSnapshot(r)['A/PA'][0],52.65)
 r.p.A.GR=vec();r.p.A.FL=vec();put(r,'A','PA',200);r.p.A.FP=vec();r.p.A['AQj:0']=vec() // isolate PA transfer from same-phase AQ root loss
 wetCapacity(r);near(r.x('A','PA'),180);near(r.x('A','FP'),20);near(r.p.A.FP[1],2.4)
 r.p.A.PA=vec();put(r,'A','GR',432);wetCapacity(r);assert.equal(r.x('A','PA'),0)
})
test('RD-04: all feeding disabled through cooldown threshold',()=>{
 const r=isolated(),pred=add(r,'a','AO','A',24)
 add(r,'p','CH','J',.125);r.t=7;r.u=()=>0
 assert.deepEqual(attackCandidates(r),[['a','p']]);wholeFish(r)
 assert.equal(pred.feed_ready_at,10)
 put(r,'A','IN',1)
 for(let t=7;t<10;t++){r.t=t;assert.equal(fishOrders(r).length,0)}
 r.t=10;assert.equal(fishOrders(r).length,1)
})
test('H0/H1: local W-to-P stays live; terminal exit and tagged re-entry are unique',()=>{
 const rows=[],r=new River(42,'SC-O',x=>rows.push(x)),x=[...r.f.values()].find(f=>f.s==='AO')
 x.tag='tag-a'
 r.begin();const n=r.f.size,total=r.totals().L
 r.swim(x,'P','boundary_fixture');assert.equal(r.f.size,n);assert.deepEqual(r.totals().L,total)
 r.close(x,'boundary_fixture','G-D');assert.equal(r.f.size,n-1)
 near(total[0]-r.totals().L[0],x.B+x.S+x.G)
 r.t=6;r.u=()=>0
 const good={id:'tag-return',gate:'G-D',s:'AO',stage:'A',c:'P',q:1,p:.10,tag:x.tag,state:{B:x.B*.8,S:0,G:0,stage:'A'}}
 const guest={...good,tag:undefined,state:undefined,id:'untagged'}
 const bad={...good,id:'renamed'}
 assert.deepEqual(r.admit([good,guest]).sort(),[1,1]);assert.deepEqual(r.admit([good,bad]),[0,0])
 assert.equal(rows.filter(x=>x.kind==='return').length,1)
 assert.equal(rows.filter(x=>x.kind==='immigration').length,1)
 assert.equal(rows.filter(x=>x.kind==='death').length,0)
 const z=new River(42,'SC-L0');z.t=6;z.u=()=>0;assert.deepEqual(z.admit([good,guest]),[0,0])
})
test('H0: zero-oxygen drift, gap prefix, and no-food entry enters normal mortality pathway',()=>{
 const r=isolated();r.t=120*24+6;r.h=level(r.t)
 const [P_V]=[r.v('P')]
 oxygen(r,'P',0)
 put(r,'A','FL',10) // root area .5 m², exactly two nursery slots
 r.u=()=>0
 assert.deepEqual(r.admit([{id:'PNegg',gate:'G-R',s:'PN',stage:'E',c:'P',q:12,p:.1}]),[2])
 assert.equal(r.f.size,2);assert.equal(r.v('P'),P_V)
 for(let i=0;i<12;i++)embryoStep(r)
 assert.equal(r.f.size,0);near(r.x('P','FP'),2*fish.PN.e,1e-12)
 const a=isolated()
 a.t=6;a.u=()=>.04;oxygen(a,'P',0)
 assert.deepEqual(a.admit([{id:'now',gate:'G-D',s:'HM',stage:'A',c:'P',q:1,p:.10}]),[1])
 const fish0=[...a.f.values()][0]
 assert.deepEqual(fishOrders(a),[])
 fish0.S=0;fish0.G=0;fish0.debt=11;embryoStep(a)
 assert.equal(a.life[fish0.id].exit_or_death.why,'oxygen_debt')
})
test('H2/H3: MA first bite restricted to CN, and finite co-located food is shared',()=>{
 const r=isolated(),f=add(r,'ma','MA','F',null)
 put(r,'A','GR',72) // legal MA first-feeding habitat
 put(r,'A','CLj:0',40);put(r,'A','CP',40);assert.equal(fishOrders(r).length,0)
 put(r,'A','CN:0',.1);assert.equal(fishOrders(r).length,1)
 const x=isolated(),a=add(x,'a','PN','A',24),b=add(x,'b','PN','A',24)
 put(x,'A','PA',.02);feedLevel(x,fishOrders(x),feedingSnapshot(x))
 near(a.meal,.0075);near(b.meal,.0075);near(x.x('A','PA'),.005)
 a.S=0;a.fast=fish.PN.fast-1;a.gain=0;a.m=.001;starvation(x)
 assert.equal(x.life.a.exit_or_death.why,'starvation')
})
test('H4: only registered subpatch restarts, fueled from real prey and bounded by daily cap',()=>{
 const r=isolated();r.patch.A=.0999;put(r,'A','PH',1)
 r.p.A.patch=vec();const snapshot=feedingSnapshot(r)
 feedLevel(r,poolOrders(r,['patch','M0'],snapshot),snapshot)
 assert.ok(r.x('A','patch')>0);assert.ok(r.patch.A<=.10+1e-14);assert.equal(r.x('A','M0'),0)
})
test('H5: DOC can drive MB oxygen demand; no spontaneous released adsorbed P',()=>{
 const trial=(doc,ads)=>{
  const r=isolated();r.t=3
  put(r,'A','DOC',doc);put(r,'A','MBa',5);r.p.A.ads=vec(0,0,ads);oxygen(r,'A',5)
  produceAndDecay(r);return {oxygen:r.x('A','DO'),P:r.x('A','PO4')}
 }
 assert.ok(trial(2,0).oxygen<trial(1,0).oxygen)
 assert.ok(trial(2,1).P>trial(2,0).P)
})
test('H5/replay: 1/10/90-hour budgets, identical duplicate safe, modified event detected',async()=>{
 const run=collect({hours:10,seed:42})
 const z=await replay(run.out);assert.deepEqual(z.report.totals,run.r.totals())
 const dupe=[...run.out];dupe.splice(2,0,run.out[1]);assert.equal((await replay(dupe)).uniqueEvents,z.uniqueEvents)
 const altered=[...run.out];altered[1]={...altered[1],madeUp:1};await assert.rejects(()=>replay(altered),/mismatch/)
 const r=new River()
 for(const n of [1,9,80]){r.run(n);for(const v of Object.values(r.maxErr))assert.ok(Math.max(...v)<1e-6)}
})

test('H1: tagged OB mouth brood must return as a single complete package',()=>{
 const r=new River();r.t=6;r.u=()=>0
 const adult=[...r.f.values()].find(x=>x.s==='OB')
 adult.tag='father';adult.mouth=true
 r.swim(adult,'P','fixture')
 const a=add(r,'old-egg1','OB','E',null,'P'),b=add(r,'old-egg2','OB','E',null,'P')
 for(const f of [a,b]){f.holder=adult.id;f.tag=f.id;f.eggId=f.id}
 r.begin();const before=r.totals().L
 r.close(adult,'fixture','G-D')
 assert.ok(!r.f.has(adult.id)&&!r.f.has(a.id)&&!r.f.has(b.id))
 const request={gate:'G-D',s:'OB',stage:'A',c:'P',q:1,p:.1,tag:adult.tag,state:{stage:'A',B:adult.B,S:adult.S,G:adult.G}}
 const child=f=>({s:'OB',stage:'E',tag:f.tag,B:0,egg:f.egg})
 assert.deepEqual(r.admit([{...request,id:'incomplete',children:[child(a)]}]),[0])
 assert.deepEqual(r.admit([{...request,id:'complete',children:[child(a),child(b)]}]),[1])
 near(r.totals().L[0],before[0]);near(r.totals().L[1],before[1])
 const parent=r.f.get('complete:1')
 assert.equal(r.family(parent).length,2)
 assert.deepEqual(r.family(parent).map(x=>x.eggId),[a.id,b.id])
 assert.deepEqual(r.admit([{...request,id:'complete',children:[child(a),child(b)]}]),[0])
 r.check()
})
test('H1: last drain disposes each material once and does not create wet carcasses',()=>{
 const r=isolated();r.t=347*24;r.h=.201
 r.p.C.W=vec(0,0,0,0,.072);oxygen(r,'C',.36)
 put(r,'C','RTj:0',.00072);put(r,'C','RTerest',.005);put(r,'C','CA',1);put(r,'C','IM',.1);put(r,'C','sed',.3)
 const pC=r.totals().P[0]
 r.begin();r.dry()
 near(r.v('C'),0);near(r.x('C','dry'),1.1);near(r.x('C','drySed'),.3)
 near(r.totals().P[0]-pC,.00072);near(r.x('C','FP'),0);near(r.x('C','RTerest'),.005);r.check()
})
test('H6: local MF spawning has paid CNP, unique egg slices and only local F1 ancestry',()=>{
 const r=isolated();r.t=61*24+6
 put(r,'A','GR',432)
 const mom=add(r,'dam','MF','A',3),dad=add(r,'sire','MF','A',3)
 mom.sex='F';dad.sex='M';mom.lineage=dad.lineage='F0'
 mom.S=dad.S=.6;mom.G=dad.G=.12
 r.begin();breed(r)
 assert.equal(r.stats.MF.eggs,40)
 assert.equal([...r.f.values()].filter(f=>f.stage==='E'&&f.lineage==='F1'&&f.sire===dad.id&&f.dam===mom.id).length,40)
 assert.equal(Object.values(r.batches)[0].total,40)
 r.check()
})
test('logging does not affect local outcomes, event IDs or life history; SC-R and SC-L0 match without tags',()=>{
 const logged=collect({hours:8}),plain=new River().run(8)
 assert.deepEqual(plain.life,logged.r.life)
 assert.deepEqual(plain.totals(),logged.r.totals())
 const a=new River(42,'SC-L0').run(8),b=new River(42,'SC-R').run(8)
 assert.deepEqual(a.totals(),b.totals());assert.deepEqual(a.life,b.life)
})

test('observation clock and camera never create ecological events',async()=>{
 const {observe,ecologicalHour}=await import('./observe.mjs'),r=isolated(),f=add(r,'watch','AO','A',24)
 assert.equal(ecologicalHour(24*3600*1000),290)
 r.swim(f,'P','fixture')
 const before=r.totals().L
 assert.deepEqual(observe(r,'watch').tracking,{status:'present',visit_id:'watch',species:'AO',stage:'A',cell:'P',layer:'surface',inFrame:false,holder:null})
 assert.deepEqual(r.totals().L,before)
 r.close(f,'fixture','G-D')
 assert.equal(observe(r,'watch').tracking.status,'exited_local')
 assert.equal(observe(r,'watch').tracking.cause,undefined)
})
test('reaction snapshots: newly produced O₂ is unavailable to same-phase MB',()=>{
 const r=isolated();r.t=12
 oxygen(r,'A',0)
 put(r,'A','PH',10);put(r,'A','MBa',5);put(r,'A','DOC',5)
 r.p.A.DIC=vec(50);r.p.A.NH4=vec(0,10);r.p.A.PO4=vec(0,0,10)
 produceAndDecay(r)
 assert.ok(r.x('A','DO')>0)
 near(r.x('A','DOC'),5)
 assert.ok(r.x('A','MBa')<=5)
})
