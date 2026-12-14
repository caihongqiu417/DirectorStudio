// Compare local toe steering and a fixed displacement against the timing
// candidate. Each pass uses the physical box, including its full rotation.
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {createTake} from '../../../index.mjs'
import {dist} from '../../../actors/math.mjs'
import {audit} from '../drive/audit.mjs'
import {steps,footPath} from './path.mjs'
import {optionsFor,clearance} from './index.mjs'

const [dir,run]=process.argv.slice(2)
const read=async f=>JSON.parse(await readFile(f,'utf8'))
const summary=await read(join(run,'report.json'))
assert.ok(summary.verified)
const out=await mkdtemp(join(run,'trials-'))
console.log(out)
const results=[]
for(const {index,name,proposed,before} of summary.routes){
  if(!proposed)continue
  const source=await read(join(dir,name+'.take.json'))
  const [opts]=optionsFor(source)
  const timeline=createTake(source)
  const boxes=[]
  try{
    for(let tick=0;tick<timeline.length;tick++){
      const f=timeline.at(tick)
      boxes.push(f.bodies.find(p=>p.id===opts.boxId).proxies[0])
    }
  }finally{timeline.dispose()}
  const events=steps(source,opts,boxes)
  for(const settings of [{turn:1},{move:1}]){
    const {project,edits}=footPath(source,opts,events,settings)
    const geometry=clearance(source,project,opts,edits)
    const {result,rows}=audit(project,{reverse:false})
    const pathMM=Math.max(...rows.map((r,i)=>dist(r.center,boxes[i].position)*1000))
    console.log(index,settings,result.targetSole.value,result.targetShin.value,pathMM)
    results.push({index,events,settings,geometry,result,pathMM,prior:before.digest})
  }
}
await writeFile(join(out,'report.json'),JSON.stringify({results,verified:true}))
