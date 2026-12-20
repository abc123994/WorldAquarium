import {sha256} from '@noble/hashes/sha2.js'
import {bytesToHex} from '@noble/hashes/utils.js'

// Match world.py json.dumps(sort_keys=True, separators=(',', ':')).
// A second parse retains numeric lexemes: Python hashes 0.0 differently from 0.
function canonical(x, raw) {
  if (Array.isArray(x)) return '['+x.map((v,i)=>canonical(v,raw?.[i])).join(',')+']'
  if (x && typeof x==='object') return '{'+Object.keys(x).sort().map(k=>canonical(k)+':'+canonical(x[k],raw?.[k])).join(',')+'}'
  if (typeof x==='number') {
    if(!Number.isFinite(x)) throw Error('Invalid R2 number')
    const float=typeof raw==='string' && /[.eE]/.test(raw)
    if ((x!==0 && Math.abs(x)<1e-4)||(float && Math.abs(x)>=1e16))
      return x.toExponential().replace(/e-(\d)$/, 'e-0$1')
    if(float && Number.isInteger(x)) return Object.is(x,-0)?'-0.0':x+'.0'
  }
  return JSON.stringify(x).replace(/[^\x20-\x7e]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
}
export const codes='PN CM TA CH SF RM MA MF AO HM OB'.split(' ')
const natural=n=>Number.isSafeInteger(n)&&n>=0
const name=id=>typeof id==='string' && id.trim().length>0
const size=x=>Number.isFinite(x)&&x>0&&x<10000
const record=x=>x && typeof x==='object' && !Array.isArray(x)
export function verify(s) {
  let raw
  if(typeof s==='string'){
    raw=JSON.parse(s.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,t=>t[0]==='"'?t:'"'+t+'"')).ecology
    s=JSON.parse(s)
  }
  const v=s?.ecology
  if(!record(v)||s.schema!=='world-aquarium.authority.v1'||s.engine!=='ecology-local-window-v3.2-r2'||
    s.day_seconds!==7200||s.world_day!==v.day||!natural(v.day)||!natural(s.revision)||
    !natural(s.day_anchor_utc)||!natural(s.elapsed_seconds)||s.elapsed_seconds>=s.day_seconds||
    !Array.isArray(v.actors)||!record(v.deaths)||!Number.isFinite(v.water)||v.water<0||v.water>1||
    !['moina','biofilm','detritus'].every(k=>Number.isFinite(v.pools?.window?.[k]))||
    !v.actors.every(a=>a&&codes.includes(a.species)&&name(a.id)&&typeof a.zone==='string'&&/^[ABCP]2?$/.test(a.zone)&&
      natural(a.count)&&a.count>0&&['E','Y','F','J','S','A'].includes(a.stage)&&(size(a.length_cm)||a.length_cm===0))||
    new Set(v.actors.map(a=>a.id)).size!==v.actors.length||
    bytesToHex(sha256(new TextEncoder().encode(canonical(v,raw))))!==s.digest) throw Error('Invalid R2 state')
  return s
}
export function events(v){
 const used=new Set(),dead=new Set(),alive=new Set(v.actors.map(a=>a.id))
 if(!Array.isArray(v.predation_events))return []
 return v.predation_events.filter(e=>{
   if(!record(e)||e.result!=='accepted'||!natural(e.time)||e.time>=24*v.day||
   typeof e.layer!=='string'||!/^[ABC]2?$/.test(e.layer)||typeof e.event_id!=='string'||
   !/^\d+:\d+$/.test(e.event_id)||e.event_id.split(':')[0]!==String(e.time)||
   !name(e.pred_id)||!name(e.prey_id)||e.pred_id===e.prey_id||!codes.includes(e.pred_species)||!codes.includes(e.prey_species)||
   ![e.pred_cm,e.prey_cm].every(size)||used.has(e.event_id)||dead.has(e.prey_id)||alive.has(e.prey_id)||
   v.deaths?.[e.prey_id]?.cause!=='caught'||v.deaths[e.prey_id].day!==Math.floor(e.time/24))return false
   used.add(e.event_id);dead.add(e.prey_id);return true
 }).slice(-32)
}

const causes=new Set(['dry','host_death','lost_root','old_age','egg_reserve','oxygen_debt','body_depletion','starvation'])
// The service sends the canonical array last. Hash that exact UTF-8 slice, not
// a JSON.stringify round-trip (which changes small exponents).
export function verifyVisual(raw,s,m){
  if(raw.length>131072||s.online===false||s.estimated===true)throw Error('visual unavailable')
  const p=JSON.parse(raw),v=s.ecology
  const start=raw.lastIndexOf('"events":[')
  const wire=raw.slice(start+9,-1)
  if(start<0||!raw.endsWith(']}')||p.schema!=='wa.visual.1'||p.source_t!==24*v.day||
     !natural(p.source_t)||s.digest!==p.ecology_digest||m.digest!==s.digest||
     m.visual_digest!==p.digest||!Array.isArray(p.events)||p.events.length>64||
     bytesToHex(sha256(new TextEncoder().encode(wire)))!==p.digest||
     canonical(p.events)!==wire||!record(m.visual))throw Error('visual mismatch')
  const actors=new Map(v.actors.map(a=>[a.id,a]))
  const hunts=new Map(events(v).map(e=>[e.event_id,e]))
  const ids=new Set(),dead=new Set(),playable=new Map()
  let previous,feeding,death
  for(const e of p.events){
    if(!record(e)||!natural(e.time)||e.time>=p.source_t||typeof e.event_id!=='string'||
       !/^\d+:\d+$/.test(e.event_id)||e.event_id.split(':')[0]!==String(e.time)||ids.has(e.event_id)||
       previous&&(previous.time>e.time||previous.time===e.time&&previous.event_id>=e.event_id)||
       e.source!=='r2'||typeof e.layer!=='string'||!/^[ABC]2?$/.test(e.layer)||e.zone!==e.layer[0]||
       !name(e.actor_id)||!codes.includes(e.species))throw Error('visual identity')
    ids.add(e.event_id);previous=e
    if(e.kind==='predation'){
      const h=hunts.get(e.event_id)
      if(!h||h.pred_id!==e.actor_id||h.pred_species!==e.species||h.prey_id!==e.prey_id||
         h.prey_species!==e.prey_species||h.layer!==e.layer||e.cause!=='caught'||e.result!=='accepted')
        throw Error('visual hunt')
      continue // hunts are never scheduled from the visual feed
    }
    if(e.prey_id!==null||e.prey_species!==null||hunts.has(e.event_id))throw Error('visual conflict')
    const actor=actors.get(e.actor_id)
    if(e.kind==='feeding'){
      if(e.result!=='accepted'||e.cause!==null||!Number.isFinite(e.amount)||e.amount<=0)
        throw Error('visual feeding')
      // Scope is the recorded layer; a live fish can move after the bite.
      if(!actor||actor.stage==='E'||actor.status!=='alive'||actor.species!==e.species)
        throw Error('visual consumer')
      feeding=e
    }else if(e.kind==='natural_death'){
      const d=v.deaths[e.actor_id]
      if(actor||e.amount!==null||dead.has(e.actor_id)||e.result!=='dead'||!causes.has(e.cause)||
         d?.cause!==e.cause||d.day!==Math.floor(e.time/24))throw Error('visual death')
      death=e;dead.add(e.actor_id)
    }else throw Error('visual kind')
    if(e.time>=p.source_t-24)playable.set(e.event_id,e)
  }
  const schedule=Object.entries(m.visual).map(([id,ms])=>{
    const e=playable.get(id)
    if(!e||e.kind==='natural_death'&&e!==death||!natural(ms)||!ms||Object.hasOwn(m.hunts,id))
      throw Error('visual schedule')
    return {e,ms}
  }).sort((a,b)=>a.ms-b.ms)
  return {digest:p.digest,feeding,death,schedule,playable}
}
