/** Audit the published meshes used in this playtest without loading any
 * textures or altering the editor. Check all selectable variants. */
import {Box3,Vector3,Matrix4,Quaternion} from 'three'
import {library} from '../dist/sdk/library.js'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const load=path=>readFile(new URL('../data/'+path,import.meta.url))
export async function dimensions(id){
  const item=library.find(i=>i.id===id),path='models/'+id+'.glb'
  const proof=JSON.parse(await load('credits.json')).find(c=>c.id===id&&c.kind==='models')
  assert.equal(proof.license,'CC0-1.0')
  const raw=await load(path)
  assert.equal(createHash('sha256').update(raw).digest('hex'),proof.sha256[path])
  const length=raw.readUInt32LE(12),glb=JSON.parse(raw.subarray(20,20+length)),bin=raw.subarray(28+length)
  const variants=item.variants??[glb.scenes[glb.scene||0].nodes]
  const sizes=variants.map(nodes=>{
    const bounds=new Box3(),p=new Vector3()
    function inspect(i,parent){
      const node=glb.nodes[i],matrix=node.matrix?new Matrix4().fromArray(node.matrix):new Matrix4().compose(
        new Vector3(...(node.translation||[])),new Quaternion(...(node.rotation||[])),new Vector3(...(node.scale||[1,1,1])))
      matrix.premultiply(parent)
      if(node.mesh!==undefined)for(const primitive of glb.meshes[node.mesh].primitives){
        const a=glb.accessors[primitive.attributes.POSITION],v=glb.bufferViews[a.bufferView]
        assert.equal(a.type,'VEC3');assert.equal(a.componentType,5126);assert.equal(v.buffer,0)
        assert.ok(!a.sparse&&!a.normalized)
        for(let n=0;n<a.count;n++){
          const k=(a.byteOffset||0)+(v.byteOffset||0)+n*(v.byteStride||12)
          p.set(bin.readFloatLE(k),bin.readFloatLE(k+4),bin.readFloatLE(k+8))
          bounds.expandByPoint(p.applyMatrix4(matrix))
        }
      }
      for(const child of node.children||[])inspect(child,matrix)
    }
    for(const i of nodes)inspect(i,new Matrix4())
    const k=item.height/(bounds.max.y-(item.supportY??bounds.min.y))
    return bounds.getSize(new Vector3()).multiplyScalar(k).toArray()
  })
  return {...proof,height:item.height,radius:item.radius,sizes,width:Math.max(...sizes.map(s=>s[0])),depth:Math.max(...sizes.map(s=>s[2]))}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)for(const id of ['crate','wood','rack','generator','boxes','hydrant','desk','barrier','lanternOil','stool']){
  const {width,height,depth,radius}=await dimensions(id)
  console.log(id,[width,height,depth].map(v=>v.toFixed(3)).join(' × '),'m',radius)
}
