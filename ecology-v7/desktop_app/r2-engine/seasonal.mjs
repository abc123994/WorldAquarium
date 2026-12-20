import {River,level,spec} from './model.mjs'
import {report} from './replay.mjs'
const seed=Number(process.argv[2]??42),limit=Number(process.argv[3]??8760),mode=process.argv[4]??'SC-O'
if(!Number.isSafeInteger(seed)||!Number.isSafeInteger(limit)||limit<1)throw Error('invalid seed or hour limit')
const window=new Set([1,10,90,35*24,120*24,215*24,275*24,340*24,365*24,limit])
const r=new River(seed,mode)
for(let i=0;i<limit;i++){
 r.step()
 if(window.has(r.t)){
  const h=level(r.t),V=72*(.35+h+.70+h+Math.max(0,h-.20)+1.10+h)
  if(Math.abs(r.totals().L[4]-V)>1e-8)throw Error('seasonal volume mismatch at '+r.t)
  console.log(JSON.stringify({step:r.t,h,wetC:r.v('C')>0,splitB:r.v('B2')>0,fish:r.f.size,maxResidual:Math.max(...Object.values(r.maxErr).flat())}))
 }
}
console.log(JSON.stringify({spec,report:report(r)}))
