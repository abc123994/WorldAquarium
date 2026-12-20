import {test} from 'node:test'
import assert from 'node:assert/strict'
import {River,swimChance,vec,source} from './model.mjs'
const hm=(id='hm')=>({id,gate:'G-D',s:'HM',c:'P',q:1,p:.1,stage:'A'})
const closeTo=(x,y)=>assert.ok(Math.abs(x-y)<1e-9,`${x} != ${y}`)

test('H0: opening is precisely the four-cell river window',()=>{
 const r=new River(), {K,N,V,root}=r.capacity()
 closeTo(root,43.2);closeTo(V,154.8);closeTo(r.v('A')+r.v('B'),75.6)
 assert.deepEqual(Object.keys(K).slice(0,6).map(k=>K[k]),[36,12,9,9,5,172])
 assert.deepEqual(Object.keys(K).slice(0,6).map(k=>N[k]),[32,9,7,8,4,0])
 assert.equal(r.f.size,60)
})
test('H0: one draw, strictly below DO-adjusted chance; food and camera not consulted',()=>{
 for(const [DO,u,n] of [[2,.06,1],[1,.06,1],[0,.06,0],[0,.04,1],[0,.05,0],[1.99,.09974,1],[1.99,.09976,0]])for(const food of [true,false]){
  const r=new River();r.t=6
  if(!food)for(const l of ['P','P2'])for(const k of Object.keys(r.p[l]))if(!['W','DO'].includes(k))delete r.p[l][k]
  r.camera=food?'A':'P';r.p.P.DO=vec(0,0,0,DO*r.v('P'))
  let draws=0
  r.u=(_id,k)=>{if(k==='entry')draws++;return u}
  assert.deepEqual(r.admit([hm()]),[n]);assert.equal(draws,1)
 }
 closeTo(swimChance(.1,1.99),.09975)
})
test('H0: same-hour admissions debit evolving gap; replay cannot add any matter',()=>{
 const rows=[],r=new River(42,'SC-O',e=>rows.push(e));r.t=6;r.u=()=>0
 assert.deepEqual(r.admit([hm('b'),hm('a')]),[1,0]);assert.deepEqual(r.admit([hm('a'),hm('b')]),[0,0])
 assert.equal(r.capacity().N.HUNT,5)
 assert.equal(rows.filter(e=>e.kind==='immigration'&&e.source===source).length,1)
})
