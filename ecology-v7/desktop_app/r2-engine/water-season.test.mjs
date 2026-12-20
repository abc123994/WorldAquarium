import {test} from 'node:test'
import assert from 'node:assert/strict'
import {River,vec,bio,level} from './model.mjs'
import {report} from './replay.mjs'

const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`)
function calendarEdge(threshold,rise){
 for(let i=1;i<8760;i++)if(rise?level(i-1)<=threshold&&level(i)>threshold:level(i-1)>threshold&&level(i)<=threshold)return i
 throw Error('threshold not crossed')
}
function prepare(i){
 // Deliberately seed only the local observation window just before the
 // tested edge. This is an isolated transition, not a long-run result.
 const r=new River(42,'SC-L0')
 r.f.clear();r.t=i-2
 r.begin();r.water();r.check()
 r.t=i-1
 return r
}

test('water seasons: C starts wet with physical incoming CNP, drains and leaves bed pools behind',()=>{
 const up=calendarEdge(.2,true),down=calendarEdge(.2,false)
 const r=prepare(up), logs=[]
 r.sink=e=>logs.push(e)
 r.step()
 assert.ok(r.v('C')>0)
 const records=logs.filter(x=>x.kind==='WaterStep')
 assert.ok(records.some(x=>x.edge==='P>C'&&x.water_phase==='riseP'))
 assert.ok(records.every(x=>!(x.edge.includes('C')&&x.water_phase==='base')))
 near(r.v('C'),72*(level(up)-.2))
 const z=prepare(down)
 z.p.C.sed=bio('sed',.3);z.p.C.CA=bio('CA',.8)
 z.run(10)
 assert.equal(z.v('C'),0);near(z.x('C','drySed'),.3);assert.ok(z.x('C','dry')>=.8)
 for(const x of [r,z])assert.ok(Math.max(...Object.values(report(x).maxResidual).flat())<1e-6)
})
test('water seasons: B forms and later merges layers without resetting measured oxygen',()=>{
 const up=calendarEdge(.3,true),down=calendarEdge(.3,false)
 const r=prepare(up)
 r.p.B.DO=vec(0,0,0,360)
 r.begin();r.water();r.check()
 assert.ok(r.v('B2')>0)
 near(r.v('B')/(r.v('B')+r.v('B2')),.6)
 const z=prepare(down)
 assert.ok(z.v('B2')>0)
 z.p.B.DO=vec(0,0,0,210);z.p.B2.DO=vec(0,0,0,100)
 z.begin();z.water();z.check()
 assert.equal(z.v('B2'),0)
 const row=z.last
 near(row.totals.B[3],310+row.net.B[3]+row.net.B2[3])
 assert.ok(Math.max(...Object.values(z.maxErr).flat())<1e-6)
})
test('Saturation reduced by habitat loss does not cull existing fish',()=>{
 const r=new River()
 r.p.A.GR=vec();r.p.A.FL=vec()
 const count=r.capacity().N.ROOT
 assert.ok(count>r.capacity().K.ROOT)
 r.t=6;r.u=()=>0
 const res=r.admit([{id:'at-cap',gate:'G-D',s:'CH',c:'P',q:1,p:.1,stage:'A'}])
 assert.deepEqual(res,[0]);assert.equal(r.capacity().N.ROOT,count)
})
test('invalid water balance rejects before moving stock',()=>{
 const r=new River(),a=r.p.A.W
 a[4]=a[4]-.1
 const before=structuredClone(r.p)
 assert.throws(()=>r.water(),/prior water balance/)
 assert.deepEqual(r.p,before)
})
