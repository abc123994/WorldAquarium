import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {releaseNests,moveFish,upkeepFish,commitFishUpkeep,recordNursery,wholeFish,fishOrders,starvation,fishStages,breed} from './fauna.mjs'
import {wetCapacity,imports,exchangeAir,upkeepPools,chargePools,subPatchRelease,feedingSnapshot,feedLevel,poolOrders,produceAndDecay,poolStages} from './pools.mjs'
const planBytes=readFileSync(new URL('../ecology-plan-v3/ECOLOGY-PLAN-v3.2-r2.md',import.meta.url))
const plan=planBytes.toString('utf8')
export const spec='62c9a6473d039e39fd4f8a724295080ce1cef82b811c7cdc570b9da99d98a275'
if(createHash('sha256').update(planBytes).digest('hex')!==spec)throw Error('spec changed')
const {min,max,floor,ceil,abs}=Math,sum=(a,f=x=>x)=>a.reduce((s,x)=>s+f(x),0),cmp=(a,b)=>a<b?-1:a>b?1:0
const cells=['A','B','C','P'],adj={A:['B'],B:['A','C','P'],C:['B','P'],P:['B','C']},forest=['CM','TA','SF','RM','MA','OB']
export const source='外部自然進入',fish={}
for(const line of plan.split('\n').filter(x=>/^\|[A-Z]{2}\|\d+\//.test(x))){
 const [,s,g,b,d,w]=line.split('|'),[T,L,k]=g.split('/').map(Number)
 const [,start,end,site,limit,eggs,e]=b.match(/(\d+)–(\d+) ([A-Z/]+)；(?:—|(\d+)×(\d+))；([.\d]+)/)
 const [,h,y,mouth,first,fast]=d.match(/([.\d]+)\+([.\d]+)；.*?\/([.\d]+)\/(.+)；(\d+)/)
 const [gate,j,a]=w.replaceAll('AQ小','AQj').replace('魚','fish').split('；'),[days,len]=gate.split('/').map(Number)
 fish[s]={g:({CH:'ROOT',MF:'ROOT',TA:'OPEN',PN:'BED',RM:'BED',CM:'PLANT',SF:'PLANT',MA:'PLANT'})[s]||'HUNT',T,L,k,start:+start,end:+end,site,limit:+limit||0,eggs:+eggs||0,e:+e,H:h*24,Y:y*24,mouth:+mouth,first,fast:+fast,days,len,j:j.split('、'),a:a.split('、'),baby:s==='MA'?['CN']:s==='OB'?['AQj','IM','IN']:['RTj','CN']}
}
if(Object.keys(fish).length!==11)throw Error('fish table')
for(const spec of Object.values(fish)){for(const v of Object.values(spec))if(Array.isArray(v))Object.freeze(v);Object.freeze(spec)}
Object.freeze(fish)
const founders={A:{CH:[12,4,8],MF:[2,2,4],AO:[0,0,1]},B:{TA:[5,2,2],RM:[1,0,2],OB:[0,0,1]},P:{PN:[2,0,2],CM:[0,1,1],SF:[1,0,2],MA:[1,0,2],HM:[0,0,2]}}
export function level(t){
 const d=(t%8760)/24,D=[0,35,120,215,275,340,365],h=[0,.2,.52,1,.84,.13,0],i=D.findIndex(x=>x>d)
 return h[i-1]+(d-D[i-1])/(D[i]-D[i-1])*(h[i]-h[i-1])
}
const depth=(c,h)=>({A:.35+h,B:.70+h,C:max(0,h-.2),P:1.1+h})[c]
export const vec=(C=0,N=0,P=0,O=0,V=0)=>[C,N,P,O,V]
const plus=(a,b,f=1)=>{for(let i=0;i<5;i++)a[i]+=b[i]*f;return a}
const mul=(a,f)=>[a[0]*f,a[1]*f,a[2]*f,a[3]*f,a[4]*f]
const idx={NH4:1,NO2:1,NO3:1,PO4:2,ads:2,lockP:2,DO:3,W:4}
const ion=(k,x)=>{let v=vec();v[idx[k]??0]=x;return v}
const ratio=k=>/^(PH|PA)/.test(k)?[.12,.018]:/^(GR|FL|SE|FR|leaf)/.test(k)?[.04,.005]:/^(MB|NT|DN)/.test(k)?[.18,.028]:/^(WD|FP|DOC|dry)/.test(k)?[.06,.009]:[.16,.025]
export const bio=(k,x)=>{const [n,p]=ratio(k);return vec(x,x*n,x*p)}
const oxy=8/3,organ=f=>f.B+f.S+f.G+f.Y+f.egg,adult=s=>['J','S','A'].includes(s)
const length=f=>Math.cbrt(1000*f.B),needDepth=f=>.02*fish[f.s].k*length(f),guild=f=>adult(f.stage)?fish[f.s].g:'NURS'
const base=k=>k.split(':')[0],zero=vec()
const waterborne=k=>!k.endsWith('rest')&&/^(W$|DO$|DIC$|NH4$|NO2$|NO3$|PO4$|DOC$|PH$|M0$|RT[jea]|CL[jea]|CN|CP|MBs$|FP$|.*~|FL$|IN$|FR$|SE$)/.test(k)
const surface=k=>['FL','IN','FR','SE'].includes(k)
export const swimChance=(p,DO)=>p*(.5+.5*min(1,DO/2))
export function makeFish(id,s,stage,l,sex='F',lineage='external'){
 const r=fish[s],i='JSA'.indexOf(stage),B=i<0?(stage==='F'?.70*r.e:0):.001*([.35,.75,1.05][i]*r.L)**3
 return {id,s,stage,l,sex,lineage,B,Bmax:B,S:i<0?0:B*.20,G:i===2?.04*B:0,Y:0,egg:stage==='E'?r.e:0,
 age:i<0?(stage==='F'?r.Y:0):[.25,.7,1.2][i]*24*r.T,paid:0,extra:0,yh:stage==='F'?r.Y:0,
 debt:0,fast:0,feed_ready_at:0,breed_ready_at:0,annual:0,entered:-24,streak:0,bites:0,win:0,initial:B,meal:0,gain:0,moved:-1}
}
const lotRates={PH:.02,RTj:.001,CLj:.0003,CN:.0005,'GR~':.001,FL:.001,'PA~':.0005,MBs:.0005,'NT1~':.00005,'NT2~':.00005,'DN~':.00005}
function group(k){
 if(k.includes('rest')||k.startsWith('dry'))return null
 if(/^(RT|CL)/.test(k))return k.slice(0,2)
 if(/^(CN|CP)/.test(k))return 'CN+CP'
 if(/^(AQ|IM)/.test(k))return 'AQ+IM'
 if(k.startsWith('MB'))return 'MB'
 return k.split('~')[0]
}
export class River{
 constructor(seed=42,mode='SC-O',sink=null,{oxygenHypothesis=true}={}){
  if(!['SC-O','SC-R','SC-L0'].includes(mode))throw Error('mode')
  this.seed=seed;this.mode=mode;this.oxygenHypothesis=oxygenHypothesis;this.sink=sink;this.t=0;this.h=0;this.seq=0;this.phase='opening'
  this.p={};this.f=new Map;this.fed={};this.life={};this.batches={};this.tags=new Map;this.seen=new Set;this.nests={};this.patch={A:0,C:0}
  this.metrics={};this.draws=new Map;this.stats={};this.hatchedEggs=new Set;this.maxErr={};this.last={};this.night={};this.Q=2
  for(const s of Object.keys(fish))this.stats[s]={in:0,out:0,dead:0,mateDays:0,eggs:0,f1Adult:0,f2:0,qualified:0,opened:0,success:0,den:0,censored:0,importEgg:0,hatched:0,independent:0,arrived:0,nestBlocked:0}
  for(const c of cells)for(const l of [c,c+'2'])this.p[l]={}
  for(const [c,arr] of Object.entries({A:[5,8,.06,.01,.18,.020,3,6,2],B:[6,8,.04,.01,.23,.024,2,0,1],P:[5.4,8,.05,.01,.19,.021,2.5,2,1]})){
   const add=(l,k,v)=>this.p[l][k]=v,bt=c==='P'?'P2':c
   add(c,'FL',bio('FL',72*arr[8]));add(bt,'GR',bio('GR',72*arr[7]))
   for(const l of c==='P'?['P','P2']:[c]){
    const V=72*depth(c,0)*(c==='P'?(l===c?.6:.4):1)
    add(l,'W',ion('W',V))
    ;['DO','DIC','NH4','NO2','NO3','PO4','DOC'].forEach((k,i)=>add(l,k,k==='DOC'?bio(k,arr[i]*V):ion(k,arr[i]*V)))
    for(const [k,x] of Object.entries({PH:.25,M0:.005,'RTj:0':.0048,RTa:.0072,'CLj:0':.0048,CLa:.0072,'CN:0':.006,CP:.010}))
     add(l,k,bio(k,x*V*(c==='A'&&!['PH','M0'].includes(k)?1.5:1)-(c==='A'&&k==='M0'?.05:0)))
    for(const [k,x] of Object.entries({MBs:5.04,FP:144}))add(l,k,bio(k,x*V/(72*depth(c,0))))
   }
   for(const [k,x] of Object.entries({PA:1.5*this.area(c),MBa:20.16,NT1:1.08,NT2:1.08,DN:1.44,WD:288}))add(bt,k,bio(k,x))
   add(bt,'ads',ion('ads',7.2))
   if(c==='A'){add(c,'patch',bio('M0',.05));add(c,'AQj:0',bio('AQ',.015*this.root('A')))}
   for(const [s,counts] of Object.entries(founders[c]))counts.forEach((n,i)=>{
    for(let j=1;j<=n;j++){const st='JSA'[i];this.register(makeFish([c,s,st,j].join('-'),s,st,this.pref(s,c),j%2?'F':'M','F0'))}
   })
  }
  this.p.C.dry=bio('dry',288);this.p.C.dryGR=bio('GR',72);this.p.C.patch=vec()
 }
 get day(){return floor(this.t/24)%365}
 get hr(){return this.t%24}
 get rising(){return level(this.t+1)>level(this.t)}
 get falling(){return level(this.t+1)<level(this.t)}
 get layers(){return Object.keys(this.p).filter(l=>this.v(l)>0)}
 v(l){return this.p[l]?.W?.[4]||0}
 bt(c){return this.v(c+'2')>0?c+'2':c}
 pref(s,c){return ['PN','HM','RM'].includes(s)?this.bt(c):c}
 x(l,k){return this.p[l]?.[k]?.[idx[k]??0]||0}
 do(l){return this.v(l)?this.x(l,'DO')/this.v(l):0}
 root(c){return this.v(c)?min(.85*72,(this.x(c,'FL')+this.x(this.bt(c),'GR'))/20):0}
 area(c){return this.v(c)?this.root(c)+({A:18,B:18,C:0,P:12})[c]:0}
 u(id,purpose){
  const key=[this.seed,this.t,this.phase,id,purpose].join('|')
  if(this.draws.has(key))return this.draws.get(key)
  let h=2166136261
  for(let i=0;i<key.length;i++)h=Math.imul(h^key.charCodeAt(i),16777619)
  h=Math.imul(h^(h>>>16),0x7feb352d);h=Math.imul(h^(h>>>15),0x846ca68b)
  const u=((h^(h>>>16))>>>0)/4294967296;this.draws.set(key,u);return u
 }
 event(kind,data){
  const event_id=this.t+':'+this.seq++
  this.metrics[kind]=(this.metrics[kind]||0)+1
  if(this.sink){
   const v=data?.amount,fields=Array.isArray(v)?{C:v[0],N:v[1],P:v[2],O2:v[3],water:v[4]}:{}
   this.sink(structuredClone({...fields,...data,event_id,time:this.t,phase:this.phase,kind}))
  }
  return event_id
 }
 register(f){
  if(this.life[f.id])throw Error('duplicate visit '+f.id)
  this.f.set(f.id,f);this.life[f.id]={visit_id:f.id,species:f.s,tag:f.tag,stage:f.stage,lineage:f.lineage,dam:f.dam,sire:f.sire,local_egg_id:f.eggId,holder:f.holder}
  if(f.stage==='F'){f.opened_at=this.t;f.initial=f.B+f.S+f.G;this.mark(f,'opened_at');this.stats[f.s].opened++}
  recordNursery(this,f)
 }
 mark(f,k){this.life[f.id][k]={time:this.t,place:f.l[0]==='P'?'P':'W',event:this.event(k,{visit_id:f.id,species:f.s,cell:f.l})}}
 totals(){
  const a={L:vec()}
  for(const l in this.p){let v=a[l]=vec();for(const k in this.p[l])plus(v,this.p[l][k])}
  for(const f of this.f.values())plus(a[f.l],bio('fish',organ(f)))
  for(const l in this.p)plus(a.L,a[l])
  return a
 }
 begin(){
  this.pre=this.totals();this.net={};this.vol={};this.oxygen={};this.legs={}
  for(const l in this.pre){this.net[l]=vec();this.vol[l]=vec();this.legs[l]={in:vec(),out:vec(),reactionIn:vec(),reactionOut:vec()}}
 }
 flux(a,b,v,why,reaction=false){
  if(a===b||!this.net)return
  const add=(l,d)=>{plus(this.net[l],v,d);plus(this.vol[l],v)}
  if(a)add(a,-1);if(b)add(b,1)
  if(!a||!b)add('L',a?-1:1)
  if(a)plus(this.legs[a][reaction?'reactionOut':'out'],v)
  if(b)plus(this.legs[b][reaction?'reactionIn':'in'],v)
  if(!a||!b)plus(this.legs.L[reaction?(a?'reactionOut':'reactionIn'):(a?'out':'in')],v)
  if(v[3])for(const l of [a,b])if(l){let row=this.oxygen[l]??={};row[why]=(row[why]||0)+(l===a?-v[3]:v[3])}
 }
 check(){
  const end=this.totals()
  for(const l in end){
   const row=this.maxErr[l]??=vec()
   for(let i=0;i<5;i++){
    let err=abs(end[l][i]-this.pre[l][i]-this.net[l][i])/max(1,this.vol[l][i])
    if(!(err<1e-6))throw Error(JSON.stringify({t:this.t,l,i,err,start:this.pre[l],end:end[l],net:this.net[l]}))
    row[i]=max(row[i],err)
   }
   if(l!=='L')for(let k in this.p[l])for(let n of this.p[l][k])if(!(n>=0&&Number.isFinite(n)))throw Error([l,k,n])
  }
  const unhatched={}
  for(const f of this.f.values()){
   if(![f.B,f.S,f.G,f.Y,f.egg].every(x=>Number.isFinite(x)&&x>=0)||!this.life[f.id]||this.life[f.id].exit_or_death)throw Error('fish balance '+f.id)
   if(f.stage==='E'&&f.batch)unhatched[f.batch]=(unhatched[f.batch]||0)+1
  }
  for(const [id,b] of Object.entries(this.batches))
   if((unhatched[id]||0)+b.dead+b.out+b.hatched!==b.total)throw Error('egg batch imbalance '+id)
  if(this.hr<5||this.hr>=19)for(let l in this.oxygen)for(let k in this.oxygen[l]){
   const a=this.night[l]??={};a[k]=(a[k]||0)+this.oxygen[l][k]
  }
  this.last={time:this.t,initial:this.pre,totals:end,net:this.net,legs:this.legs,oxygen:this.oxygen}
  this.event('budget',this.last)
  this.net=null
 }
 // A null endpoint is a boundary, '@id' denotes fish or a reaction.
 leg(a,k,b,j,v,why,req,limiter){
  const poolA=a&&k[0]!=='@',poolB=b&&j[0]!=='@'
  // Hold same-phase outputs outside spendable pools until simultaneous commit.
  if(this.deferred&&poolB){
   if(poolA){
    const escrow='@deferred:'+j
    this.leg(a,k,a,escrow,v,why,req,limiter)
    this.deferred.push([a,escrow,b,j,v,why,req,limiter])
   }else this.deferred.push([a,k,b,j,v,why,req,limiter])
   return
  }
  const A=poolA?this.p[a][k]||zero:zero,B=poolB?this.p[b][j]||zero:zero
  const pre=this.sink?[[...A],[...B]]:null
  if(poolA)for(let i=0;i<5;i++){
   if(v[i]<0||v[i]>A[i]+1e-10)throw Error([this.t,why,a,k,A[i],v[i]])
   if(A[i])A[i]=max(0,A[i]-v[i])
  }
  if(poolB)plus(this.p[b][j]??=vec(),v)
  this.flux(a,b,v,why,k==='reaction'||j==='reaction')
  this.event('mass',this.sink?{step:this.t,cell:(b||a)?.[0],layer:b||a,process:why,source:[a,k],target:[b,j],requested:req??v,granted:v,C:v[0],N:v[1],P:v[2],O2:v[3],water:v[4],pre,post:[[...A],[...(this.p[b]?.[j]||zero)]],limiter:limiter??null}:undefined)
 }
 move(a,k,b,j,q,why,req){
  if(!(q>0))return
  const x=this.x(a,k)
  if(q>x+1e-10)throw Error([this.t,why,a,k,x,q])
  if(!x)return
  this.leg(a,k,b,j,mul(this.p[a][k],min(1,q/x)),why,req)
 }
 inc(l,k,v,why){this.leg(l,'@'+why,l,k,v,why)}
 dec(l,k,x,why){this.move(l,k,l,'@'+why,x,why)}
 oxygenLeg(l,x,why){if(!x)return;if(x>0)this.leg(null,'reaction',l,'DO',ion('DO',x),why);else this.move(l,'DO',null,'reaction',-x,why)}
 ox(l,v,why){
  this.oxygenLeg(l,-oxy*v[0],why);this.inc(l,'DIC',vec(v[0]),why)
  this.inc(l,'NH4',vec(0,v[1]),why);this.inc(l,'PO4',vec(0,0,v[2]),why)
 }
 family(f){return f.mouth?[...this.f.values()].filter(x=>x.holder===f.id):[]}
 swim(f,l,why){
  if(f.l===l)return
  for(const a of [f,...this.family(f)]){
   if(a.l[0]!==l[0])a.moved=this.t
   this.leg(a.l,'@'+a.id,l,'@'+a.id,bio('fish',organ(a)),why)
   this.event('move',{visit_id:a.id,from_cell:a.l,to_cell:l,reason:why});a.l=l;recordNursery(this,a)
  }
 }
 close(f,why,gate=null,target=null){
  if(!this.f.has(f.id))throw Error('double close '+f.id)
  const family=this.family(f); if(gate&&f.tag)f.exitChildren=family.map(x=>x.tag)
  for(const x of family)this.close(x,gate?why:'host_death',gate,target||'CA')
  const v=bio('fish',organ(f)),l=f.l,st=this.stats[f.s]
  if((f.stage==='F'||f.opened_at!=null)&&!f.sampled){if(gate)st.censored++;else st.den++}
  if(f.stage==='E'&&this.batches[f.batch])this.batches[f.batch][gate?'out':'dead']++
  this.f.delete(f.id)
  if(gate){st.out++;this.leg(l,'@'+f.id,null,gate,v,why)}
  else {st.dead++;if(why!=='caught')this.leg(l,'@'+f.id,l,target||('EYF'.includes(f.stage)?'FP':'CA'),v,why)}
  const event=this.event(gate?'leave_terminal':'death',{visit_id:f.id,gate,from_cell:l,species:f.s,reason:why,stage:f.stage,amount:v,tag:f.tag,batch_id:f.batch,count:1,C:v[0],N:v[1],P:v[2],O2:v[3],water:v[4]})
  this.life[f.id].exit_or_death=Object.freeze({time:this.t,event,gate,why,l})
  Object.freeze(this.life[f.id])
  if(f.tag)this.tags.set(f.tag,{s:f.s,event,eggId:f.eggId,open:!!gate,holder:this.f.get(f.holder)?.tag,children:f.exitChildren||[]})
  releaseNests(this)
 }
 // Snapshot all source loads before simultaneous edges; arbitrary lot keys keep developmental clocks.
 flow(edges,phase,vertical=false,empty=false){
  const out={},legs=[],waterSteps=[], spend={}
  for(const [a,,q] of edges)if(q>0)spend[a]=(spend[a]||0)+q
  for(const [a,q] of Object.entries(spend))if(q>this.v(a)+1e-10)throw Error('invalid simultaneous flow '+a)
  for(const [a,b,q] of edges){
   if(!(q>0))continue
   const V=this.v(a),frac=q/V
   if(q>V+1e-10||!V)throw Error('invalid flow '+a)
   ;(out[a]??=[]).push([b,frac])
   const id=a+'>'+(b||'G-D')
   const load=vec();waterSteps.push({edge:id,water_phase:phase,V_before:V,q,src_layer:a,dst_layer:b,load_vector:load,wet_before:!!V})
   for(const k in this.p[a])if(waterborne(k)&&!(vertical&&surface(k))){
    const v=this.p[a][k];if(v[idx[k]??0]>0){const amount=mul(v,frac);legs.push([a,k,b,amount]);plus(load,amount)}
   }
  }
  for(const [a,k,b,v] of legs)this.leg(a,k,b,k,v,'water')
  for(const row of waterSteps)this.event('WaterStep',this.sink?{...row,V_after:this.v(row.src_layer),wet_after:!!this.v(row.src_layer)}:undefined)
  for(const f of this.f.values()){
   const paths=out[f.l]
   if(!paths||adult(f.stage)||f.holder||f.attached||f.entered===this.t)continue
   let u=this.u(f.id,phase),factor=empty||vertical?1:({E:1,Y:.8,F:.35})[f.stage]
   for(const [b,frac] of paths.sort((a,b)=>cmp(a[0]||'G-D',b[0]||'G-D'))){
    u-=frac*factor
    if(u<0){if(b)this.swim(f,b,phase);else this.close(f,'drift','G-D');break}
   }
  }
 }
 river(q){
  if(!q)return
  const V_before=this.v('P'),load_vector=vec()
  for(const [k,z] of Object.entries({W:1,DO:6,DIC:8,NH4:.04,NO2:.01,NO3:.20,PO4:.02})){const v=ion(k,z*q);this.leg(null,'G-R','P',k,v,'water');plus(load_vector,v)}
  this.event('WaterStep',{edge:'G-R>P',q,src_layer:null,dst_layer:'P',load_vector,V_before,V_after:this.v('P'),wet_before:!!V_before,wet_after:true})
 }
 dry(){
  for(const f of this.f.values())if(f.l==='C'&&adult(f.stage)){const dest=['P','B'].find(c=>min(depth('C',this.h),depth(c,this.h))>=needDepth(f));if(dest)this.swim(f,this.pref(f.s,dest),'evacuate')}
  this.flow([['C','P',this.v('C')]],'last_drain',false,true)
  for(const f of this.f.values())if(f.l==='C')this.close(f,'dry',null,'dry')
  for(const k of Object.keys(this.p.C)){
   if(['dry','drySed','dryGR','lock','ads','lockP'].includes(k)||k.includes('rest'))continue
   if(k==='GR')this.move('C',k,'C','dryGR',this.x('C',k)*.25,'dry')
   if(k.startsWith('IMair'))this.move('C',k,null,'G-U',this.x('C',k),'leave_terminal')
   else this.move('C',k,'C',k==='sed'?'drySed':'dry',this.x('C',k),'dry')
  }
 }
 water(){
  this.phase='water'
  const h=level(this.t+1),delta={},wet=this.v('C')>0
  for(const c of cells){
   if(abs(this.v(c)+this.v(c+'2')-72*depth(c,this.h))>1e-8)throw Error('invalid prior water balance '+c)
   for(const l of [c,c+'2'])for(const v of Object.values(this.p[l]))
    if(v.some(x=>!Number.isFinite(x)||x<0))throw Error('invalid prior water load '+l)
   delta[c]=72*depth(c,h)-this.v(c)-this.v(c+'2')
  }
  const total=sum(cells,c=>delta[c]);this.Q=2+max(0,total)
  if(total>0){
   this.river(total)
   this.flow([['P','B',delta.A+delta.B],['P','C',delta.C]],'riseP')
   this.flow([['B','A',delta.A]],'riseB')
   if(!wet&&this.v('C'))for(const [k,j] of [['dry','WD'],['drySed','sed'],['dryGR','GR']])this.move('C',k,'C',j,this.x('C',k),'rewet')
  }else{
   if(wet&&!depth('C',h))this.dry()
   this.flow([['A','B',-delta.A],['C','P',this.v('C')?-delta.C:0]],'fallA')
   this.flow([['B','P',-delta.B-delta.A]],'fallB')
   this.flow([['P',null,-total]],'fallP')
  }
  this.h=h
  for(const c of ['B','P']){
   const b=c+'2',old=this.bt(c),q=depth(c,h)>=1?.4*72*depth(c,h):0,z=q-this.v(b)
   this.flow(z>0?[[c,b,z]]:[[b,c,-z]],'resize'+c,true)
   const now=this.bt(c)
   if(old!==now){
    for(const k of Object.keys(this.p[old]))if(!waterborne(k)&&!k.startsWith('IMair')&&k!=='IM')this.move(old,k,now,k,this.x(old,k),'bed')
    for(const f of this.f.values())if(f.l[0]===c&&!f.holder&&(adult(f.stage)||f.attached))this.swim(f,f.attached?now:this.pref(f.s,c),'strata')
   }
   if(q)this.flow([[b,c,q*.02],[c,b,q*.02]],'mix'+c,true)
  }
  const edges=[['P',null,2]]
  for(const [a,b] of [['A','B'],['B','P'],['C','P'],['C','B']]){
   if(a==='C'&&(!wet||!this.v(a)))continue
   const q=min(.2,.05*min(this.v(a),this.v(b)))
   edges.push([a,b,q],[b,a,q])
  }
  this.flow(edges,'base');this.river(2)
 }
 capacity(){
  const root=sum(cells,c=>this.root(c)),V=sum(this.layers,l=>this.v(l)),nWet=3+Number(depth('C',this.h)>=.1),bed=72*(3+Number(!!this.v('C')))
  const K={ROOT:floor(.85*root),OPEN:4*nWet,BED:3*nWet,PLANT:3*nWet,HUNT:floor(V/30),NURS:floor(4*root),
   PH:.4*V,RT:.02*V,CL:.018*V,'CN+CP':.02*V,GR:8*(bed-72),FL:3*bed,PA:1.5*sum(cells,c=>this.area(c)),MB:.35*bed,NT1:.015*bed,NT2:.015*bed,DN:.02*bed,'AQ+IM':.025*root}
  const N=Object.fromEntries(Object.keys(K).map(k=>[k,0]))
  for(const f of this.f.values())N[guild(f)]++
  for(const l of this.layers)for(const k in this.p[l]){let g=group(k);if(g in N)N[g]+=this.x(l,k)}
  return {K,N,root,V,nWet}
 }
 candidates(){
  const a=[],day=this.day,add=(gate,s,c,q,p,stage)=>a.push({id:[this.t,gate,s,c].join('/'),gate,s,c,q,p,stage})
  for(const [k,v] of Object.entries(lotRates))add('G-R',k,'P',v*this.Q,1)
  if(this.hr===6){
   for(const [s,r] of Object.entries(fish)){
    if(r.site==='R'&&day>=r.start&&day<r.end&&this.rising&&this.Q>0)add('G-R',s,'P',12,min(.5,.05*this.Q),null)
    if(day%7===0){
     add('G-D',s,'P',1,day>=35&&day<275?.2:.1,null)
     if(forest.includes(s))add('G-F',s,'C',1,day>=215?.30:.15,'S')
    }
   }
   for(const c of cells)if(this.root(c)>0)add('G-U','IMair',c,.01,.1)
  }
  return a
 }
 admit(candidates){
  candidates=candidates.map(a=>a.stage||!fish[a.s]?a:({...a,stage:a.gate==='G-R'?'E':'J',choose:true}))
  const {K,N}=this.capacity(),key=a=>[['G-R','G-D','G-F','G-U'].indexOf(a.gate),fish[a.s]?guild(a):group(a.s),a.s,a.c,a.id].join('|')
  const results=[],DO=Object.fromEntries(cells.map(c=>[c,this.do(c)]))
  for(const a of [...candidates].sort((a,b)=>cmp(key(a),key(b)))){
   const {id,gate,s,c,q,tag}=a
   let {stage}=a
   if(this.seen.has(id)){results.push(0);continue}
   this.seen.add(id)
   const r=fish[s],g=r?guild(a):group(s),before=N[g],gap=max(0,K[g]-before),back=tag&&this.tags.get(tag)
   let ok=this.v(c)>0&&q>0&&gap>0&&((gate==='G-R'&&c==='P'&&this.Q>0&&(r?this.hr===6&&r.site==='R'&&'EF'.includes(stage)&&this.rising&&this.day>=r.start&&this.day<r.end:s in lotRates))||
    (gate==='G-D'&&c==='P'&&r&&this.hr===6&&this.day%7===0&&adult(stage))||(gate==='G-F'&&c==='C'&&this.hr===6&&this.day%7===0&&this.h>.52&&forest.includes(s)&&(tag?adult(stage):stage==='S'))||
    (gate==='G-U'&&s==='IMair'&&this.hr===6&&this.root(c)>0))
   if(r){
    if(this.mode==='SC-L0'||(!tag&&this.mode==='SC-R')||(tag!==undefined&&(!back?.open||back.s!==s||q!==1||!a.state||a.state.stage!==stage||!Number.isFinite(a.state.B)||a.state.B<0||Object.entries(a.state).some(([k,v])=>['S','G','Y','egg','age','paid','extra','yh','debt','Bmax'].includes(k)&&(!Number.isFinite(v)||v<0)))))ok=false
    if(adult(stage)){
     const d=needDepth(a.state?{...a.state,s}:makeFish('',s,stage,c))
     if(!a.choose&&min(depth(c,this.h),gate==='G-D'?.55+this.h:this.h-.52)<d)ok=false
    }
   }
   if(tag&&back?.children?.length&&(!a.children||a.children.length!==back.children.length||back.children.some(x=>!a.children.some(y=>x===y.tag))))ok=false
   if(a.children&&(!tag||s!=='OB'||a.children.length>K.NURS-N.NURS||a.children.some(x=>!this.tags.get(x.tag)?.open||x.s!=='OB'||adult(x.stage)||this.tags.get(x.tag)?.holder!==tag)||new Set([tag,...a.children.map(x=>x.tag)]).size!==a.children.length+1))ok=false
   const p_eff=this.oxygenHypothesis&&r&&adult(stage)&&(gate==='G-D'||gate==='G-F')?swimChance(a.p,DO[c]):a.p
   const u=ok?this.u(id,'entry'):null
   if(a.choose&&ok&&u<p_eff){
    if(gate==='G-R')stage=this.u(id,'entry_stage')<.5?'E':'F'
    else {const x=this.u(id,'arrival_stage');stage=x<.6?'J':x<.85?'S':'A'
     if(min(depth(c,this.h),.55+this.h)<needDepth(makeFish('',s,stage,c)))ok=false}
   }
   const n=ok&&u<p_eff?(r?floor(min(q,gap)):min(q,gap)):0
   const info={opportunity:id,gate,species:s,stage,to_cell:c,guild:g,K:K[g],N_before:before,requested:q,accepted:n,u,p:a.p,p_eff,DO:DO[c]}
   results.push(n);this.event('candidate',info)
   if(!n)continue
   N[g]+=n
   if(N[g]>K[g]+1e-10)throw Error('overfill')
   if(!r){
    let k=s==='IMair'?'IMair:0:1:'+id:(s.includes('~')||['RTj','CLj','CN'].includes(s)?s+':0':s)
    this.leg(null,source,c,k,bio(k,n),'plankton_entry',q,n<q?'gap':null)
    this.event('lot_transfer',{...info,source,action:gate==='G-U'?'natural_arrival':'plankton_entry',amount:bio(k,n)})
    continue
   }
   if(stage==='E'&&!tag)this.batch(id,n)
   const enter=(i,state,holder)=>{
    const visit=id+':'+i,tg=state?.tag??(holder?undefined:tag),prior=tg&&this.tags.get(tg)
    const st=state?.stage||stage,f=makeFish(visit,s,st,c,adult(st)?(this.u(id,'sex')<.5?'F':'M'):(i%2?'F':'M'))
    if(state)for(const k of ['B','S','G','Y','egg','Bmax','paid','extra','yh','debt','age','sex'])if(state[k]!=null)f[k]=state[k]
    f.tag=tg;f.entered=this.t;f.holder=holder;f.eggId=prior?.eggId;f.lineage=tg?'discontinuous':'external'
    if(prior){prior.open=false;f.Bmax=state.Bmax??f.B}
    if(st==='E'&&!tg){f.batch=id;f.eggId=visit;this.stats[s].importEgg++}
    this.register(f);this.stats[s].in++
    const v=bio(s,organ(f));this.leg(null,source,c,'@'+visit,v,'entry')
    this.event(tg?'return':adult(st)?'immigration':'offspring_import',{...info,source,action:adult(st)?'natural_arrival':st==='E'?'egg_entry':'larvae_entry',visit_id:visit,stage:st,tag:tg,previous:prior?.event,amount:v,C:v[0],N:v[1],P:v[2],O2:v[3],water:v[4],slice:[i,i],count:1,batch_id:id,...(holder?{guild:'NURS',K:K.NURS,N_before:N.NURS++,accepted:1}:{})})
    return f
   }
   for(let i=1;i<=n;i++){const f=enter(i,a.state);if(a.children?.length){f.mouth=true;a.children.forEach((x,j)=>enter(j+2,x,f.id))}}
  }
  return results
 }
 batch(id,n){this.batches[id]={total:n,hatched:0,dead:0,out:0}}
 newFish(...args){return makeFish(...args)}
 run(hours){
  if(!Number.isSafeInteger(hours)||hours<0)throw Error('invalid hours')
  for(let i=0;i<hours;i++)this.step()
  return this
 }
 step(extra=[]){
  if(!Array.isArray(extra))throw Error('invalid candidate list')
  this.seq=0;this.draws.clear();this.killLock=new Set;this.fed={};this.begin()
  if(this.hr===0)this.patch={A:0,C:0}
  this.phase='inputs'
  if(extra.length)this.event('injected_opportunities',{opportunities:extra})
  this.water()
  this.phase='admission';this.admit([...this.candidates(),...extra]);imports(this)
  this.phase='movement';moveFish(this)
  this.phase='air';exchangeAir(this)
  this.phase='maintenance';wetCapacity(this)
  const animal=upkeepFish(this),pool=upkeepPools(this,animal)
  commitFishUpkeep(this,animal,animal.demand);chargePools(this,pool,animal)
  this.phase='predation';wholeFish(this)
  this.phase='particle_feeding';wetCapacity(this);subPatchRelease(this)
  const avail=feedingSnapshot(this)
  for(const tier of [['M0','patch'],['RTa','RTj','CLa','CLj','CN'],['CP'],['AQj','AQa']]){
   wetCapacity(this);feedLevel(this,poolOrders(this,tier,avail),avail)
  }
  feedLevel(this,fishOrders(this),avail)
  this.phase='starvation';starvation(this)
  this.phase='reactions';produceAndDecay(this)
  this.phase='stages';poolStages(this);fishStages(this);breed(this)
  for(const pools of Object.values(this.p))for(const [k,v] of Object.entries(pools))if(k!=='patch'&&v.every(n=>n===0))delete pools[k]
  this.phase='audit';this.check()
  this.t++
  return this.last
 }

}
