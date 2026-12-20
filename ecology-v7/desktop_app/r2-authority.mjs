import {motion} from './motion.mjs'
import path from 'node:path'
import http from 'node:http'
import fs from 'node:fs'
import crypto from 'node:crypto'
import {River,fish as traits} from './r2-engine/model.mjs'

const DB=process.env.R2_DB||'/data/r2-state.json', PORT=Number(process.env.PORT||8878), SCHEMA='world-aquarium.authority.v1'
const DAY = 7200
const now = () => Math.floor(Date.now()/1000)
const worldDay = () => Math.floor(river.t/24)
const file = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB,'utf8')) : {seed:42,mode:'SC-O',t:0,events:[]}
if (!Number.isSafeInteger(file.t) || file.t < 0 || !Array.isArray(file.events)
    || !Number.isSafeInteger(file.seed) || !file.mode) throw Error('invalid R2 database')
const migrate = file.day_anchor_utc == null
if (migrate) file.day_anchor_utc = now()
if (!Number.isSafeInteger(file.day_anchor_utc)) throw Error('invalid R2 clock')
let saved = file
// Observe completed fish transactions without enabling the mass-ledger sink.
class ObservedRiver extends River {
  bites=[]
  deaths=[]
  encounters = new Map()
  hunts = []
  event(kind,data) {
    const event_id=super.event(kind,data)
    if (kind==='bite' && /^[ABC]2?$/.test(data.layer)) {
      const f=this.f.get(data.consumer), amount=data.amount?.[0]
      if (f && f.l===data.layer && Number.isFinite(amount) && amount>0) {
        this.bites.push({event_id,time:this.t,kind:'feeding',layer:f.l,actor_id:f.id,species:f.s,amount,result:'accepted'})
        if(this.bites.length>128)this.bites.shift()
      }
    }
    if(kind==='death' && data.gate===null && /^[ABC]2?$/.test(data.from_cell) &&
       ['dry','host_death','lost_root','old_age','egg_reserve','oxygen_debt','body_depletion','starvation'].includes(data.reason)){
      this.deaths.push({event_id,time:this.t,kind:'natural_death',layer:data.from_cell,
        actor_id:data.visit_id,species:data.species,cause:data.reason,result:'dead'})
      if(this.deaths.length>8)this.deaths.shift()
    }
    if (kind!=='attack_exposure' && kind!=='Kill') return event_id
    const {pred_id,prey_id,layer}=data
    if (!/^[ABC]2?$/.test(layer)) return event_id
    if (kind==='attack_exposure') {
      const a=this.f.get(pred_id), b=this.f.get(prey_id)
      if (a && b && a.l===layer && b.l===layer) this.encounters.set(pred_id,{
        time:this.t,layer,pred_id,prey_id,pred_species:a.s,prey_species:b.s,
        pred_cm:Math.cbrt(1000*a.B),prey_cm:Math.cbrt(1000*b.B)
      })
    } else {
      const pair=this.encounters.get(pred_id), end=this.life[prey_id]?.exit_or_death
      if(data.result==='accepted' && pair?.time===this.t && pair.layer===layer &&
          pair.prey_id===prey_id && end?.why==='caught' && end.time===this.t && !end.gate) {
        this.hunts.push({...pair,event_id,result:data.result})
        if (this.hunts.length>32) this.hunts.shift()
      }
    }
    return event_id
  }
  step() { this.encounters.clear();return super.step() }
}
function reconstruct() {
  // No event sink: the engine already retains each terminal visit in life.
  const r = new ObservedRiver(saved.seed,saved.mode)
  while (r.t < saved.t) r.step()
  return r
}
let river = reconstruct()
let cached
function visualProjection(){
  if(cached?.source_t===saved.t)return cached
  const bites=river.bites.filter(e=>/^[ABC]2?$/.test(river.f.get(e.actor_id)?.l)).slice(-48)
  const kills=river.hunts.slice(-8).map(h=>({event_id:h.event_id,time:h.time,kind:'predation',
    layer:h.layer,actor_id:h.pred_id,species:h.pred_species,prey_id:h.prey_id,
    prey_species:h.prey_species,cause:'caught',result:'accepted'}))
  const events=[...bites,...river.deaths,...kills].map(e=>({source:'r2',zone:e.layer[0],
    amount:null,cause:null,prey_id:null,prey_species:null,...e}))
    .sort((a,b)=>a.time-b.time||(a.event_id<b.event_id?-1:1))
  return cached={schema:'wa.visual.1',source_t:saved.t,ecology_digest:hash(projection()),digest:hash(events),events}
}
let timeline
function scheduled(w){
  const v=visualProjection()
  if(timeline?.source!==saved.t){
    const times={}
    const recent=v.events.filter(e=>e.time>=saved.t-24)
    // On restart keep the day anchor: never restart a day's show from zero.
    const start=timeline?.source===saved.t-24?w.now:saved.day_anchor_utc*1000
    const death=recent.filter(e=>e.kind==='natural_death').at(-1)
    if(death)times[death.event_id]=start+5000
    let due=Math.max(start+10500,...Object.values(w.hunts).map(t=>t+7200))
    for(const e of recent)if(e.kind==='feeding'){
      times[e.event_id]=due
      due+=145000
    }
    timeline={source:saved.t,times}
  }
  return {...w,visual:timeline.times,visual_digest:v.digest}
}
function persist(next) {
  const tmp = DB+'.'+crypto.randomUUID()+'.tmp'
  fs.mkdirSync(path.dirname(DB),{recursive:true})
  try {
    fs.writeFileSync(tmp, JSON.stringify(next), {flag:'wx',flush:true})
    fs.renameSync(tmp,DB)
    saved = next
  } finally {
    if (saved !== next) fs.rmSync(tmp,{force:true})
  }
}
if (migrate) persist({...saved,day_seconds:DAY})
// Synchronous single-writer section. Never yield between lookup, steps and commit.
function advance(at, days=0, request_id=null) {
  const due = Math.max(0,Math.floor((at-saved.day_anchor_utc)/DAY))
  if (!due && !days) return
  const target = saved.t + (due+days)*24
  if (!Number.isSafeInteger(target)) throw RangeError('invalid days')
  try {
    while (river.t < target) river.step()
    const result = request_id && {event:'advance',event_id:crypto.randomUUID(),request_id,days,world_day:worldDay()}
    persist({...saved,t:river.t,day_anchor_utc:saved.day_anchor_utc+DAY*due,day_seconds:DAY,
             events:result ? [...saved.events,result] : saved.events})
    return result
  } catch (err) {
    river = reconstruct()
    throw err
  }
}
advance(now())

// Match json.dumps(json.loads(wire), sort_keys=True, separators=(',',':')).
// Small decimal floats switch to scientific notation in Python below 1e-4.
function canonical(x) {
  if (Array.isArray(x)) return '['+x.map(canonical).join(',')+']'
  if (x && typeof x==='object') return '{'+Object.keys(x).sort().map(k=>canonical(k)+':'+canonical(x[k])).join(',')+'}'
  if (typeof x==='number' && x!==0 && Math.abs(x)<1e-4)
    return x.toExponential().replace(/e-(\d)$/, 'e-0$1')
  return JSON.stringify(x).replace(/[^\x20-\x7e]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
}
const hash = x => crypto.createHash('sha256').update(canonical(x)).digest('hex')
function projection(){
 const deaths = {}
 for (const {visit_id, exit_or_death: end} of Object.values(river.life)) {
   // River.close marks every departure with a gate; only ungated closures are deaths.
   if (end && !end.gate) deaths[visit_id] = {day:Math.floor(end.time/24), cause:end.why}
 }
 const fish=[...river.f.values()].map((f,i)=>({id:f.id,species:f.s,count:1,zone:f.l,length_cm:Math.cbrt(1000*f.B),maturity_hours:traits[f.s].T*24,energy:f.B,age:Math.floor(f.age),stage:f.stage,status:'alive'}))
 const pop={}; for(const f of fish)pop[f.species]=(pop[f.species]||0)+1
 // Pool proxies are carbon stocks of the indicated R2 groups, never water volume.
 const pool=layers=>{
   const stock=pattern=>layers.reduce((sum,l)=>sum+Object.entries(river.p[l]).reduce(
     (acc,[k,v])=>acc+(pattern.test(k)?v[0]:0),0),0)
   return {moina:stock(/^CL[ja]/),insect:stock(/^(IN|AQ)/),biofilm:stock(/^(PA|MBa)$/),
           detritus:stock(/^(WD|FP|sed)$/),oxygen:layers.reduce((n,l)=>n+river.x(l,'DO'),0)}
 }
 const pools={window:pool(['A','A2','B','B2','C','C2']),deep:pool(['P','P2'])}
 return {actors:fish,population:pop,pools,water:river.h,mass:river.totals().L[0],
         mass_balance_error:Math.max(0,...Object.values(river.maxErr).flat()),deaths,
         day:worldDay(),predation_events:river.hunts}

}
function json(res,status,obj) {
  const b = Buffer.from(JSON.stringify(obj))
  res.writeHead(status,{'Content-Type':'application/json','Content-Length':b.length,'Cache-Control':'no-store'})
  res.end(b)
}
async function requestID(req) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 4096) return null
  }
  let x
  try { x = JSON.parse(body) } catch { return null }
  if (!x || typeof x.request_id !== 'string' || Object.keys(x).length !== 1 ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(x.request_id)) return null
  return x.request_id.toLowerCase()
}
// Compose publishes a read-only view. Only the isolated test harness needs commands.
const wallpaperOnly = process.env.R2_WALLPAPER_ONLY === '1'
const page = '/wallpaper/index.html'
if (wallpaperOnly) fs.accessSync(page, fs.constants.R_OK)
const server = http.createServer(async(req,res)=>{
  try {
    if (wallpaperOnly) {
      res.setHeader('X-Content-Type-Options','nosniff')
      if (req.method !== 'GET') {
        res.setHeader('Allow','GET')
        return json(res,405,{error:'read-only wallpaper'})
      }
      if (req.url === '/wallpaper/' || req.url === '/wallpaper' || req.url === '/wallpaper/index.html') {
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache',
          'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; object-src 'none'"})
        fs.createReadStream(page).on('error',()=>res.destroy()).pipe(res)
        return
      }
      if (req.url === '/state' || req.url === '/motion' || req.url === '/events/visual') {
        // Local web wallpaper packages may use an opaque origin. Never allow credentials.
        res.setHeader('Access-Control-Allow-Origin','*')
      } else if (req.url !== '/health') return json(res,404,{error:'not found'})
    }
    if (req.method==='GET' && req.url==='/events/visual') {
      const packet=visualProjection()
      const {events,...meta}=packet
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'})
      return res.end(JSON.stringify(meta).slice(0,-1)+',"events":'+canonical(events)+'}')
    }
    if (req.url==='/events/visual') {
      res.setHeader('Allow','GET')
      return json(res,405,{error:'read-only visual events'})
    }
    if (req.method==='GET' && ['/health','/state','/motion','/replay'].includes(req.url)) {
      const at = now()
      advance(at)
      const info = {schema:SCHEMA,engine:'ecology-local-window-v3.2-r2',world_day:worldDay(),
                    revision:saved.events.length,day_seconds:DAY,day_anchor_utc:saved.day_anchor_utc}
      if (req.url==='/health') return json(res,200,{...info,status:'ok'})
      if (req.url==='/replay') return json(res,200,{...info,seed:saved.seed,mode:saved.mode,events:saved.events})
      const ecology = projection()
      if(req.url==='/motion')return json(res,200,scheduled(motion(ecology,hash(ecology),saved.day_anchor_utc)))
      return json(res,200,{...info,elapsed_seconds:Math.max(0,at-saved.day_anchor_utc)%DAY,
                           events:wallpaperOnly ? [] : saved.events.slice(-500),ecology,digest:hash(ecology)})
    }
    if (req.method==='POST' && /^\/advance(?:\/|$)/.test(req.url)) {
      const days = Number(req.url.slice(9))
      if (!/^\/advance\/[1-9]\d*$/.test(req.url) || !Number.isSafeInteger(saved.t+days*24))
        return json(res,400,{error:'invalid days'})
      const id = await requestID(req)
      if (!id) return json(res,400,{error:'expected request_id UUID only'})
      const old = saved.events.find(e=>e.request_id===id)
      if (old) return old.days===days ? json(res,200,old) : json(res,409,{error:'request_id conflict'})
      return json(res,200,advance(now(),days,id))
    }
    if (req.method==='POST' && req.url==='/events')
      return json(res,400,{error:'player injection is disabled; arrivals are natural only'})
    return json(res,404,{error:'not found'})
  } catch (err) {
    console.error(err)
    json(res,500,{error:'authority failure'})
  }
})
server.listen(PORT,process.env.R2_HOST||'0.0.0.0')
