import {summarize} from './audit.mjs'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
for(const dir of process.argv.slice(2)){
  const report=summarize(dir,process.env.OPENED_FROM)
  writeFileSync(join(dir,'audit.json'),JSON.stringify(report,null,2))
  console.log(dir,report.complete,report.rounds.map(r=>[r.models.length,r.preview,r.secondsToResult]))
  const checks=report.comparisons
  console.log(Object.fromEntries(Object.entries(checks).map(([k,v])=>[k,v?.equal])),checks.edit?.diff)
  for(const key of ['r1','r3']){
    const snap=report.status[key]
    if(!snap)continue
    console.log(key,snap.expanded,snap.nodes.slice(0,12).map(n=>[n.name,n.body.kind,n.body.asset??n.body.use??n.body.assets,n.position]),snap.route.roads.map(r=>[r.length,r.width,r.seam,r.allDirections]))
  }
}
