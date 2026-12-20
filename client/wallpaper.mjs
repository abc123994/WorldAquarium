import {validate,visible,sample,visualTimeline} from './motion.mjs'
import {verify,events,codes,verifyVisual} from './protocol.mjs'

const canvas=document.querySelector('canvas'), label=document.querySelector('aside')
const replay=document.createElement('button')
replay.hidden=true
replay.textContent='↻ 重播最近捕食'
const feedReplay=document.createElement('button')
feedReplay.hidden=true
feedReplay.style.bottom='calc(4% + 3.5em)'
feedReplay.textContent='↻ 重播最近進食 (F)'
const marker=document.createElement('div')
marker.style.cssText='position:fixed;top:12%;left:50%;transform:translateX(-50%);background:#08272ac9;padding:.7em 1.3em;border-radius:2em;pointer-events:none'
marker.hidden=true
const feedToggle=document.createElement('button')
feedToggle.style.bottom='calc(4% + 7em)'
document.body.append(replay,feedReplay,marker,feedToggle)
const clamp=(n,l=0,h=1)=>Math.max(l,Math.min(n,h))
const mix=(a,b,t)=>a+(b-a)*t
function ease(a,b,x){const u=clamp((x-a)/(b-a));return u*u*(3-2*u)}
const add=(p,d,k=1)=>p.map((v,i)=>v+d[i]*k)
const blend=(p,q,t)=>p.map((v,i)=>mix(v,q[i],t))
const norm=p=>p.map(x=>x/(Math.hypot(...p)||1))
const now=()=>performance.now()/1000

function graphics(gl,data){
  function bytes(k){
    const src=atob(data[k]), buf=new Uint8Array(src.length)
    for(let i=0;i<src.length;i++)buf[i]=src.charCodeAt(i)
    delete data[k]
    return buf
  }
  const program=gl.createProgram()
  for(const [type,source] of [[gl.VERTEX_SHADER,data.vs],[gl.FRAGMENT_SHADER,data.frag]]){
    const shader=gl.createShader(type)
    gl.shaderSource(shader,source)
    gl.compileShader(shader)
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program,shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  for(const [target,k] of [[gl.ARRAY_BUFFER,'vtx'],[gl.ELEMENT_ARRAY_BUFFER,'idx']]){
    gl.bindBuffer(target,gl.createBuffer())
    gl.bufferData(target,bytes(k),gl.STATIC_DRAW)
  }
  for(let i=0;i<4;i++){
    gl.vertexAttribPointer(i,i===3?1:3,gl.FLOAT,false,40,12*i)
    gl.enableVertexAttribArray(i)
  }
  const loc=new Map()
  function uniform(k,...values){
    if(!loc.has(k))loc.set(k,gl.getUniformLocation(program,k))
    gl.uniform4fv(loc.get(k),values)
  }
  const {bank,fish}=data.meta
  gl.enable(gl.DEPTH_TEST)
  function render({time,eye,fov,tilt,water,dark,eco,poses,hunt,feeding}){
    const ratio=Math.min(devicePixelRatio||1,1920/innerWidth,1440/innerHeight)
    const w=Math.max(1,Math.round(innerWidth*ratio)),h=Math.max(1,Math.round(innerHeight*ratio))
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    gl.viewport(0,0,w,h)
    gl.clear(gl.DEPTH_BUFFER_BIT|gl.COLOR_BUFFER_BIT)
    uniform('u_clock',time,w/h,.49*water,dark)
    uniform('u_eye',...eye,fov)
    uniform('u_right',1,0,0,0)
    uniform('u_up',0,-tilt[2],tilt[1],0)
    uniform('u_forward',...tilt,0)
    uniform('u_viewport',2/w,2/h,0,0)
    uniform('u_ecology',...eco)
    const pulse=z=>uniform('u_pulse',hunt?time:0,hunt?.intake||0,z,hunt?2:feeding?3:0)
    pulse(-1)
    gl.drawArrays(gl.TRIANGLES,0,3)
    pulse(0)
    gl.drawElements(gl.TRIANGLES,bank,gl.UNSIGNED_INT,0)
    for(const body of poses){
      if(hunt)uniform('u_viewport',2/w,2/h,body===poses[0]?1+hunt.bite:-1,hunt.intake)
      uniform('loc',...body.p,body.size)
      uniform('dir',...body.dir,body.phase)
      gl.drawElements(gl.TRIANGLES,fish,gl.UNSIGNED_INT,4*(bank+codes.indexOf(body.species)*fish))
    }
  }
  return {render}
}

// Six-second reconstruction of a confirmed event, not an ecology step.
function huntFrame(e,t){
  const approach=ease(0,1.6,t),flee=ease(1.4,3.22,t),dash=ease(2.95,4,t),push=ease(4,5.98,t)
  const intake=ease(4.07,4.84,t),bite=ease(3.48,4.02,t)*(1-ease(4.48,4.92,t))
  const jaw=[-.74+.43*approach+.26*flee+1.07*dash+.54*push,-6.6,
    3.8+.04*Math.sin(t*3)+.13*flee-.13*dash-.17*push]
  const dir=norm([1,0,-.11+.17*approach+.13*flee-.19*dash-.12*push])
  const size=1.68,small=size*Math.sqrt(e.prey_cm/e.pred_cm)
  const poses=[{species:e.pred_species,p:add(jaw,dir,-size*.48),dir,size,phase:t*1.45+5*flee+4*dash}]
  if(intake<1){
    const tail=[-.04+.1*approach+.75*flee+.21*dash,-6.6,
      jaw[2]+(.12+.31*Math.sin(flee*7.6)*flee+.11*Math.sin(t*4))*(1-dash)]
    const lip=size*(e.pred_species==='OB'?.05927:e.pred_species==='HM'?.028:.0043)
    const seat=add(add(jaw,dir,-size*.052),[-dir[2],0,dir[0]],lip*.72)
    const d=norm([1,0,(1-dash)*.44*Math.cos(flee*7.6)])
    const p=add(add(blend(tail,seat,dash),d,small*.52-intake*(small+.095)),[0,.15*dash,-intake*lip*.6])
    poses.push({species:e.prey_species,p,dir:d,size:small,phase:3*t+12*flee+6*dash})
  }
  return {intake,bite,poses,phase:t<1.4?'靠近':t<2.95?'逃逸':t<4?'突襲':t<4.9?'吞入':'餘波'}
}

function start(){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false})
  if(!gl)throw Error('需要 WebGL2，請啟用硬體加速')
  const assets=document.getElementById('assets'),data=JSON.parse(assets.textContent)
  assets.remove()
  const {render}=graphics(gl,data)
  let motion=null,tracks=[],offset=0,stateSync=0,retired=new Set(),displayMs=0
  const opts={server:/^https?:$/.test(location.protocol)?location.origin:data.server,fps:24,status:false,hunts:true}
  let state=data.state,online=false,confirmed=false,lastSync=now(),generation=0,request,timer
  let poses=[],tracked=null,focus=data.meta.eye,zoom=0
  let hits=[],latest=null,active=null,queue=[],idle=0,notice='',until=0,frames=0
  let feed=null,visual=null,timeline=visualTimeline()
  const pref='worldaquarium.autoFeedCloseup'
  let temporary=false
  opts.autoFeed=false
  try{opts.autoFeed=localStorage.getItem(pref)==='1'}catch{temporary=true}
  function showFeedOption(){
    feedToggle.textContent='自動進食特寫：'+(opts.autoFeed?'開':'關')+(temporary?'（本次）':'')
    feedToggle.setAttribute?.('aria-pressed',String(opts.autoFeed))
  }
  function setFeedOption(on){
    opts.autoFeed=on
    if(!on&&visual?.source==='auto'&&visual.e.kind==='feeding')visual=null
    try{localStorage.setItem(pref,on?'1':'0');temporary=false}catch{temporary=true}
    showFeedOption()
  }
  if(location.hash==='#feed-on'||location.hash==='#feed-off')opts.autoFeed=location.hash==='#feed-on'
  showFeedOption()
  feedToggle.onclick=()=>setFeedOption(!opts.autoFeed)
  let angle=0,minute=0,phase='',intake=0,drawn=0,fatal=false
  function stop(){
    queue=[];active=null;visual=null;idle=0;marker.hidden=true
  }
  function disconnect(){
    online=false;latest=null;stop();replay.hidden=feedReplay.hidden=true
    feed=null;timeline.clear()
  }
  function play(e,source,elapsed=0){
    tracked=null;zoom=0;until=0
    visual={e,source,elapsed,start:source==='manual'?now():displayMs/1000-elapsed}
  }
  function accept(s,m,mid,nextFeed){
    const v=s.ecology,valid=events(v)
    const same=motion?.epoch===m.epoch
    const continuous=online&&same&&now()-lastSync<5&&s.world_day===state.world_day+1
    if(!same)stop()
    if(!nextFeed||feed?.digest!==nextFeed.digest||s.digest!==state.digest){
      visual=null;timeline.clear()
    }
    feed=nextFeed
    offset=m.now-mid
    displayMs=performance.now()+offset
    if(feed)timeline.update(feed,displayMs)
    if(continuous&&opts.hunts){
      for(const e of valid)if(e.time>=24*state.world_day&&m.hunts[e.event_id])queue.push(e)
      queue=queue.slice(-32)
    }
    tracks=visible(m,v)
    if(tracked&&!tracks.some(b=>b.key===tracked)){
      const id=tracked.slice(0,tracked.lastIndexOf(':')),death=v.deaths[id]
      notice=id+(death&&death.day<=v.day&&!v.actors.some(a=>a.id===id)?' 已死亡 · '+death.cause:' 離開畫面')
      until=now()+4;tracked=null;zoom=0
    }
    motion=m
    state=s;online=true;confirmed=true;lastSync=now();latest=valid.at(-1)
    draw(lastSync,0)
  }
  async function poll(){
    const serial=generation,controller=request=new AbortController()
    const timeout=setTimeout(()=>controller.abort(),2200)
    try{
      const url=new URL(opts.server)
      if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('Invalid URL')
      async function get(path){
        const r=await fetch(url.origin+path,{method:'GET',credentials:'omit',redirect:'error',
          cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal})
        if(!r.ok)throw Error('HTTP '+r.status)
        return r.text()
      }
      const begin=performance.now()
      const raw=await get('/motion'),end=performance.now(),m=JSON.parse(raw)
      if(end-begin>1500)throw Error('slow motion')
      const s=(!online||m.digest!==state.digest||motion?.epoch!==m.epoch||now()-stateSync>4)?
        verify(await get('/state')):state
      let visual=null
      try { visual=verifyVisual(await get('/events/visual'),s,m) } catch { /* events only; keep validated tracks */ }
      if(serial!==generation)return
      if(retired.has(m.epoch))throw Error('old epoch')
      validate(m,s,motion)
      if(motion&&motion.epoch!==m.epoch)retired.add(motion.epoch)
      if(s!==state)stateSync=now()
      accept(s,m,(begin+end)/2,visual)
    }catch{
      if(serial===generation)disconnect()
    }finally{
      clearTimeout(timeout)
      if(serial===generation)timer=setTimeout(poll,950)
    }
  }
  function restart(){
    generation++;request?.abort();clearTimeout(timer);disconnect()
    if(!fatal&&!document.hidden)poll()
  }
  document.addEventListener('visibilitychange',restart)
  window.wallpaperPropertyListener={applyUserProperties(p){
    if(p.fps)opts.fps=clamp(Math.round(Number(p.fps.value))||24,12,60)
    if(p.status)opts.status=!!p.status.value
    if(p.hunts){
      opts.hunts=!!p.hunts.value
      if(!opts.hunts){queue=[];if(active?.source==='auto')active=null;if(visual?.source==='auto'&&visual.e.kind!=='feeding')visual=null}
    }
    if(p.server&&opts.server!==p.server.value){opts.server=p.server.value;motion=null;timeline=visualTimeline();retired.clear();poses=[];tracked=null;confirmed=false;restart()}
  }}
  replay.onclick=()=>{
    if(online&&latest&&!active&&!queue.length){
      tracked=null;visual=null;active={e:latest,start:now(),source:'manual'}
    }
  }
  feedReplay.onclick=()=>{
    if(online&&feed?.feeding&&!active&&!visual)play(feed.feeding,'manual')
  }
  // No overlay or hit target when idle. Reserve the first touch only for reveal.
  const inCorner=e=>e.clientX>=innerWidth*.97-255&&e.clientY>=innerHeight*.96-160
  let hideTimer,firstTouch=false
  function hideControls(){
    clearTimeout(hideTimer);hideTimer=undefined
    document.body.classList?.remove('show-controls')
  }
  function reveal(){
    document.body.classList.add('show-controls')
    clearTimeout(hideTimer)
    hideTimer=setTimeout(hideControls,3000)
  }
  document.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch')return
    if(inCorner(e))reveal()
    else if(hideTimer)hideControls()
  })
  document.addEventListener('pointerdown',e=>{
    firstTouch=e.pointerType==='touch'&&inCorner(e)&&!document.body.classList.contains('show-controls')
    if(firstTouch||e.target.closest?.('button'))reveal()
  },true)
  document.addEventListener('click',e=>{
    if(!firstTouch||!e.isTrusted)return
    firstTouch=false
    e.preventDefault()
    e.stopImmediatePropagation()
  },true)
  document.addEventListener('pointercancel',()=>{firstTouch=false})
  document.addEventListener('pointerleave',e=>{if(e.pointerType!=='touch')hideControls()})
  document.addEventListener('visibilitychange',hideControls)
  window.addEventListener('blur',hideControls)
  canvas.onclick=e=>{
    if(active||visual){stop();return}
    if(tracked){tracked=null;return}
    let best=Infinity
    for(const h of hits){
      const d=Math.hypot(e.clientX-h.x,e.clientY-h.y)
      if(d<=h.radius&&d<best){tracked=h.key;best=d}
    }
  }
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape'){hideControls();tracked=null;stop()}
    if(e.key.toLowerCase()==='s'&&!e.repeat)opts.status=!opts.status
    if(e.key.toLowerCase()==='f'&&!e.repeat)feedReplay.click()
    if(e.key.toLowerCase()==='r'&&!e.repeat)replay.click()
  })
  // Read-only diagnostics; coordinates are CSS pixels in the current frame.
  Object.defineProperty(window,'aquarium',{get:()=>({
    online,frames,displayMs,epoch:motion?.epoch,version:'W2-R2',
    sampleAt:ms=>sample(motion,tracks,ms), first:motion?.first,
    day:state.world_day,digest:state.digest,revision:state.revision,
    minute,water:state.ecology.water,tracked,zoom,fish:poses.length,hits:hits.map(h=>({...h})),
    event:active?.e.event_id,visual:{
      event_id:visual?.e.event_id??'',kind:visual?.e.kind??'',actor_id:visual?.e.actor_id??'',
      species:visual?.e.species??'',cause:visual?.e.cause??'',elapsed:visual?.elapsed??0,source:visual?.source??''
    },visualDigest:feed?.digest??'',latestFeeding:feed?.feeding?.event_id,
    lastDeath:feed?.death&&{...feed.death},source:active?.source,phase,intake,drawn,queued:queue.length,
    latest:latest?.event_id,...opts
  })})
  const fixed=norm([0,.98712,-.16]),base=Math.tan(data.meta.angle/2)
  function draw(t,dt){
    const v=state.ecology,water=v.water,pool=v.pools.window,aspect=innerWidth/innerHeight
    const seconds=(state.elapsed_seconds+t-lastSync)%7200
    minute=Math.floor(seconds/5)
    const dark=ease(5,7,Math.abs(seconds/300-12))
    const litter=clamp(pool.detritus/1800)
    const eco=[clamp(pool.moina/2),clamp(pool.biofilm/360),litter,clamp(.16+.32*litter+.42*water+.09*Math.sin(v.day*.061))]
    if(online){
      const ms=1000*t+offset
      if(ms<motion.first||ms>=motion.first+6250||t-lastSync>3.5)disconnect()
      else {displayMs=ms;poses=sample(motion,tracks,ms)}
    }
    if(active&&t-active.start>=6){active=null;idle=t}
    if(visual){
      visual.elapsed=Math.max(visual.elapsed,(visual.source==='manual'?t:displayMs/1000)-visual.start)
      if(visual.elapsed>=(visual.e.kind==='feeding'?2.5:4))visual=null
    }
    // Consume even while disabled/busy. A skipped or stopped cue never catches up.
    const cue=online&&timeline.due(displayMs)
    if(cue&&(cue.e.kind==='feeding'?opts.autoFeed:opts.hunts)&&!active&&!visual&&(!tracked||cue.e.kind==='natural_death')){
      const elapsed=(displayMs-cue.ms)/1000
      if(elapsed<1&&(cue.e.kind==='natural_death'||!tracked&&!zoom))play(cue.e,'auto',elapsed)
    }
    const target=poses.find(b=>b.key===tracked)
    if(target){
      idle=t
      focus=blend(focus,target.p,zoom===0?1:clamp(dt*6))
    }
    zoom=clamp(zoom+dt*(target?1.42:-1.42))
    if(!active&&!zoom&&queue.length&&t-idle>.65){
      const due=motion.hunts[queue[0].event_id]
      if(due&&displayMs>=due)active={e:queue.shift(),start:Math.max(idle,(due-offset)/1000),source:'auto'}
      else if(!due)queue.shift()
    }
    if(active)visual=null
    const feeding=visual?.e.kind==='feeding'
    const u=ease(0,1,zoom)
    let tilt=fixed,fov=mix(Math.max(base,.20*aspect),Math.max(.45,.23*aspect),u)
    // Offset above and behind the subject so the selected body stays in frame.
    let eye=blend(data.meta.eye,add(focus,fixed,-Math.max(3.2,(target?.size||1)*2.2)),u)
    let time=(displayMs%3600000)/1000,hunt=null,light=dark
    hits=[]
    if(active||feeding){
      if(active){time=Math.max(0,t-active.start);hunt=huntFrame(active.e,time)}
      else time=visual.elapsed
      eye=[0,-10,3.8];tilt=[0,1,0];fov=Math.max(.78,aspect*.27);light=Math.min(.46,dark)
    }else{
      for(const b of poses){
        const [x,y,z]=add(b.p,eye,-1),depth=y*tilt[1]+z*tilt[2],scale=innerWidth/(2*fov*depth)
        if(depth>1)hits.push({id:b.id,key:b.key,species:b.species,x:innerWidth/2+x*scale,
          y:innerHeight/2-(-y*tilt[2]+z*tilt[1])*scale,radius:Math.max(10,b.size*scale*.39)})
      }
    }
    const current=feeding?[{species:visual.e.species,p:[-.65,-6.6,3.8],size:1.6,dir:[1,0,0],phase:0}]:hunt?.poses||poses
    render({time,eye,fov,tilt,water,dark:light,eco,poses:current,hunt,feeding})
    phase=hunt?.phase||'';intake=hunt?.intake||0;drawn=current.length;frames++
    replay.hidden=!online||!latest||!!active||!!queue.length
    feedReplay.hidden=!online||!feed?.feeding||!!active||!!visual
    const deathText=e=>e.species+' · '+e.actor_id+' 死亡 · '+e.cause
    marker.hidden=visual?.e.kind!=='natural_death'
    if(!marker.hidden){
      marker.textContent=deathText(visual.e)
      marker.style.opacity=clamp((4-visual.elapsed)/2)
    }
    const lines=[]
    if(!online)lines.push(confirmed?'離線 · 魚位已凍結':'等待伺服器魚位')
    const two=x=>String(x).padStart(2,'0')
    if(!online||opts.status)lines.push((online?'W2 已同步 · ':'')+'第 '+v.day+' 日 · '+two(Math.floor(minute/60))+':'+two(minute%60)+' · 水位 '+Math.round(water*100)+'% · '+poses.length+' 尾')
    if(opts.status&&feed?.death)lines.push('最近自然死亡 · '+deathText(feed.death))
    if(active)lines.push('捕食重現 · '+active.e.pred_id+' → '+active.e.prey_id+' · '+phase)
    else if(feeding)lines.push('覓食重演 · '+visual.e.species+' · '+visual.e.actor_id+' · Esc 停止')
    else if(target)lines.push('跟隨 '+target.id+' · 點擊回全景')
    else if(t<until)lines.push(notice)
    const value=lines.join('\n')
    if(label.textContent!==value)label.textContent=value
  }
  function fail(error){
    fatal=true;restart()
    label.textContent='WebGL2 停止 · '+error.message
    console.error(error)
  }
  canvas.addEventListener('webglcontextlost',()=>fail(Error('繪圖環境遺失，請重新載入')))
  let previous=now(),next=previous
  function frame(){
    if(fatal)return
    const t=now()
    if(t>=next&&!document.hidden){
      try{draw(t,clamp(t-previous,0,.12))}catch(error){fail(error);return}
      previous=t;next=Math.max(t,next+1/opts.fps)
    }
    requestAnimationFrame(frame)
  }
  frame()
  restart()
}
try{start()}catch(error){
  label.textContent='無法啟動 WebGL2 · '+error.message
  console.error(error)
}
