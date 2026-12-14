import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {createHash} from 'node:crypto'
import {verifiedAudit} from '../releaseaudit/index.mjs'
import {planHold} from './index.mjs'

const base=resolve(process.argv[2])
const audit=join(base,'releaseaudit',process.argv[3])
const out=mkdtempSync(join(base,'holdfit','check-'))
const file=name=>readFileSync(join(audit,name+'.json'))
const trusted=JSON.parse(file('binding'))
for(const id of [0,1]) {
  const label=id+'.retreat'
  const evidence=file(label+'.evidence'), payload=JSON.parse(evidence)
  const copy=createHash('sha256').update(readFileSync(join(base,'retreat/world-1opy8km6',id+'.directorpack'))).digest('hex')
  const report=await verifiedAudit(trusted[label],copy,evidence,file(label+'.intervals'))
  if(report.issues.some(issue=>issue!=='holdGap'))throw Error('原片还有其他问题')
  const states=readFileSync(join(base,'retreat/world-1opy8km6',id+'.states.json'))
  if(createHash('sha256').update(states).digest('hex')!==payload.states)throw Error('道具原轨迹已改变')
  const positions=JSON.parse(states).states.map(({row:{position:{x,y,z}}})=>[-x,y,z])
  const plan=planHold(payload,{positions})
  writeFileSync(join(out,id+'.plan.json'),JSON.stringify(plan),{flag:'wx'})
}
console.log(out)
