/** Additional detached probes. Neither the navigation in the exchange
 * nor the saved level is modified. The 35° profile is a playtest choice. */
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import {readWorld,compile,buildNavigation,replayWalk,doorPoint,worldXZ,dist} from '../dist/sdk/index.js'
const folder=process.argv[2]
const trace=JSON.parse(await readFile(join(folder,'trace.json')))
const results=[]
for(const stage of ['before','after']){
  const files=unzipSync(await readFile(join(folder,stage+'-exchange.zip')))
  const world=readWorld(JSON.parse(strFromU8(files['world.json']))),site=compile(world)
  const road=site.ground.decks.find(r=>r.node.id===trace.id)
  for(const b of site.objects.filter(b=>b.body.kind==='building'&&b.body.entry!=='closed')){
    const door=doorPoint(b,'front'),t=road.curve.nearest(door).t,roadCenter=road.curve.at(t).point
    const inside=worldXZ(b,[0,0]),y=site.ground.roadHeight(road,t)
    const report={stage,id:b.id,name:b.name,roadCenter,inside,door,distanceToDoor:dist(roadCenter,door),roadY:y,
      insideY:site.ground.floor(inside),routes:[]}
    report.dropToFloor=report.roadY-report.insideY
    const input={worldId:world.id,markers:[{id:'A',at:roadCenter},{id:'B',at:inside}],
      links:[{id:'threshold',from:'A',to:'B',twoWay:true}]}
    for(const slope of [90,35]){
      const rules={mode:'links',slope}
      const g=buildNavigation(site,input,rules)
      const examine=(a,b)=>{
        const r=g.route(a,b)
        if(!r)return null
        const walk=replayWalk(site,r,rules)
        return {length:r.length,points:r.points.length,maxError:walk.maxError}
      }
      report.routes.push({slope,forward:examine('A','B'),backward:examine('B','A'),rejected:g.rejections.slice(0,2)})
    }
    results.push(report)
    console.log(stage,b.name,'height difference',report.dropToFloor,'direct',report.routes.map(r=>
      [r.slope,r.forward?.maxError,r.backward?.maxError,r.rejected[0]?.reason]))
  }
}
await writeFile(join(folder,'entrances.json'),JSON.stringify(results,null,2))
