import fs from 'node:fs'
import path from 'node:path'
import {build} from 'esbuild'
import {verify,codes} from './protocol.mjs'
const dir=process.env.ASSETS||'../ecology-v7/wallpaper/.build/World Aquarium Wallpaper.app/Contents/Resources'
const server=new URL(process.env.SERVER).origin
const response=await fetch(new URL('/state',process.env.SNAPSHOT_SERVER||server),{redirect:'error',credentials:'omit'})
if(!response.ok) throw Error('GET /state: '+response.status)
const state=verify(await response.text())
if (state.world_day !== 0 || state.revision !== 0 || state.events.length)
  throw Error('Public packages require a fresh world')
state.elapsed_seconds=0
state.day_anchor_utc=0
delete state.events
const read=n=>fs.readFileSync(path.join(dir,'river.'+n))
const meta=JSON.parse(read('json'))
if(meta.species.join()!==codes.join() || read('clearance').length!==193*113*81*4 || meta.variants!==11 || read('vtx').length!==40*meta.vertices || read('idx').length!==4*(meta.bank+11*meta.fish)) throw Error('Mesh format')
const metal=fs.readFileSync('../ecology-v7/wallpaper/River.metal','utf8')
const part=(from,to)=>metal.slice(metal.indexOf(from),to?metal.indexOf(to):undefined)
const gl=s=>s.replace(/float([234])/g,'vec$1').replace(/\.([0-9]+)f\b/g,'.$1')
.replace(/\bpatch\b/g,'patchNoise').replace(/\bnoise\b/g,'noise2d')
.replace(/\bs\./g,'u_').replace(/\b(a|o)\.(p|n|c|group|skin)\b/g,'v_$2')
.replace(/\brsqrt\b/g,'inversesqrt').replace(/\b(g|v_group)(==|>=)(\d+)\b(?!\.)/g,'$1$2$3.')
.replace(/discard_fragment\(\)/g,'discard')
const common=`#version 300 es
precision highp float;
precision highp int;
uniform vec4 u_clock,u_pulse,u_eye,u_right,u_up,u_forward,u_viewport,u_ecology;
float saturate(float x){return clamp(x,0.,1.);}
`
const vary=q=>`${q} vec3 v_p,v_n,v_c;
${q} vec2 v_skin;
flat ${q} float v_group;
`
const vs=common+vary('out')+`
layout(location=0) in vec3 pos;
layout(location=1) in vec3 norm;
layout(location=2) in vec3 color;
layout(location=3) in float groupId;
uniform vec4 loc,dir;
void main(){
int id=gl_VertexID;
`+gl(part('o.skin=float2','// Staggered')
.replace('Vertex a=v[id];','').replace('p=a.p, n=a.n, c=a.c','p=pos, n=norm, c=color')
.replace('float g=a.group','float g=groupId').replace('Pose b=poses[instance];','')
.replaceAll('b.direction','dir').replaceAll('b.xyzSize','loc')
.replaceAll('o.clip','gl_Position').replaceAll('return o;','return;')
.replaceAll('o.group=-1;', 'o.group=-1.;').replaceAll('float4(0,0,-1,1)','float4(2,2,2,1)')
.replace('(z-1.)*1.015','(z-1.)*2.03-z'))
const frag=common+vary('in')+'out vec4 result;\n'+gl(part('float hash','vertex Out')+
part('float3 fishLight','fragment float4').replace('Out a,','')+
'void main(){\n'+part('float t=s.clock.x;\n    float2 uv=')
.replace('a.clip.x','gl_FragCoord.x').replace('1.-a.clip.y*s.viewport.y','gl_FragCoord.y*s.viewport.y-1.')
.replace(/    if\(s.pulse.w == -99.*\n/,'').replace('fishLight(a,n,view)','fishLight(n,view)')
.replace('return float4(col/(.86+col),1.);','result=vec4(pow(col/(.86+col),vec3(.454545)),1.);'))
const js=(await build({entryPoints:['wallpaper.mjs'],bundle:true,write:false,target:'es2020',minify:true})).outputFiles[0].text
const data={server,meta,state,vs,frag}
for(const key of ['vtx','idx'])data[key]=read(key).toString('base64')
const page=`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>World Aquarium</title>
<style>body{margin:0;background:#092325;color:#ffecc3;overflow:hidden;font:13px system-ui}canvas{display:block;width:100vw;height:100vh}body:not(.show-controls) button{visibility:hidden;pointer-events:none}button{position:fixed;right:3%;bottom:4%;background:#08272ab3;color:#f2e7c8;border:1px solid #f2e7c854;border-radius:2em;padding:.6em 1em;opacity:.6;cursor:pointer}button:hover,button:focus{opacity:1}aside{white-space:pre-line;line-height:1.7;position:fixed;bottom:4%;left:3%;text-shadow:0 1px 4px #001;letter-spacing:.08em;pointer-events:none}</style>
<canvas></canvas><aside></aside><script id="assets" type="application/json">${JSON.stringify(data).replaceAll('<','\\u003c')}</script><script>${js}</script></html>`
const target=process.env.OUTPUT||'dist'
fs.mkdirSync(target,{recursive:true})
fs.writeFileSync(path.join(target,'index.html'),page)
const properties={server:{text:'世界服務 URL',type:'textinput',value:server,order:0},fps:{text:'FPS',type:'slider',value:24,min:12,max:60,order:1},status:{text:'顯示時間和連線狀態',type:'bool',value:false,order:2},hunts:{text:'自動播放捕食',type:'bool',value:true,order:3}}
fs.writeFileSync(path.join(target,'project.json'),JSON.stringify({title:'World Aquarium · S2',type:'web',file:'index.html',general:{properties}},null,2))
console.log(page.length,meta.species,state.world_day)
