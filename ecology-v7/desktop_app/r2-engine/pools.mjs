import {bio,vec} from './model.mjs'
import {cells,ingested} from './fauna.mjs'
const {min,max,exp}=Math
const cmp=(a,b)=>a<b?-1:a>b?1:0
const grp=k=>k.split(':')[0]
const rates={
 M0:[1,.08,.04,.35],patch:[1,.08,.04,.35],RTj:[1.2,.12,.06,.38],RTa:[1.2,.12,.06,.38],CLj:[.7,.065,.03,.35],CLa:[.7,.065,.03,.35],
 CN:[.55,.04,.025,.34],CP:[.45,.035,.018,.33],AQj:[.35,.018,.012,.30],AQa:[.35,.018,.012,.30],
 RTe:[0,.005,.01],CLe:[0,.005,.01],CPe:[0,.005,.01],AQe:[0,.005,.01],AQp:[0,.005,.01],
 PH:[0,.035,.04],PA:[0,.018,.018],GR:[0,.009,.012],FL:[0,.012,.016],MBa:[0,.01,.02],MBs:[0,.01,.02],NT1:[0,.01,.02],NT2:[0,.01,.02],DN:[0,.01,.02]
}
const diet={M0:['PH','MBs'],patch:['PH','MBs'],RTj:['PH','M0','patch','MBs'],RTa:['PH','M0','patch','MBs'],CLj:['PH','M0','patch','MBs'],CLa:['PH','M0','patch','MBs'],CN:['PH','M0','patch'],CP:['PH','RTj','CLj'],AQj:['PA','MBa','FP'],AQa:['PA','MBa','FP']}
const visible={PA:.75,MBa:.3,GR:.5,FL:.8}
const sum=(a,b)=>a.map((x,i)=>x+b[i])
const times=(a,n)=>a.map(x=>x*n)
const ion=(i,n)=>{const v=vec();v[i]=n;return v}
const isAQ=k=>/^AQ[eajp]$/.test(grp(k))
const convertible=new Set(['RTj','CLj','CN','AQj','AQa','RTe','CLe','CPe','AQe','AQp'])
const produce={PH:[.55,1.5],PA:[.22,10],GR:[.065,80],FL:[.09,30]}

export function wetCapacity(r){
 for(const c of cells)if(r.v(c)){
  const l=r.bt(c)
  r.move(l,'PA',l,'FP',max(0,r.x(l,'PA')-10*r.area(c)),'PA_capacity')
  if(!r.root(c))for(const k of Object.keys(r.p[l]))if(isAQ(k))r.move(l,k,l,'FP',r.x(l,k),'AQ_root_loss')
 }
}
export function imports(r){
 const inwards=(l,key,x,source=key)=>r.leg(null,'G-U',l,key,bio(source,x),'shorefall')
 for(const c of cells)if(r.v(c)){
  inwards(r.bt(c),'WD',72*.08/24,'leaf')
  inwards(c,'IN',72*.002/24)
  if(c==='C'&&r.day>=92&&r.day<241)inwards(c,'SE',72*.025/24)
  if(c==='C'&&r.h>.52&&r.day>=120&&r.day<272)inwards(c,'FR',72*.12/24)
 }
}
export function exchangeAir(r){
 for(const l of cells)if(r.v(l)){
  const V=r.v(l),f=r.root(l)/72,xO=.45*(1-.8*f)*(7.6-r.do(l))*V/24,xC=.08*(8-r.x(l,'DIC')/V)*V/24
  for(const [key,x,i] of [['DO',xO,3],['DIC',xC,0]]){
   if(x>0)r.leg(null,'air',l,key,ion(i,x),'gas_exchange')
   else r.move(l,key,null,'air',min(-x,r.x(l,key)),'gas_exchange')
  }
 }
}
export function upkeepPools(r,upkeep){
 const a=[]
 for(const l of r.layers)for(const k of Object.keys(r.p[l])){
  const g=grp(k),x=r.x(l,k),rate=rates[g]?.[1]
  if(!x||!rate||g==='DN'&&r.do(l)<1)continue
  const need=x*rate/24
  upkeep.demand[l]=(upkeep.demand[l]||0)+need*8/3
  a.push([l,k,need])
 }
 return a
}
export function chargePools(r,list,upkeep){
 for(const [l,k,q] of list){
  const part=min(1,upkeep.oxy[l]/upkeep.demand[l]),v=times(r.p[l][k],q/r.x(l,k))
  r.dec(l,k,q,'maintenance');r.ox(l,times(v,part),'pool_respiration')
  if(part<1)r.inc(l,'FP',times(v,1-part),'unoxidized_maintenance')
 }
}
export function subPatchRelease(r){
 for(const l of ['A','C'])if(r.v(l))r.move(l,'patch',l,'M0',r.x(l,'patch')*.05,'patch_release')
}
function keyOf(l,k){return l+'/'+k}
export function feedingSnapshot(r){
 const a={}
 for(const l of r.layers)for(const [k,v] of Object.entries(r.p[l]))
  if(v[0]>0)a[keyOf(l,k)]=times(v,visible[grp(k)]??1)
 return a
}
export function feedLevel(r,orders,avail){
 const totals={},oxygen={}
 for(const o of orders){
  o.parts=o.items.filter(([l,k])=>avail[keyOf(l,k)]?.[0]>0).map(([l,k])=>({l,k,id:keyOf(l,k)}))
  for(const p of o.parts){
   p.q=o.cost/o.parts.length
   totals[p.id]=(totals[p.id]||0)+p.q
  }
 }
 for(const o of orders)for(const p of o.parts){
  p.provisional=p.q*min(1,min(avail[p.id][0],r.x(p.l,p.k))/totals[p.id])
  oxygen[o.l]=(oxygen[o.l]||0)+(.10*8/3)*p.provisional
 }
 const fractions=Object.fromEntries(Object.entries(oxygen).map(([l,q])=>[l,q?min(1,r.x(l,'DO')/q):1]))
 // Freeze grant vectors and debit the old lots before any new biomass or FP appears.
 const decisions=[]
 for(const o of orders){
  let v=vec()
  for(const p of o.parts){
   const grant=p.provisional*fractions[o.l],old=avail[p.id]
   if(!grant||!old[0])continue
   const part=times(old,min(1,grant/old[0]))
   r.leg(p.l,p.k,o.l,'@'+o.id,part,'feeding',p.q,grant<p.q?(fractions[o.l]<1?'oxygen_or_supply':'supply'):null)
   avail[p.id]=old.map((n,i)=>max(0,n-part[i]));v=sum(v,part)
  }
  if(v[0]>0)decisions.push([o,v])
 }
 for(const [o,v] of decisions){o.apply(v);r.event('bite',{layer:o.l,consumer:o.id,amount:v})}
}
export function poolOrders(r,guilds,avail){
 const orders=[]
 for(const l of r.layers)for(const k of Object.keys(r.p[l])){
  const g=grp(k),x=r.x(l,k)
  if(!guilds.includes(g)||!diet[g]||r.do(l)<1||(!x&&g!=='patch'))continue
  let cost=(g==='patch'?max(x,.01):x)*rates[g][0]/24
  if(g==='patch'){
   if(r.do(l)<2)continue
   cost=min(cost,max(0,.10-r.patch[l])/.35,max(0,.50-x)/.35)
  }
  if(!cost)continue
  const items=Object.keys(r.p[l]).filter(j=>diet[g].includes(grp(j))&&avail[keyOf(l,j)]?.[0]>0).map(j=>[l,j])
  if(!items.length)continue
  const id=keyOf(l,k)
  orders.push({l,id,cost,items,apply:v=>{
   const got=ingested(r,l,v,rates[g][3],.16,.025)
   r.inc(l,k,got,'assimilation')
   const before=r.fed[id]??={gain:0,was:x}
   before.gain+=got[0]
   if(g==='patch')r.patch[l]+=got[0]
  }})
 }
 return orders
}
function light(h){return h<5||h>=19?0:h<7?(h-5)/2:h<17?1:(19-h)/2}
function alloc(r,l,rows,why){
 const total={}
 for(const {needs} of rows)for(const [k,q] of Object.entries(needs))total[k]=(total[k]||0)+q
 const available=Object.fromEntries(Object.keys(total).map(k=>[k,r.x(l,k)]))
 const grants=rows.map(({needs,apply})=>[needs,apply,min(1,...Object.entries(needs).filter(([,q])=>q>0).map(([k])=>available[k]/total[k]))])
 for(const [needs,apply,f] of grants){
  if(!(f>0))continue
  const got={}
  for(const [k,q] of Object.entries(needs)){
   if(!q)continue
   got[k]=times(r.p[l][k],min(1,q*f/r.x(l,k)))
   if(k==='DO')r.oxygenLeg(l,-q*f,why)
   else r.dec(l,k,q*f,why)
  }
  apply(f,got)
 }
}
function fixation(r,l,lightValue){
 const rows=[],c=l[0],f=r.root(c)/72,surf=r.v(c)/72,dep=(r.v(c)+r.v(c+'2'))/72
 for(const [k,[rate,cap]] of Object.entries(produce)){
  const x=r.x(l,k)
  if(!x)continue
  const base=k==='PH'?r.v(l):k==='PA'?r.area(c):72
  if(!base)continue
  const grass=k==='GR'||k==='FL',z=k==='PA'?dep:l===c?surf/2:(surf+dep)/2
  const illumination=grass?lightValue:lightValue*(1-.75*f)*exp(-.6*z)
  const req=x*rate/24*illumination*max(0,1-x/(base*cap)),v=bio(k,req)
  if(req>0)rows.push({k,req,v,grass})
 }
 const requestedN=rows.reduce((a,row)=>a+row.v[1],0),nhRatio=requestedN?min(1,r.x(l,'NH4')/requestedN):0
 alloc(r,l,rows.map(({k,req,v,grass})=>({
  needs:{NH4:v[1]*nhRatio,NO3:v[1]*(1-nhRatio),PO4:v[2],...(grass?{}:{DIC:req})},
  apply:f=>{
   const growth=times(v,f)
   if(grass){
    r.leg(null,'air',l,'@production',vec(growth[0]),'plant_carbon')
   }else r.oxygenLeg(l,8/3*growth[0],'photosynthesis')
   r.inc(l,k,growth,'production')
  }
 })),'fixation')
}
function mineralize(r,l){
 const fp=.03*r.x(l,'FP'),doc=.12*r.x(l,'DOC'),rows=[]
 if(!fp&&!doc)return
 for(const k of ['MBa','MBs']){
  const request=min(.4*r.x(l,k),fp+doc)/24
  if(!(request>0))continue
  const needs={},v=vec()
  for(const [pool,cap] of [['FP',fp],['DOC',doc]])if(cap){
   needs[pool]=request*cap/(fp+doc)
   const part=times(r.p[l][pool],needs[pool]/r.x(l,pool))
   for(let i=0;i<3;i++)v[i]+=part[i]
  }
  const keep=min(.25*v[0],.9*v[1]/.18,.9*v[2]/.028)
  needs.DO=(v[0]-keep)*8/3
  rows.push({needs,apply:f=>{
   r.inc(l,k,bio(k,keep*f),'mineralization')
   r.inc(l,'DIC',vec((v[0]-keep)*f),'mineralization')
   r.inc(l,'NH4',vec(0,(v[1]-.18*keep)*f),'mineralization')
   r.inc(l,'PO4',vec(0,0,(v[2]-.028*keep)*f),'mineralization')
  }})
 }
 alloc(r,l,rows,'MB_mineralization')
}
function nutrients(r,l){
 const do0=r.do(l),no2=r.x(l,'NO2')
 if(do0>=1){
  for(const [k,src,dst,avail,o] of [['NT1','NH4','NO2',r.x(l,'NH4'),3.43],['NT2','NO2','NO3',no2,1.14]]){
   const x=min(.5*r.x(l,k),.12*avail)/24
   if(!x)continue
   alloc(r,l,[{needs:{[src]:x,NH4:(src==='NH4'?1.0036:.0036)*x,PO4:.00056*x,DIC:.02*x,DO:o*x},apply:f=>{
    r.inc(l,k,bio(k,.02*x*f),k)
    r.inc(l,dst,vec(0,x*f),k)
   }}],k)
  }
 }else{
  const v=r.p[l].DOC,x=min(.5*r.x(l,'DN'),.05*r.x(l,'NO3'))/24
  if(x&&v?.[0]>0&&v[1]/v[0]*1.2>=.018&&v[2]/v[0]*1.2>=.0028){
   alloc(r,l,[{needs:{NO3:x,DOC:1.2*x},apply:(f,got)=>{
    r.leg(l,'@denitrification',null,'air',vec(0,x*f),'N2_export')
    r.inc(l,'DN',bio('DN',.1*x*f),'denitrification')
    r.inc(l,'DIC',vec(1.1*x*f),'denitrification')
    r.inc(l,'NH4',vec(0,got.DOC[1]-.018*x*f),'denitrification')
    r.inc(l,'PO4',vec(0,0,got.DOC[2]-.0028*x*f),'denitrification')
   }}],'denitrification')
  }
 }
 if(do0>=2)r.move(l,'PO4',l,'ads',r.x(l,'PO4')*.035/24,'adsorption')
 if(do0<1)r.move(l,'ads',l,'PO4',r.x(l,'ads')*.015/24,'phosphorus_release')
 r.move(l,'ads',l,'lockP',r.x(l,'ads')*.0003/24,'phosphorus_burial')
}
export function produceAndDecay(r){
 const daylight=light(r.hr)
 r.deferred=[]
 for(const l of r.layers){
  fixation(r,l,daylight)
  mineralize(r,l)
 }
 for(const c of cells)if(r.v(c))nutrients(r,r.bt(c))
 for(const l of r.layers){
  const c=l[0],pre=Object.fromEntries(Object.keys(r.p[l]).map(k=>[k,r.x(l,k)]))
  for(const [k,v] of Object.entries(pre)){
   const g=grp(k),rates0=rates[g]
   if(rates0&&v){
    const dead=rates0[2]+(diet[g]&&r.do(l)<1?.20:0)
    const dst=g==='GR'||g==='FL'?'WD':'FP'
    r.move(l,k,l,dst,v*dead/24,'background_decay')
   }
  }
  for(const [k,d,q] of [['IN','FP',.35],['IM','FP',.35],['SE','WD',.08],['FR','WD',.10],['FP','sed',.03],['sed',r.rising?'FP':'lock',r.rising?.003:.0003]]){
   r.move(l,k,k==='FP'?r.bt(c):l,d,(pre[k]||0)*q/24,'detrital_processing')
  }
  for(const [k,rate] of [['CA',.40],['WD',.025]]){
   const q=(pre[k]||0)*rate/24
   r.move(l,k,l,'FP',q*.7,'fragmentation')
   r.move(l,k,l,'DOC',q*.3,'fragmentation')
  }
  if(r.rising)for(const k of ['PA','GR','MBa','NT1','NT2','DN']){
   const q=(pre[k]||0)*.002/24
   r.move(l,k,c,(k==='MBa'?'MBa':k)+'~:0',q,'detachment')
  }
 }
 const products=r.deferred
 r.deferred=null
 for(const leg of products)r.leg(...leg)
}
const stageDest={RTj:[24,'RTa'],CLj:[72,'CLa'],CN:[120,'CP'],AQj:[96,'AQa:0'],AQa:[144,'AQp:0'],
 RTe:[24,'RTj:0'],CLe:[48,'CLj:0'],CPe:[48,'CN:0'],AQe:[48,'AQj:0'],AQp:[48,'IMair:0:0']}
const clockedParents={RTa:[.35,'RTe'],CLa:[.30,'CLe'],CP:[.30,'CPe']}
function advanceIM(r){
 for(const c of cells)if(r.v(c)){
  let a=Object.keys(r.p[c]).filter(k=>grp(k)==='IMair'&&r.x(c,k)>0).sort(cmp)
  const unpaired=a.filter(k=>+k.split(':')[1]>=12&&k.split(':')[2]==='0')
  for(let i=0;i+1<unpaired.length;i+=2)for(const k of unpaired.slice(i,i+2)){
   const bits=k.split(':');bits[2]='1';r.move(c,k,c,bits.join(':'),r.x(c,k),'IM_mating')
  }
  a=Object.keys(r.p[c]).filter(k=>grp(k)==='IMair'&&r.x(c,k)>0).sort(cmp)
  const operations=[]
  for(const k of a){
   const [,age,mated,...id]=k.split(':'),resp=r.x(c,k)*.10/24
   const original=r.p[c][k],v=times(original,resp/original[0])
   r.dec(c,k,resp,'IM_respiration')
   r.leg(c,'@air_breath',null,'air',vec(v[0]),'IM_respiration')
   r.inc(c,'WD',vec(0,v[1],v[2]),'IM_respiration')
   const t=+age+1,x=r.x(c,k)
   if(t<24)operations.push([k,'IMair:'+t+':'+mated+':'+id.join(':'),x])
   else{
    const u=r.u(id.join(':'),'IM_disposition')
    if(u<.4)r.move(c,k,null,'G-U',x,'IM_departure')
    else if(u<.7)r.move(c,k,c,'IM',x,'IM_lands')
    else{
     if(mated==='1'&&r.root(c)>0)r.move(c,k,r.bt(c),'AQe:0',x*.4,'IM_egg')
     r.move(c,k,r.bt(c),'WD',r.x(c,k),'IM_death')
    }
   }
  }
  // Old cohorts at a destination advance before a new cohort enters it.
  operations.sort((a,b)=>+b[0].split(':')[1]-+a[0].split(':')[1]||cmp(a[0],b[0]))
  for(const [k,j,x] of operations)r.move(c,k,c,j,x,'IM_age')
 }
}
export function poolStages(r){
 wetCapacity(r);advanceIM(r)
 for(const l of r.layers){
  const c=l[0],DO=r.do(l),keys=Object.keys(r.p[l]).filter(k=>r.x(l,k)>0),changes=[]
  for(const k of keys){
   const [g,a='0']=k.split(':'),x=r.x(l,k)
   if(convertible.has(g)){
    const record=r.fed[keyOf(l,k)]
    const advance=DO>=2&&(rates[g][0]===0||record&&record.gain>=record.was*rates[g][1]/24)
    if(advance){
     const next=+a+1,[needed,type]=stageDest[g]
     let dest=next>=needed?type:g+':'+next
     if(dest==='IMair:0:0')dest+=':'+r.t+':'+l+':'+k
     changes.push([l,k,dest.startsWith('IMair')?c:l,dest,x,'life_stage'])
    }
   }
   if(g.endsWith('~')){
    if(+a+1<24)changes.push([l,k,l,g+':'+(+a+1),x,'fragment_age'])
    else{
     const type=g.slice(0,-1),bottom=r.bt(c)
     const cap=type==='PA'?10*r.area(c):type==='GR'?(['A','C','P'].includes(c)?80*72:0):Infinity
     changes.push([l,k,bottom,type,min(x,max(0,cap-r.x(bottom,type))),'settlement'])
     if(cap!==Infinity&&x>max(0,cap-r.x(bottom,type)))changes.push([l,k,l,'FP',x-max(0,cap-r.x(bottom,type)),'settlement_excess'])
    }
   }
   if(clockedParents[g]){
    const [p,d]=clockedParents[g],gain=r.fed[keyOf(l,k)]?.gain??0,q=min(x,gain*p)
    if(q>0){
     const resting=d!=='CPe'&&r.falling?.10:0
     changes.push([l,k,l,d+':0',q*(1-resting),'eggs'])
     if(resting)changes.push([l,k,r.bt(c),d+'rest',q*resting,'resting_eggs'])
    }
   }
  }
  const legs=changes.filter(([,,,,q])=>q>0).map(([a,k,b,j,q,why])=>[a,k,b,j,times(r.p[a][k],q/r.x(a,k)),why])
  // Reserve old source cohorts first so target lots cannot grow and advance again.
  for(const [a,k,b,j,v,why] of legs)r.leg(a,k,a,'@'+why,v,why)
  for(const [a,k,b,j,v,why] of legs)r.leg(a,'@'+why,b,j,v,why)
 }
 for(const c of cells){
  const l=r.bt(c)
  for(const k of ['RTerest','CLerest'])if(r.x(l,k)>0){
   r.move(l,k,l,r.v(c)?'FP':'dry',r.x(l,k)*.001/24,'resting_loss')
   if(r.v(c)&&r.rising&&r.do(l)>=2)r.move(l,k,l,k.slice(0,-4)+':0',r.x(l,k)*.05/24,'resting_activation')
  }
 }
}
