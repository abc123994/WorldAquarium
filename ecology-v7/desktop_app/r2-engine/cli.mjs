import {River} from './model.mjs'
import {save,verifyFile,report} from './replay.mjs'

const [command,...args]=process.argv.slice(2)
try {
 if(command==='run'){
  const [duration='90',mode='SC-O',num='42',journal]=args,hours=Number(duration),seed=Number(num)
  if(!Number.isSafeInteger(hours)||hours<0||!Number.isSafeInteger(seed))throw Error('hours/seed must be safe integers; hours must be nonnegative')
  const summary=journal?await save(journal,{hours,mode,seed}):report(new River(seed,mode).run(hours))
  console.log(JSON.stringify(summary,null,2))
 }else if(command==='replay'&&args.length===1){
  const {uniqueEvents,report}=await verifyFile(args[0])
  console.log(JSON.stringify({verified:true,uniqueEvents,report},null,2))
 }else throw Error('usage: node cli.mjs run [hours] [SC-O|SC-R|SC-L0] [seed] [new-journal.jsonl] | replay journal.jsonl')
}catch(e){console.error(e.message);process.exitCode=1}
