/** Summarise the four matched trials, preserving failed cases. The text
 * baseline has no image to identify the reflected half of each pair. */
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {compile,horizontal,dist,Curve} from '../sdk/index.ts'

const root=process.env.MAP_REPORTS||join(tmpdir(),'Zaojing-dev','reports')
const dir=join(root,process.env.STUDY||'study')
const modes=(process.env.MODES||'text7,joint2,split2,split7').split(',')
const mean=ns=>ns.length?ns.reduce((sum,n)=>sum+n,0)/ns.length:null
function observationErrors(r){
  const raw=r.observations?.[0]??r.observation
  if(!raw)return
  const observed=JSON.parse(raw)
  const regions=observed.regions?.map(o=>o.at)??observed.landmarks.map(o=>[o.x,o.y])
  // Optimistic geometry-only matching with no semantic labels, never used
  // during planning. Record extra detections and missing polylines explicitly.
  let best,road
  for(const [i,p] of regions.entries())for(const [j,q] of regions.entries())if(i!==j){
    const house=dist(p,r.goal.house),tree=dist(q,r.goal.tree)
    if(!best||house+tree<best.house+best.tree)best={house,tree}
  }
  if(observed.lines?.length===1){
    const points=observed.lines[0].points
    if(points.some(p=>dist(p,points[0])>1e-5)){
      const target=new Curve(r.goal.road),line=new Curve(points)
      const to=(a,b)=>mean(Array.from({length:51},(_,i)=>b.nearest(a.at(i/50).point).distance))
      road=(to(line,target)+to(target,line))/2
    }
  }
  return {regionCount:regions.length,lineCount:observed.lines?.length??0,...best,road}
}
const rows=[]
for(const mode of modes){
  const results=await Promise.all([0,1,2,3].map(async i=>JSON.parse(await readFile(join(dir,mode+'-'+i+'.json'),'utf8'))))
  const previews=results.filter(r=>r.metric)
  const complete=previews.filter(r=>r.metric.avg!==null)
  const points=results.map(r=>{
    if(!r.world)return
    const site=compile(r.world)
    const home=site.objects.filter(n=>n.body.kind==='building')
    const tree=site.objects.filter(n=>n.body.kind==='prop'&&site.library.get(n.body.asset)?.category==='树木')
    if(home.length!==1||tree.length!==1)return
    return {house:horizontal(home[0].position),tree:horizontal(tree[0].position)}
  })
  const mirrored=[0,1].map(axis=>{
    const pair=[2*axis,2*axis+1]
    if(!pair.every(i=>points[i]))return null
    return pair.every(i=>['house','tree'].every(k=>
      Math.sign(points[i][k][axis])===Math.sign(results[i].goal[k][axis]-50)))
  })
  const latency={cold:[],warm:[],failed:[]}
  for(const r of results)latency[r.error?'failed':r.calls.some(c=>c.timing.mode==='cold')?'cold':'warm'].push(r.elapsedSec)
  const metrics=Object.fromEntries(['house','tree','givenToTarget','targetToGiven','road','avg'].map(k=>[k,mean(complete.map(r=>r.metric[k]))]))
  rows.push({mode,trials:results.length,previews:previews.length,complete:complete.length,
    pass:previews.filter(r=>r.metric.pass).length,mirrored,
    ...metrics,coldSec:mean(latency.cold),warmSec:mean(latency.warm),failedSec:mean(latency.failed),
    peakDeviceMiB:Math.max(...results.map(r=>r.deviceUsedMiB))||null,latency,
    cases:results.map((r,i)=>({case:i,observationErrors:observationErrors(r),positions:points[i],counts:r.metric?.counts,omitted:r.metric?.omitted,compliance:r.metric?.compliance,error:r.error}))})
}
console.table(rows.map(({latency,cases,...other})=>other))
await writeFile(join(dir,'summary.json'),JSON.stringify(rows,null,2))
