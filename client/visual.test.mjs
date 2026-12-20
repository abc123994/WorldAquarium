import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {verifyVisual} from './protocol.mjs'
import {visualTimeline} from './motion.mjs'

const hash=x=>createHash('sha256').update(x).digest('hex')
const actor={id:'a',species:'CM',status:'alive',zone:'B2',stage:'A',count:1,length_cm:4}
const bite={event_id:'12:1',time:12,kind:'feeding',actor_id:'a',species:'CM',source:'r2',layer:'A2',zone:'A',
  amount:1e-7,cause:null,prey_id:null,prey_species:null,result:'accepted'}
const death={...bite,event_id:'13:1',time:13,actor_id:'b',kind:'natural_death',amount:null,cause:'starvation',result:'dead'}
const s={digest:'eco',ecology:{day:1,actors:[actor],deaths:{b:{day:0,cause:'starvation'}}}}
const cues={'13:1':1000,'12:1':6000}
function packet(rows,visual=cues,state=s){
  const events=JSON.stringify(rows,Object.keys(bite).sort()).replaceAll('1e-7','1e-07')
  const digest=hash(events)
  const raw=JSON.stringify({schema:'wa.visual.1',source_t:state.ecology.day*24,ecology_digest:state.digest,digest}).slice(0,-1)+',"events":'+events+'}'
  return [raw,state,{visual_digest:digest,visual,digest:state.digest,hunts:{}}]
}
test('canonical raw SHA, clock, pairing, identity, cause, amount, scope and duplicate rejection',()=>{
  const [raw,state,m]=packet([bite,death])
  const feed=verifyVisual(raw,state,m)
  assert.equal(feed.feeding.actor_id,'a')
  assert.equal(feed.death.actor_id,'b')
  for(const bad of [raw.replace('1e-07','1e-7'),raw.replace('"source_t":24','"source_t":48'),raw.replace('eco','bad')])
    assert.throws(()=>verifyVisual(bad,state,m))
  assert.throws(()=>verifyVisual(raw,state,{...m,visual_digest:'bad'}))
  for(const x of [{kind:'bite'},{amount:0},{amount:-1},{layer:'P',zone:'P'},{species:'CH'},{time:24},{actor_id:'fake'}])
    assert.throws(()=>verifyVisual(...packet([{...bite,...x},death])))
  for(const x of [{cause:'caught'},{cause:'dry'},{actor_id:'a'},{result:'accepted'}])
    assert.throws(()=>verifyVisual(...packet([bite,{...death,...x}])))
  assert.throws(()=>verifyVisual(...packet([bite,death,death])))
  assert.throws(()=>verifyVisual(...packet([death,bite])))
  assert.throws(()=>verifyVisual(...packet([bite,death],{bogus:1000})))
  assert.throws(()=>verifyVisual(...packet([bite,death],cues,{...s,ecology:{...s.ecology,day:2}})))
})
test('first connection, refresh, stop, reconnect and future schedules after rollover',()=>{
  const feed=verifyVisual(...packet([bite,death]))
  const t=visualTimeline()
  t.update(feed,1001)
  assert.equal(t.due(2000),undefined)
  t.update(feed,6001)
  assert.equal(t.due(6001).e.kind,'feeding')
  t.clear();t.update(feed,5900)
  assert.equal(t.due(6001),undefined)
  const next=verifyVisual(...packet([{...bite,event_id:'28:2',time:28}],{'28:2':9000},{...s,ecology:{...s.ecology,day:2}}))
  t.update(next,8000)
  assert.equal(t.due(9000).e.event_id,'28:2')
  const reconnect=visualTimeline()
  reconnect.update(feed,500);reconnect.clear();reconnect.update(feed,1200)
  assert.equal(reconnect.due(2000),undefined)
  assert.equal(reconnect.due(6001).e.event_id,'12:1')
  reconnect.update(feed,6002)
  assert.equal(reconnect.due(7000),undefined)
})

test('wallpaper controls, visual uniforms, rollover, fade and invalid packet isolation',async t=>{
  let ms=10000,frame,poll,keydown,controls,day=1,broken=false
  const uniforms={}
  const gl=new Proxy({
    getUniformLocation:(_,k)=>k,
    uniform4fv:(k,v)=>{uniforms[k]=v}
  },{get:(o,k)=>o[k]??(()=>true)})
  const canvas={getContext:()=>gl,addEventListener(){}},label={}
  const data={meta:{eye:[0,-10,3.8],angle:1,bank:1,fish:1},vtx:'',idx:'',state:{ecology:{water:1,pools:{window:{}}},elapsed_seconds:0}}
  const doc={
    createElement:()=>({style:{},click(){this.onclick()}}),
    body:{append(...els){controls=els}},
    querySelector:k=>k==='canvas'?canvas:label,
    getElementById:()=>({textContent:JSON.stringify(data),remove(){}}),
    addEventListener(){}
  }
  const win={addEventListener:(k,f)=>{keydown=f}}
  const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?
    Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x
  function response(url){
    const hunt={event_id:'5:1',time:5,result:'accepted',layer:'A',pred_id:'a',prey_id:'c',
      pred_species:'CM',prey_species:'CH',pred_cm:4,prey_cm:1}
    const ecology={day,actors:[actor],water:1,pools:{window:{moina:1,biofilm:1,detritus:1}},
      deaths:{c:{cause:'caught',day:0}},predation_events:[hunt]}
    if(day===2)ecology.deaths.b={day:1,cause:'starvation'}
    const digest=hash(JSON.stringify(stable(ecology)))
    const state={digest,ecology,world_day:day,schema:'world-aquarium.authority.v1',engine:'ecology-local-window-v3.2-r2',
      day_seconds:7200,day_anchor_utc:1,revision:0,elapsed_seconds:0}
    const [raw,,m]=day===1?packet([bite],{'12:1':9000},state):packet([
      {...death,event_id:'25:1',time:25},{...bite,event_id:'26:1',time:26}
    ],{'25:1':12000,'26:1':17000},state)
    if(url.endsWith('/state'))return JSON.stringify(state)
    if(url.endsWith('/events/visual'))return broken?'{}':raw
    return JSON.stringify({...m,schema:'wa.motion.1',epoch:'test',now:ms,first:Math.floor(ms/250)*250-250,
      step:250,tracks:[{key:'a:0',species:'CM',size:.65,frames:Array(26).fill([0,0,3,1,0,0,0])}]})
  }
  const globals={document:doc,window:win,location:new URL('http://localhost'),innerWidth:800,innerHeight:450,
    devicePixelRatio:1,requestAnimationFrame:f=>{frame=f},performance:{now:()=>ms},
    fetch:async url=>({ok:true,text:()=>response(url)}),setTimeout:(f,d)=>{if(d===950)poll=f},clearTimeout(){}}
  for(const [k,v] of Object.entries(globals)){
    const prev=Object.getOwnPropertyDescriptor(globalThis,k)
    t.after(()=>prev?Object.defineProperty(globalThis,k,prev):delete globalThis[k])
    Object.defineProperty(globalThis,k,{configurable:true,value:v})
  }
  await import('./wallpaper.mjs')
  await new Promise(resolve=>setImmediate(resolve))
  assert(win.aquarium.online)
  assert.equal(win.aquarium.visual.event_id,'')
  const tick=(key,dt=100)=>{if(key)keydown({key});ms+=dt;frame()}
  tick('F')
  assert.equal(win.aquarium.visual.source,'manual')
  assert.equal(win.aquarium.drawn,1)
  assert.deepEqual(uniforms.u_pulse,[0,0,0,3])
  assert.deepEqual(uniforms.loc,[-.65,-6.6,3.8,1.6])
  assert.deepEqual(uniforms.dir,[1,0,0,0])
  assert.deepEqual(uniforms.u_viewport.slice(2),[0,0])
  tick('Escape');tick('R');tick('f')
  assert.equal(win.aquarium.event,'5:1')
  assert.equal(win.aquarium.visual.event_id,'')
  tick('Escape')
  day=2;ms=11000;await poll()
  tick(null,1050)
  assert.equal(win.aquarium.visual.cause,'starvation')
  assert.equal(controls[2].style.opacity,1)
  ms=15000;await poll()
  assert.equal(controls[2].style.opacity,.5)
  tick(null,1100)
  assert(controls[2].hidden)
  tick(null,1000)
  assert.equal(win.aquarium.visual.event_id,'26:1')
  assert.equal(win.aquarium.visual.source,'auto')
  tick('Escape');await poll();tick()
  assert.equal(win.aquarium.visual.event_id,'')
  controls[1].click();tick()
  assert.equal(win.aquarium.visual.source,'manual')
  broken=true;await poll();tick('f')
  assert(win.aquarium.online)
  assert.equal(win.aquarium.visual.event_id,'')
})
