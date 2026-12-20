import {createReadStream, createWriteStream} from 'node:fs'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {River,spec,fish} from './model.mjs'

const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().filter(k=>x[k]!==undefined).map(k=>[k,canonical(x[k])])):x
const key=x=>JSON.stringify(canonical(x))
const header=(seed,mode,hours,oxygenHypothesis)=>({type:'header',format:1,spec,seed,mode,hours,oxygenHypothesis})
const runRiver=(seed,mode,sink,oxygenHypothesis)=>new River(seed,mode,sink,{oxygenHypothesis})

export function report(r){
 const totals=r.totals(),count=Object.fromEntries(Object.keys(fish).map(s=>[s,0]))
 for(const f of r.f.values())count[f.s]++
 const tail=Object.fromEntries(Object.keys(fish).map(s=>[s,[...r.f.values()].filter(f=>f.s===s&&f.stage==='F'&&!f.sampled).length]))
 const stats=Object.fromEntries(Object.entries(r.stats).map(([s,x])=>[s,{...x,current:count[s],
  censoredAtCutoff:tail[s],firstBiteSurvival:x.den?x.success/x.den:null,
  firstBiteNA:x.den?null:'無完整觀察窗',
  f2Rate:x.f2?x.qualified/x.f2:null,
  f2NA:x.f2?null:fish[s].site==='R'?'河產種不在本段繁殖':'無本地 F2 受精批'
 }]))
 const night=Object.fromEntries(Object.entries(r.night).map(([l,x])=>{
  const drops=Object.entries(x).filter(([,v])=>v<0).sort((a,b)=>a[1]-b[1]),total=drops.reduce((a,[,v])=>a-v,0)
  return [l,{flux:x,main:!total?null:-drops[0][1]/total>.5?drops[0][0]:'mixed'}]
 }))
 return {hours:r.t,mode:r.mode,spec,water:totals.L[4],totals,stats,maxResidual:r.maxErr,night,metrics:r.metrics}
}
function validateHeader(h){
 if(h?.type!=='header'||h.format!==1||h.spec!==spec||!Number.isSafeInteger(h.hours)||h.hours<0||
 !Number.isSafeInteger(h.seed)||!['SC-O','SC-R','SC-L0'].includes(h.mode)||typeof h.oxygenHypothesis!=='boolean')throw Error('invalid replay header')
}
export function collect({hours,mode='SC-O',seed=42,oxygenHypothesis=true,external=new Map()}={}){
 const h=header(seed,mode,hours,oxygenHypothesis);validateHeader(h)
 const out=[h],r=runRiver(seed,mode,e=>out.push(e),oxygenHypothesis)
 for(let i=0;i<hours;i++)r.step(external.get(i)||[])
 out.push({type:'summary',report:report(r)})
 return {r,out}
}
function verifyHour(r,rows){
 const out=r.replayRows;out.length=0
 const input=rows.filter(x=>x.kind==='injected_opportunities')
 if(input.length>1)throw Error('multiple input batches at '+r.t)
 r.step(input[0]?.opportunities||[])
 if(out.length!==rows.length)throw Error('journal length mismatch at hour '+(r.t-1))
 for(let i=0;i<rows.length;i++)if(key(out[i])!==key(rows[i]))throw Error('journal mismatch at '+rows[i].event_id)
}
export async function replay(lines){
 let r,rows=[],end=null,h
 const replayRows=[],ids=new Map()
 for await(const line of lines){
  const row=typeof line==='string'?JSON.parse(line):line
  if(!r){h=row;validateHeader(h);r=runRiver(h.seed,h.mode,e=>replayRows.push(e),h.oxygenHypothesis);r.replayRows=replayRows;continue}
  if(row.type==='summary'){
   if(end||rows.length||r.t!==h.hours)throw Error('unexpected summary')
   end=row.report;continue
  }
  if(typeof row.event_id!=='string')throw Error('missing event ID')
  const old=ids.get(row.event_id)
  if(old!==undefined){if(old!==key(row))throw Error('conflicting duplicate '+row.event_id);continue}
  if(end||row.time!==r.t)throw Error('unexpected journal hour '+row.time)
  ids.set(row.event_id,key(row));rows.push(row)
  if(row.kind==='budget'){verifyHour(r,rows);rows=[]}
 }
 if(!r||!end||r.t!==h.hours||key(report(r))!==key(end))throw Error('incomplete or mismatched journal')
 return {r,report:end,uniqueEvents:ids.size}
}
export async function save(file,{hours,mode='SC-O',seed=42,oxygenHypothesis=true,external=new Map()}={}){
 const h=header(seed,mode,hours,oxygenHypothesis);validateHeader(h)
 const stream=createWriteStream(file,{flags:'wx'})
 await once(stream,'open')
 let buffer=[]
 const r=runRiver(seed,mode,e=>buffer.push(JSON.stringify(e)+'\n'),oxygenHypothesis)
 const write=async line=>{if(!stream.write(line))await once(stream,'drain')}
 try {
  await write(JSON.stringify(h)+'\n')
  for(let i=0;i<hours;i++){
   r.step(external.get(i)||[])
   await write(buffer.join(''));buffer=[]
  }
  const summary=report(r)
  await write(JSON.stringify({type:'summary',report:summary})+'\n')
  stream.end();await once(stream,'finish')
  return summary
 }catch(e){stream.destroy();throw e}
}
export async function verifyFile(path){
 const input=createReadStream(path,{encoding:'utf8'})
 const lines=createInterface({input,crlfDelay:Infinity})
 return replay(lines)
}
