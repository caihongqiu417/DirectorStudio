import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {clearance,signature} from './index.mjs'
import {observe} from './observe.mjs'

const [source,out]=process.argv.slice(2)
const take=JSON.parse(await readFile(source,'utf8'))
const {actor:id,crate:boxId}=take.metadata.port.extras
await mkdir(out,{recursive:true})
const path=await mkdtemp(join(out,'compare-'))
console.log(path)
const sha=await signature(take)
const settings={
  original:{},drive:{footRate:480},bed:{cell:.19},sole:{footRate:800,toeMM:.3},
  faster:{cell:.19,footRate:800},fitted:{cell:.19,footRate:800,toeMM:.3},
  finer:{cell:.18,footRate:800,toeMM:.3},coarser:{cell:.20,footRate:800,toeMM:.3}
}
for(const [name,options] of Object.entries(settings)){
  const v=name==='original'?take:(await clearance(take,{signature:sha,id,...options})).project
  const {raw,steps,stats,measured}=await observe(v,{id,boxId})
  const pressure=steps.filter(s=>s.hits.length)
  const bed=v.metadata.grade.bedId
  const edge=s=>s.support.filter(p=>p.id===bed&&Math.abs(p.normal[1])<.5)
  const walls=pressure.filter(s=>edge(s).length).map(s=>({t:s.t,edges:edge(s)}))
  const trace=pressure.flatMap(s=>s.hits.filter(h=>h.target!==undefined).map(h=>({t:s.t,...h})))
  const result={name,source:sha,options,project:raw.source,proof:await signature(raw),
    stats,peak:trace.reduce((a,b)=>!a||a.target>b.target?b:a,null),
    frame:measured.stats,walls,trace}
  await writeFile(join(path,name+'.json'),JSON.stringify(result),{flag:'wx'})
  console.log(name,stats.best,stats.footPeak.toFixed(3),result.frame.travel.toFixed(2),walls.length)
}
