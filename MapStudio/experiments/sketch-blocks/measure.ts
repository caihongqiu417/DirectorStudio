import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {strFromU8,unzipSync} from 'fflate'
import {Group,Mesh,Raycaster,Vector3} from 'three'
import {Palette,TextureBank} from '../../renderer/kit.js'
import {primitive} from '../../renderer/routes.js'
import {inspectAssembly} from '../../sdk/assembly-query.js'
import {deg} from '../../sdk/geometry.js'
import {Desk,testDoor} from './blocks.js'

// Recreate the same Three.js geometry from the confirmed archive. Starting
// at the air inside each opening, shoot at BOTH jambs and the lintel.
const records=[]
for(const file of ['original','grown','beside','extended-pair','repaired','gable','flat']){
  const zip=unzipSync(readFileSync(join(process.argv[2],file+'.zaojing')))
  const world=JSON.parse(strFromU8(zip['world.json']))
  const desk=new Desk(world,JSON.parse(strFromU8(zip['assemblies.json'])))
  const site=desk.original.site,root=new Group()
  const pal=new Palette(world,new TextureBank())
  for(const n of site.objects){
    if(n.body.kind!=='shape')continue
    const m=primitive(n.body,pal)
    m.position.fromArray(n.position)
    m.scale.fromArray(n.scale)
    m.rotation.set(n.rotation[0]*deg,n.rotation[1]*deg,n.rotation[2]*deg,'YXZ')
    root.add(m)
  }
  root.updateMatrixWorld()
  for(const recipe of desk.book.recipes){
    const assembly=inspectAssembly(site,recipe)
    for(const p of assembly.passages){
      const [x,z]=p.point
      const axis=new Vector3(-p.normal[1],0,p.normal[0])
      const normal=new Vector3(p.normal[0],0,p.normal[1])
      const origin=new Vector3(x,p.sill+1,z)
      const hit=(v:Vector3)=>new Raycaster(origin,v).intersectObject(root,true)[0]?.distance??Infinity
      const width=hit(axis)+hit(axis.clone().negate()),height=hit(new Vector3(0,1,0))+1
      const front=hit(normal),back=hit(normal.clone().negate())
      const route=testDoor(site,{...p,run:1+recipe.parameters.thickness/2})
      const record={file,id:recipe.id,edge:p.edge,at:p.point,width,height,requested:[p.width,p.height],
        forward:Math.min(1,front),backward:Math.min(1,back),samples:route.samples,errors:route.errors}
      records.push(record)
      assert(Math.abs(width-p.width)<.0001&&Math.abs(height-p.height)<.0001)
      assert(front>1&&back>1&&route.pass)
    }
  }
  root.traverse(o=>{if(o instanceof Mesh)o.geometry.dispose()})
  pal.dispose()
}
assert(records.length>=8)
console.log(JSON.stringify(records,null,2))
