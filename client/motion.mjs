export function validate(m,s,previous){
 const expected=new Map(s.ecology.actors.filter(a=>a.stage!=='E').map(a=>[a.id+':0',a]))
 if(m.schema!=='wa.motion.1'||m.digest!==s.digest||typeof m.epoch!=='string'||!m.epoch||
   m.step!==250||!Number.isSafeInteger(m.now)||m.first!==Math.floor(m.now/250)*250-250||
   (previous&&previous.now>m.now)||!Array.isArray(m.tracks)||m.tracks.length!==expected.size||
   !m.hunts||!Object.values(m.hunts).every(Number.isSafeInteger))throw Error('motion mismatch')
 for(const tr of m.tracks){
   const a=expected.get(tr.key)
   if(!a||a.species!==tr.species||!Number.isFinite(tr.size)||Math.abs(tr.size-(.12+.265*Math.sqrt(a.length_cm)))>1e-5||
      tr.frames.length!==26||!tr.frames.every(f=>Array.isArray(f)&&f.length===7&&f.every(Number.isFinite)&&
      Math.abs(Math.hypot(...f.slice(3,6))-1)<.001&&Math.abs(f[0])<=11.51&&f[1]>=-5.36&&f[1]<=7.56&&f[2]>=.47&&f[2]<=7.51))
      throw Error('invalid track')
   expected.delete(tr.key)
 }
 return m
}
export function visible(m,v){
 const byKey=new Map(m.tracks.map(t=>[t.key,t]))
 return v.actors.filter(a=>a.stage!=='E'&&!a.zone.startsWith('P')).sort((a,b)=>a.id<b.id?-1:1)
   .slice(0,42).map(a=>byKey.get(a.id+':0'))
}
export function sample(m,tracks,ms){
 const t=(ms-m.first)/m.step,i=Math.floor(t),u=(ms%m.step)/m.step
 if(i<0||i>=25)throw Error('outside window')
 return tracks.map(({key,species,size,frames})=>{
   const a=frames[i],b=frames[i+1],f=a.map((x,k)=>x+(b[k]-x)*u)
   const len=Math.hypot(...f.slice(3,6))||1
   return {key,id:key.slice(0,-2),species,size,p:f.slice(0,3),dir:f.slice(3,6).map(x=>x/len),
     v:a.slice(0,3).map((x,k)=>(b[k]-x)*4),phase:f[6]}
 })
}

// Pending IDs survive refreshes, consumed IDs survive stop/reconnect. Never
// re-arm a past cue just because a new motion window adjusted the clock.
export function visualTimeline(){
  const consumed=new Set()
  let pending=[],digest
  function clear(){pending=[];digest=undefined}
  function update(feed,ms){
    const armed=new Map(pending.map(q=>[q.e.event_id,q.ms]))
    pending=feed.schedule.filter(({e,ms:start})=>{
      const id=e.event_id
      if(consumed.has(id))return false
      if(start>ms||digest===feed.digest&&armed.get(id)===start)return true
      consumed.add(id)
      return false
    })
    digest=feed.digest
    for(const id of consumed)if(!feed.playable.has(id))consumed.delete(id)
  }
  function due(ms){
    let cue
    while(pending.length&&pending[0].ms<=ms){
      cue=pending.shift()
      consumed.add(cue.e.event_id)
    }
    return cue
  }
  return {clear,update,due}
}
