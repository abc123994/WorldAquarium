import {fish, bio, vec} from './model.mjs'

const {min,max,ceil,floor}=Math
export const cells=['A','B','C','P']
const adj={A:['B'],B:['A','C','P'],C:['B','P'],P:['B','C']}
const forest=['CM','TA','SF','RM','MA','OB']
const cmp=(a,b)=>a<b?-1:a>b?1:0
const sorted=(r)=>[...r.f.values()].sort((a,b)=>cmp(a.id,b.id))
const water=(r,c)=>r.v(c)+r.v(c+'2')
const depth=(r,c)=>water(r,c)/72
const stageIndex=f=>['F','J','S','A'].indexOf(f.stage)
export const body=f=>f.B+f.S+f.G+f.Y+f.egg
const length=f=>Math.cbrt(1000*f.B)
const gateDepth=(r,g)=>g==='G-D'?.55+r.h:g==='G-R'?.30+r.h:max(0,r.h-.52)
const minDepth=f=>.02*fish[f.s].k*length(f)
const ration=f=>f.B*([.25,.12,.07,.05][stageIndex(f)]??0)/24
const mouth=f=>stageIndex(f)>0?max(fish[f.s].mouth,1.5*length(f)):fish[f.s].mouth
const isNest=(r,f)=>!!(f.nest&&r.nests[f.nest]?.guards.includes(f.id))
const anchored=(r,c)=>r.root(c)/72>=.05
const group=k=>k.split(':')[0]
const ordinary=['F','J','S','A']
const early=f=>stageIndex(f)<1
const width={PH:.01,MBs:.003,M0:.04,patch:.04,RTj:.09,RTa:.22,CLj:.25,CLa:.65,CN:.12,CP:.70,AQj:.6,AQa:2,PA:.1,FP:.1,MBa:.1,GR:.1,FL:.1,SE:1,FR:1,IN:2,IM:2}
const access={PA:.75,MBa:.3,GR:.5,FL:.8}
const fixed={PA:'bottom',MBa:'bottom',GR:'bottom',FL:'surface'}
const alias={RT:['RTj','RTa'],CL:['CLj','CLa'],AQ:['AQj','AQa']}
const canCross=(r,f,c,d)=>r.v(d)>0&&r.v(c)>0&&min(depth(r,c),depth(r,d))+1e-12>=minDepth(f)
function whitelist(r,f,l=f.l){
 const q=fish[f.s]
 if(!ordinary.includes(f.stage)||f.mouth||isDigesting(r,f))return []
 if(f.stage==='F')return nursery(r,f.s,l)?q.baby:[]
 return f.stage==='J'?[...q.baby,...(f.age>=q.days*24&&length(f)>=q.len?q.j:[])]:q.a
}
export function isDigesting(r,f){return r.t<f.feed_ready_at}
export function nursery(r,s,l){
 const c=l[0],root=(c==='A'||c==='C')&&anchored(r,c),kind=fish[s].first
 return !!r.v(l)&&(kind==='任一濕格'||kind==='N'&&root||kind==='N或B'&&(root||c==='B')||kind==='A或B'&&(c==='A'||c==='B'))
}
export function recordNursery(r,f){
 if(['E','Y','F'].includes(f.stage)&&!f.arrived&&nursery(r,f.s,f.l)){
  f.arrived=true;r.stats[f.s].arrived++;r.mark(f,'nursery_arrival')
 }
}
function eligibleFood(r,f,l=f.l){
 const c=l[0],wanted=new Set(whitelist(r,f,l).flatMap(x=>alias[x]||[x]))
 return [...new Set([l,c,r.bt(c)])].flatMap(loc=>Object.keys(r.p[loc]).filter(k=>{
  const g=group(k),at=fixed[g]
  return wanted.has(g)&&width[g]<=mouth(f)&&r.x(loc,k)>0&&(at==='bottom'?loc===r.bt(c):at==='surface'?loc===c:loc===l)
 }).map(k=>[loc,k]))
}
function legalPrey(a,b,l=a.l){
 if(b.l!==l||!['S','A'].includes(a.stage)||body(b)>.12*a.B||fish[b.s].k*length(b)*10>mouth(a))return false
 if(a.s==='AO')return b.stage==='J'&&['CH','MF','TA'].includes(b.s)
 if(a.s==='HM')return b.stage==='J'&&['CH','TA','MF','PN','SF'].includes(b.s)||['S','A'].includes(b.stage)&&b.s==='CH'
 return a.s==='OB'&&l.length===1&&b.stage==='J'&&['CH','TA'].includes(b.s)
}
function accessible(r,f,l){
 const p=eligibleFood(r,f,l).reduce((a,[loc,k])=>a+r.x(loc,k)*(access[group(k)]??1),0)
 return p+(whitelist(r,f,l).includes('fish')?[...r.f.values()].filter(x=>legalPrey(f,x,l)).reduce((a,x)=>a+body(x),0):0)
}
function next(r,f,c,end){
 if(c===end)return c
 const queue=[[c,null]],seen=new Set([c])
 for(const [from,first] of queue)for(const d of adj[from]){
  if(seen.has(d)||!canCross(r,f,from,d))continue
  if(d===end)return first||d
  seen.add(d);queue.push([d,first||d])
 }
}
export function moveFish(r){
 const decisions=[]
 for(const f of sorted(r)){
  if(early(f)||f.entered===r.t||f.moved===r.t)continue
  const c=f.l[0],p=r.pref(f.s,c),q=fish[f.s],locs=adj[c].filter(x=>canCross(r,f,c,x))
  const ox=r.do(p),schedule=r.hr===6||r.hr===18
  if(ox<2){
   const best=locs.filter(x=>r.do(r.pref(f.s,x))>ox).sort((a,b)=>r.do(r.pref(f.s,b))-r.do(r.pref(f.s,a))||cmp(a,b))[0]
   if(best){decisions.push([f,best,'oxygen_escape']);continue}
   if(c==='P'&&gateDepth(r,'G-D')>=minDepth(f)){decisions.push([f,null,'oxygen_escape','G-D']);continue}
  }
  if(!schedule||isNest(r,f)){if(f.l!==p)decisions.push([f,c,'layer_preference']);continue}
  if(r.t-f.entered<24){if(f.l!==p)decisions.push([f,c,'layer_preference']);continue}
  if(q.site==='R'&&f.stage==='A'&&r.day>=q.start-7&&r.day<q.end){
   if(c==='P'&&r.day>=q.start&&r.rising&&r.Q>0&&gateDepth(r,'G-R')>=minDepth(f))decisions.push([f,null,'river_migration','G-R'])
   else if(c!=='P'){const d=next(r,f,c,'P');if(d)decisions.push([f,d,'river_route'])}
   continue
  }
  if(forest.includes(f.s)&&!f.forest&&r.h>.52&&(r.day<q.start||r.day>=q.end)&&gateDepth(r,'G-F')>=minDepth(f)){
   if(c==='C'){decisions.push([f,null,'forest_visit','G-F']);continue}
   const d=next(r,f,c,'C');if(d){decisions.push([f,d,'forest_route']);continue}
  }
  const cur=accessible(r,f,p)
  if(!cur&&f.S<.1*f.B){
   if(c==='P'&&gateDepth(r,'G-D')>=minDepth(f)){decisions.push([f,null,'food_search','G-D']);continue}
   const d=next(r,f,c,'P');if(d&&d!==c){decisions.push([f,d,'food_search']);continue}
  }
  const dest=locs.map(x=>[x,accessible(r,f,r.pref(f.s,x))]).filter(([,x])=>x>cur).sort((a,b)=>b[1]-a[1]||cmp(a[0],b[0]))[0]
  if(dest||p!==f.l)decisions.push([f,dest?.[0]||c,'food_search'])
 }
 for(const [f,c,why,gate] of decisions){
  if(gate){r.close(f,why,gate);continue}
  const changed=c!==f.l[0]
  r.swim(f,r.pref(f.s,c),why)
  if(changed){f.moveCost=.0002*f.B;if(why==='oxygen_escape'&&f.nest)f.nest=null}
 }
 releaseNests(r)
}
export function releaseNests(r){
 for(const [id,n] of Object.entries(r.nests)){
  n.guards=n.guards.filter(x=>r.f.get(x)?.nest===id&&r.f.get(x)?.l[0]===n.c)
  const active=n.young.map(x=>r.f.get(x)).filter(Boolean)
  const opening=active.map(f=>f.opened_at).filter(Number.isFinite)
  const hatch=active.map(f=>f.hatched_at).filter(Number.isFinite)
  const end=n.s==='HM'&&hatch.length?min(...hatch)+48
   :opening.length&&(n.s==='MF'||n.s==='AO')?min(...opening)+24*(n.s==='MF'?10:14):Infinity
  if(r.t>=end||!active.length||!n.guards.length||n.slot>slots(r,n.s,n.c)){
   for(const id of n.guards){const f=r.f.get(id);if(f)f.nest=null}
   delete r.nests[id]
  }
 }
 for(const f of r.f.values())if(f.mouth&&!r.family(f).length)f.mouth=false
}
function slots(r,s,c){
 if(s==='AO')return c==='A'||c==='B'?2:0
 if(s==='MF')return anchored(r,c)?floor(r.root(c)/5):0
 if(s==='HM')return anchored(r,c)&&depth(r,c)>=.25&&depth(r,c)<=1?floor(r.root(c)/10):0
 return 0
}
function guarded(r,f){
 const n=r.nests[f.eggNest]
 return !!(n&&n.slot<=slots(r,n.s,n.c)&&n.guards.some(id=>r.f.get(id)?.l[0]===n.c&&r.f.get(id)?.nest===f.eggNest))
}
function drawFrom(f,q){
 for(const k of ['S','G','B']){const x=min(f[k],q);f[k]-=x;q-=x}
}
export function upkeepFish(r){
 const actions=[],oxy=Object.fromEntries(r.layers.map(l=>[l,r.x(l,'DO')])), demand={}
 for(const f of sorted(r)){
  if(!r.f.has(f.id))continue
  const q=fish[f.s],c=f.l[0],DO=r.do(f.l)
  f.m=0;f.gain=0;f.meal=0
  if(!r.v(f.l)||f.holder&&!r.f.has(f.holder)){r.close(f,!r.v(f.l)?'dry':'host_death',null,!r.v(f.l)?'dry':'CA');continue}
  if(f.stage==='E'&&f.s==='CH'&&!anchored(r,c)){r.close(f,'lost_root');continue}
  if(f.stage!=='E'&&f.age>=5*q.T*24){r.close(f,'old_age');continue}
  let req=0,d=0
  if(f.stage==='E'){
   d=Number(['MF','AO','HM'].includes(f.s)&&!guarded(r,f));req=(1+d)*q.e/(10*q.H)
  }else if(f.stage==='Y')req=DO>=2?.20*q.e/q.Y:0
  else req=f.m=f.B*[.025,.012,.006,.003][stageIndex(f)]/24+(f.moveCost||0)
  f.moveCost=0
  const avail=early(f)?req:min(req,f.S+f.G+f.B)
  demand[f.l]=(demand[f.l]||0)+avail*(8/3)
  actions.push({f,DO,req,avail,d})
 }
 return {actions,oxy,demand}
}
function open(r,f,start){
 f.stage='F';f.opened_at=start;f.initial=f.B+f.S+f.G;f.win=0;f.bites=0
 r.life[f.id].stage='F';r.mark(f,'opened_at');r.stats[f.s].opened++
}
export function commitFishUpkeep(r,upkeep,total){
 for(const {f,DO,req,avail,d} of upkeep.actions){
  if(!r.f.has(f.id))continue
  const q=fish[f.s],l=f.l,fraction=total[l]>0?min(1,upkeep.oxy[l]/total[l]):1
  const isEarly=f.stage==='E'||f.stage==='Y',full=fraction===1
  let paused=false
  if(f.stage==='E'){
   if(full){
    f.paid++;f.extra+=d;f.egg=q.e*(10*q.H-f.paid-f.extra)/(10*q.H)
    r.ox(l,bio('fish',req),'embryo_respiration')
    if(f.paid+f.extra>q.H){r.close(f,'egg_reserve');continue}
    if(f.paid===q.H)f.hatchPending=true
   }else paused=true
  }else if(f.stage==='Y'){
   if(DO>=2&&full){
    f.yh++;f.B=q.e*(.45+.25*f.yh/q.Y);f.Y=q.e*.45*(q.Y-f.yh)/q.Y
    r.ox(l,bio('fish',req),'yolk_respiration')
    if(f.yh===q.Y)f.openPending=true
   }else paused=true
  }else{
   drawFrom(f,avail)
   r.ox(l,bio('fish',avail*fraction),'fish_respiration')
   if(fraction<1)r.inc(l,'DOC',bio('fish',avail*(1-fraction)),'fish_anoxia')
  }
  if(DO>=3&&full&&!paused)f.debt=max(0,f.debt-.5)
  else f.debt+=max(0,1-DO/2,paused?1:(!isEarly&&req>0?1-fraction:0))
  if(f.debt>=12){r.close(f,'oxygen_debt');continue}
  if(f.stage!=='E'&&(f.B<=0||f.B<.7*f.Bmax)){r.close(f,'body_depletion');continue}
  f.Bmax=max(f.Bmax,f.B)
 }
}
export function assimilate(r,f,c){
 const reserve=min(c,max(0,.20*f.B-f.S));f.S+=reserve;c-=reserve
 if(f.stage==='A'){const gonad=min(c,max(0,.05*f.B-f.G));f.G+=gonad;c-=gonad}
 f.B+=c;f.Bmax=max(f.Bmax,f.B)
}
export function ingested(r,l,v,a,n,p){
 const C=min(a*v[0],.9*v[1]/n,.9*v[2]/p),N=C*n,P=C*p,burn=.10*v[0]
 r.oxygenLeg(l,-4*v[0]/15,'immediate_oxidation')
 r.inc(l,'DIC',vec(burn),'immediate_oxidation')
 r.inc(l,'FP',vec(v[0]-C-burn,(v[1]-N)/2,(v[2]-P)/2),'feeding_waste')
 r.inc(l,'NH4',vec(0,(v[1]-N)/2),'feeding_excretion')
 r.inc(l,'PO4',vec(0,0,(v[2]-P)/2),'feeding_excretion')
 return vec(C,N,P)
}
export function attackCandidates(r){
 const matches=[],all=sorted(r)
 for(const f of all){
  if(!whitelist(r,f).includes('fish')||isNest(r,f)||r.do(f.l)<1||!ration(f))continue
  const h=r.hr,time=f.s==='HM'?(h>=17||h<5):f.s==='AO'?(h>=7&&h<17):((h>=5&&h<7)||(h>=17&&h<19))
  if(!time)continue
  const prey=all.find(x=>legalPrey(f,x))
  if(prey){r.event('attack_exposure',{pred_id:f.id,species:f.s,layer:f.l,prey_id:prey.id});if(r.u(f.id,'attack')<.35*(1-r.root(f.l[0])/72))matches.push([f.id,prey.id])}
 }
 return matches
}
export function wholeFish(r,matches=attackCandidates(r)){
 r.killLock??=new Set()
 for(const [a,b] of [...matches].sort((x,y)=>cmp(x[0],y[0])||cmp(x[1],y[1]))){
  const f=r.f.get(a),g=r.f.get(b),l=f?.l||g?.l,v=g?bio('fish',body(g)):vec(),need=4*v[0]/15,R=l?r.x(l,'DO'):0
  let result='conflict'
  if(f&&g&&f.l===g.l&&!r.killLock.has(a)&&!r.killLock.has(b)&&ration(f)>0){
   if(R<need)result='oxygen'
   else{
    const deadline=r.t+max(1,ceil(v[0]/ration(f)))
    r.killLock.add(a);r.killLock.add(b);r.close(g,'caught')
    const gain=ingested(r,l,v,.40,.16,.025)[0]
    assimilate(r,f,gain);f.gain+=gain;f.meal+=v[0];f.feed_ready_at=deadline;result='accepted'
   }
  }
  r.event('Kill',{cell:l?.[0],layer:l,pred_id:a,prey_id:b,prey_CNP:v.slice(0,3),R_before:R,need,R_after:l?r.x(l,'DO'):0,result,feed_ready_at:f?.feed_ready_at})
 }
}
export function fishOrders(r){
 return sorted(r).flatMap(f=>{
  if(!ordinary.includes(f.stage)||r.do(f.l)<1||!ration(f))return []
  const items=eligibleFood(r,f)
  if(!items.length)return []
  return [{id:f.id,l:f.l,cost:ration(f),items,apply:v=>{
   const gain=ingested(r,f.l,v,.4,.16,.025)[0]
   assimilate(r,f,gain);f.gain+=gain;f.meal+=v[0]
  }}]
 })
}
export function starvation(r){
 for(const f of sorted(r)){
  if(!r.f.has(f.id)||!ordinary.includes(f.stage))continue
  if(f.meal>0&&!r.life[f.id].first_bite_at)r.mark(f,'first_bite_at')
  if(f.gain<f.m&&f.S===0)f.fast++;else f.fast=0
  if(f.fast>=fish[f.s].fast){r.close(f,'starvation');continue}
  if(f.stage==='F'&&f.win===23&&!f.sampled){
   f.sampled=true;r.stats[f.s].den++
   if(f.bites+f.meal>0)r.stats[f.s].success++
  }
 }
}
export function fishStages(r){
 for(const f of sorted(r)){
  if(!r.f.has(f.id))continue
  if(f.stage!=='E')f.age++
  if(f.hatchPending){
   f.hatchPending=false;f.stage='Y';f.hatched_at=r.t;f.age=0
   if(f.s==='CH'||!guarded(r,f))f.attached=false
   f.egg=0;f.B=f.Bmax=.45*fish[f.s].e;f.Y=f.B
   const id=f.eggId||f.id
   if(!r.hatchedEggs.has(id)){
    r.hatchedEggs.add(id);r.mark(f,'hatched_at');r.stats[f.s].hatched++
    if(r.batches[f.batch])r.batches[f.batch].hatched++
   }
  }else if(f.openPending){
   f.openPending=false;f.holder=null;f.attached=false;open(r,f,r.t+1)
  }else if(f.stage==='F'){
   f.win++;f.bites+=f.meal
   if(f.win===24){
    const z=f.B+f.S+f.G
    f.streak=f.bites>0&&z>f.initial?f.streak+1:0
    f.initial=z;f.win=0;f.bites=0
    if(f.streak===3){
     f.stage='J';r.mark(f,'independent_at');r.stats[f.s].independent++
     if(f.lineage==='F2')r.stats[f.s].qualified++
     r.swim(f,r.pref(f.s,f.l[0]),'independent_layer')
    }
   }
  }
  const q=fish[f.s]
  if(f.stage==='J'&&f.age>=.5*q.T*24&&length(f)>=.6*q.L)f.stage='S'
  if(f.stage==='S'&&f.age>=q.T*24&&length(f)>=q.L){
   f.stage='A';if(f.lineage==='F1')r.stats[f.s].f1Adult++
  }
  if(f.stage==='Y'&&!f.holder&&!guarded(r,f))f.attached=false
  r.life[f.id].stage=f.stage;r.life[f.id].holder=f.holder
  recordNursery(r,f)
 }
 releaseNests(r)
}
const meetsMaturity=(f,q)=>f.stage==='A'&&f.age>=24*q.T&&length(f)>=q.L
function lineage(a,b){
 if(!/^F\d+$/.test(a.lineage)||!/^F\d+$/.test(b.lineage))return 'discontinuous'
 return a.lineage===b.lineage?'F'+(+a.lineage.slice(1)+1):'mixed'
}
export function breed(r){
 if(r.t%8760===0)for(const f of r.f.values())f.annual=0
 if(r.hr!==6)return
 const used=new Set(),counted=new Set(),all=sorted(r)
 for(const mom of all){
  const q=fish[mom.s],c=mom.l[0],limit=q.limit
  if(!limit||r.day<q.start||r.day>=q.end||mom.sex!=='F'||!meetsMaturity(mom,q))continue
  const eligible=f=>meetsMaturity(f,q)&&f.S>=.1*f.B&&!f.mouth&&!isNest(r,f)&&r.t>=f.breed_ready_at&&f.annual<limit&&r.do(f.l)>=3
  if(!eligible(mom))continue
  const dad=all.find(f=>f.sex==='M'&&f.s===mom.s&&f.l[0]===c&&!used.has(f.id)&&eligible(f))
  if(!dad)continue
  if(!counted.has(mom.s)){counted.add(mom.s);r.stats[mom.s].mateDays++}
  const s=mom.s,nestSpecies=['AO','MF','HM'].includes(s)
  if(s==='CH'&&(!['A','C'].includes(c)||!anchored(r,c))||s==='OB'&&!['B','P'].includes(c)||['MF','HM'].includes(s)&&!['A','C'].includes(c)||s==='AO'&&!['A','B'].includes(c)){
   r.stats[s].nestBlocked++;continue
  }
  const slot=Array.from({length:slots(r,s,c)},(_,i)=>i+1).find(x=>!Object.values(r.nests).some(n=>n.s===s&&n.c===c&&n.slot===x))
  if(nestSpecies&&!slot){r.stats[s].nestBlocked++;continue}
  const n=min(q.eggs,floor(mom.G/(.8*q.e)),floor(dad.G/(.2*q.e)))
  if(!n)continue
  mom.G-=n*.8*q.e;dad.G-=n*.2*q.e
  mom.annual++;dad.annual++;mom.breed_ready_at=dad.breed_ready_at=r.t+45*24
  used.add(dad.id);used.add(mom.id)
  const batch='local:'+r.t+':'+mom.id,origin=lineage(mom,dad)
  const guards=nestSpecies?(s==='HM'?[dad.id]:[mom.id,dad.id]):[]
  if(nestSpecies){r.nests[batch]={c,slot,s,guards,young:[]};for(const id of guards)r.f.get(id).nest=batch}
  if(s==='OB')dad.mouth=true
  r.batch(batch,n);r.stats[s].eggs+=n
  if(origin==='F2')r.stats[s].f2+=n
  for(let i=1;i<=n;i++){
   const id=batch+':'+i,f=r.newFish(id,s,'E',dad.l,i%2?'F':'M',origin)
   f.entered=r.t;f.batch=batch;f.eggId=id;f.dam=mom.id;f.sire=dad.id
   if(s==='OB')f.holder=dad.id
   else f.attached=true
   if(nestSpecies){f.eggNest=batch;r.nests[batch].young.push(id)}
   r.register(f);r.mark(f,'fertilized_at')
   r.event('fertilization',{cell:c,species:s,visit_id:id,batch_id:batch,slice:[i,i],count:1,dam:mom.id,sire:dad.id,amount:bio('fish',q.e)})
  }
  r.leg(mom.l,'@'+mom.id,dad.l,'@'+batch,bio('fish',n*.8*q.e),'fertilization')
 }
}
