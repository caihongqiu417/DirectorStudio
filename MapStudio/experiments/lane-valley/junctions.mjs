// Numeric check of real road triangles at approach points. No renderer
// changes or depth offsets. A material substitute needs no DOM or GPU.
import { readFileSync,writeFileSync,existsSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync,strFromU8 } from 'fflate'
import * as T from 'three'
import { readWorld,compile } from '../../sdk/index.ts'
import { ribbon } from '../../renderer/routes.ts'
import assert from 'node:assert/strict'

const out=process.env.LANE_OUT
const probes={
  scene:[[38.88,.4],[25.05,.45],[14.08,23.6]],
  yard:[[-.5,-12.7],[.5,12.7]]
}
const results=[]
const mat=new T.MeshBasicMaterial({side:T.DoubleSide})
for(const [name,sites] of Object.entries(probes)){
  for(const folder of [name+'-prior','.']){
    const file=join(out,folder,name+'.zaojing')
    if(!existsSync(file)&&folder!=='.')continue
    const world=readWorld(JSON.parse(strFromU8(unzipSync(readFileSync(file))['world.json'])))
    const {ground}=compile(world)
    const surfaces=ground.decks.filter(d=>d.route.use==='road').map(d=>{
      const mesh=ribbon(ground,d,{finish:()=>mat})
      mesh.updateMatrixWorld(true)
      return [d.node.id,mesh]
    })
    for(const [x,z] of sites){
      const ray=new T.Raycaster(new T.Vector3(x,100,z),new T.Vector3(0,-1,0))
      const hits=surfaces.flatMap(([id,mesh])=>{
        const hit=ray.intersectObject(mesh,true)[0]
        return hit?[{id,face:hit.faceIndex,y:hit.point.y}]:[]
      }).sort((a,b)=>b.y-a.y)
      const separation=hits.length>1?hits[0].y-hits[1].y:null
      const floor=ground.floor([x,z])
      results.push({name,folder,x,z,hits,separation,floor})
      console.log(name,folder,x,z,hits.map(h=>h.id),separation)
      if(folder==='.'){
        assert.ok(separation>=.019,'交叉路面仍然重合')
        assert.ok(Math.abs(floor-hits[0].y)<.005,'可见表面与落脚面不一致')
      }
    }
    for(const [,mesh] of surfaces)mesh.traverse(n=>n.geometry?.dispose())
  }
}
mat.dispose()
writeFileSync(join(out,'junctions.json'),JSON.stringify(results,null,2))
