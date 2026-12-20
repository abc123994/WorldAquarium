// A projection of authoritative local state; it cannot generate a model input.
export const bounds=Object.freeze({
 A:Object.freeze([0,6,0,12]),B:Object.freeze([6,12,0,12]),
 C:Object.freeze([12,18,0,12]),P:Object.freeze([0,18,12,16])
})
export function ecologicalHour(elapsedRealMs){
 if(!Number.isSafeInteger(elapsedRealMs)||elapsedRealMs<0)throw Error('elapsed milliseconds must be a nonnegative safe integer')
 return Number(BigInt(elapsedRealMs)*145n/(12n*3600000n))
}
export function advanceClock(r,elapsedRealMs){
 const target=ecologicalHour(elapsedRealMs)
 if(target>r.t)r.run(target-r.t)
 return r.t
}
export function observe(r,visit){
 const fish=[...r.f.values()].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(f=>({
  visit_id:f.id,species:f.s,stage:f.stage,cell:f.l[0],layer:r.v(f.l[0]+'2')?(f.l.endsWith('2')?'bottom':'surface'):'single',
  inFrame:f.l[0]!=='P',holder:f.holder??null
 }))
 const current=visit?fish.find(x=>x.visit_id===visit):null,last=visit?r.life[visit]?.exit_or_death:null
 const tracking=!visit?null:current?{status:'present',...current}:
  last?.gate?{status:'exited_local',lastGate:last.gate,returnToOverview:true,event_id:last.event}:
  last?{status:'died_local',cause:last.why,returnToOverview:true,event_id:last.event}:{status:'unknown'}
 return {hour:r.t,frame:['A','B','C'],fish,tracking}
}
