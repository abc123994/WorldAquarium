import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
const codes='PN CM TA CH SF RM MA MF AO HM OB'.split(' ')
const clamp=(n,l=0,h=1)=>Math.max(l,Math.min(n,h))
const mix=(a,b,t)=>a+(b-a)*t
function ease(a,b,x){const u=clamp((x-a)/(b-a));return u*u*(3-2*u)}
const add=(p,d,k=1)=>p.map((v,i)=>v+d[i]*k)
const blend=(p,q,t)=>p.map((v,i)=>mix(v,q[i],t))
const norm=p=>p.map(x=>x/(Math.hypot(...p)||1))
// Same trilinear field and quantization margin as Swimming.swift.
function clearance(field,[x,y,z]){
  x=(x+12)*8;y=(y+6)*8;z=(z+1)*8
  if(x<0||x>=192||y<0||y>=112||z<0||z>=80)return 0
  const i=((z|0)*113+(y|0))*193+(x|0)
  const row=j=>mix(field[j],field[j+1],x%1)
  const layer=j=>mix(row(j),row(j+193),y%1)
  return mix(layer(i),layer(i+193*113),z%1)-.13
}
function school(field){
  let bodies=[],water=0
  function valid(b,p){
    return Math.abs(p[0])<=11.5&&(water>.2||p[0]<=3)&&p[1]>=-5.35&&p[1]<=7.55&&
      p[2]>=.48&&p[2]<=7.05+.45*water&&clearance(field,p)>.65*b.size
  }
  function goal(b,spawn){
    for(let i=0;i<160;i++){
      const wide=i>60
      const p=[clamp((wide?-3:b.home)+(b.rand()-.5)*15,-10,water>.2?10:2.9),
        b.deep?3+b.rand()*3:b.rand()*5.8-4,wide?1+b.rand()*5:b.depth+(b.rand()-.5)*1.5]
      if(!valid(b,p))continue
      if(!spawn){
        const n=Math.ceil(Math.hypot(...add(p,b.p,-1))/.19)
        if(n<5)continue
        let j=1
        while(j<n&&valid(b,blend(b.p,p,j/n)))j++
        if(j<n)continue
      }
      return p
    }
    return b.p
  }
  function receive(v,tracked){
    water=v.water
    const actors=v.actors.filter(a=>a.stage!=='E').sort((a,b)=>a.id<b.id?-1:1)
    const old=new Map(bodies.map(b=>[b.key,b])),next=[]
    for(let member=0;member<1;member++)for(const a of actors){
      if(member>=a.count)continue
      const key=a.id+':'+member

      let b=old.get(key)
      if(!b){
        let seed=2166136261
        for(const c of key)seed=Math.imul(seed^c.charCodeAt(0),16777619)
        const rand=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
        b={key,id:a.id,species:a.species,rand,phase:rand()*6.28,dir:[rand()<.5?-1:1,0,0]}
      }
      b.deep=a.zone.startsWith('P')
      b.size=.12+.265*Math.sqrt(a.length_cm)
      b.home=a.zone[0]==='A'?-4.8:a.zone[0]==='C'&&water>.2?5.2:0
      b.depth=[.95,2.93,5.87,3.85,2.93,.95,2.93,4.18,4.18,.95,5.87][codes.indexOf(a.species)]+.42*water
      if(!b.p||!valid(b,b.p)){b.p=goal(b,true);b.goal=null}
      if(!b.p||!valid(b,b.p))throw Error('no clear pose for '+key)

      next.push(b)
    }
    return bodies=next
  }
  function swim(dt,dark){
    for(const b of bodies){
      if(!b.goal||Math.hypot(...add(b.goal,b.p,-1))<.25)b.goal=goal(b,false)
      const delta=add(b.goal,b.p,-1)
      if(Math.hypot(...delta)<.01)continue
      const heading=norm(delta)
      b.dir=norm(blend(b.dir,heading,dt*2.5))
      const p=add(b.p,heading,dt*(.34+b.size*.36)*(1-.37*dark))
      if(valid(b,p))b.p=p
      else b.goal=null
    }
  }
  return {receive,swim}
}

// Motion is an ephemeral visual projection; neither the archive nor the ecology RNG is touched.
const bytes=fs.readFileSync(new URL('./river.clearance',import.meta.url))
if(bytes.length!==193*113*81*4)throw Error('bad motion field')
const pool=school(new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4))
const step=250, count=26
let epoch=randomUUID(),digest,first,bodies=[],tracks=[],hunts={},day
function append(){
 for(let i=0;i<bodies.length;i++){
   const b=bodies[i]
   tracks[i].frames.push([...b.p,...b.dir,b.phase].map(n=>Math.round(n*1e6)/1e6))
 }
}
export function motion(view,hash,anchor,now=Date.now()){
 const start=Math.floor(now/step)*step-step
 const shift=(start-first)/step
 if(hash!==digest||shift<0||shift>=count){
   // Preserve the evaluated positions at the boundary, not the end of the look-ahead.
   if(shift>=0&&shift<count){
     bodies.forEach((b,i)=>{
       const f=tracks[i].frames[shift]
       b.p=f.slice(0,3);b.dir=f.slice(3,6);b.goal=null
     })
   }else if(digest){epoch=randomUUID()}
   hunts={}
   if(view.day===day+1){
     let when=now+9500
     for(const e of view.predation_events)if(e.time>=24*day){
       hunts[e.event_id]=when;when+=7000
     }
   }
   bodies=pool.receive(view)
   tracks=bodies.map(({key,species,size})=>({key,species,size,frames:[]}))
   first=start;digest=hash;day=view.day;append()
 }else if(shift){
   first=start
   for(const tr of tracks)tr.frames.splice(0,shift)
 }
 if(tracks.length)while(tracks[0].frames.length<count){
   const at=first+(tracks[0].frames.length-1)*step
   const hour=((at/1000-anchor)%7200+7200)%7200/300
   const darkness=ease(5,7,Math.abs(hour-12))
   for(let j=0;j<5;j++)pool.swim(.05,darkness)
   append()
 }
 return {schema:'wa.motion.1',epoch,digest,now,first,step,tracks,hunts}
}
