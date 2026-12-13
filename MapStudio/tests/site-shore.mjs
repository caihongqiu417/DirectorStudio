/** Audit the saved downloads after reopening. Derive the compass position and
 * warehouse access from world geometry, not from the model's summary. */
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {strFromU8,unzipSync} from 'fflate'
import {compile,readWorld} from '../dist/sdk/index.js'
import {reports} from './driver.mjs'

const data=[]
for(const run of process.argv.slice(2)){
  if(!/^[\w-]+$/.test(run))throw Error('批次名称错误')
  const dir=join(reports,run)
  const [r]=JSON.parse(await readFile(join(dir,'report.json'),'utf8')).filter(x=>x.id==='port')
  if(!r.checks.reopened){
    data.push({run,error:r.error})
    continue
  }
  const open=async stage=>{
    const file=unzipSync(await readFile(join(dir,'port',stage+'.zaojing')))
    return compile(readWorld(JSON.parse(strFromU8(file['world.json']))))
  }
  function measure(scene){
    const {world,objects,ground}=scene
    const roads=[...ground.roads.values()].filter(road=>road.route.use==='road')
    const b=objects.filter(o=>o.body.kind==='building')
    if(roads.length!==1)return {count:roads.length}
    const road=roads[0],pts=road.curve.points
    const from=pts[0],to=pts.at(-1)
    const western=Math.max(...pts.map(p=>p[0]+road.width/2))<=0
    const southbound=from[1]<0&&to[1]>0&&pts.every((p,i)=>!i||p[1]>=pts[i-1][1])
    const buildings=b.map(o=>{
      const [x,,z]=o.position
      const linked=world.nodes.find(n=>n.id===o.id)?.anchor?.path===road.node.id
      return {name:o.name,roof:o.body.roof,x,z,linked,centerToRoadMeters:road.curve.nearest([x,z]).distance}
    })
    const {season,hour,wet}=world.sky
    return {from,to,width:road.width,length:road.curve.length,surface:road.route.surface,western,southbound,
      buildings,season,hour,wet,expected:western&&southbound&&buildings.length===2&&
        buildings.every(o=>o.roof==='flat')&&road.route.surface==='asphalt'&&season==='spring'&&hour===16&&wet>0}
  }
  data.push({run,checks:r.checks,add:measure(await open('add')),reopened:measure(await open('reopened'))})
}
for(const {run,error,reopened:v} of data)console.log(run,error||JSON.stringify(v))
await writeFile(join(reports,'海岸复测.json'),JSON.stringify(data,null,2))
