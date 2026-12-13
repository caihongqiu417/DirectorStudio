/** Audit the measured surfaces with node --import tsx tools/measure-tops.mts.
 * Append --write to generate the SDK catalogue. Only this offline reader
 * depends on Three.js and Node; no textures are decoded. */
import {createHash} from 'node:crypto'
import {readFile,writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {Box3,Matrix4,Quaternion,Vector3} from 'three'
import {library,type Item} from '../sdk/library.js'
import {scanBounds} from '../sdk/prop-measurements.js'
import type {XYZ} from '../sdk/model.js'
import {measureTops} from '../sdk/surface-measure.js'

type Triangle=readonly [XYZ,XYZ,XYZ]
type Part={box:Box3,faces:Triangle[]}
const data=(p:string)=>readFile(new URL('../data/'+p,import.meta.url))
const destination=new URL('../sdk/top-measurements.ts',import.meta.url)
const catalogue:Promise<{kind:string,id:string,sha256:Record<string,string>}[]>=
  data('credits.json').then(b=>JSON.parse(b.toString()))

/** Decode all primitive indices and transform the scene hierarchy before
 * dividing by the height of each complete kit. This follows the same origin
 * and support convention as flatten() and measure-props.ts. */
export async function scanTriangles(item:Item):Promise<Triangle[][]>{
  const path='models/'+item.id+'.glb',bytes=await data(path)
  const proof=(await catalogue).find(c=>c.kind==='models'&&c.id===item.id)
  assert.equal(createHash('sha256').update(bytes).digest('hex'),proof?.sha256[path],path)
  assert.equal(bytes.readUInt32LE(0),0x46546c67)
  assert.equal(bytes.readUInt32LE(4),2)
  assert.equal(bytes.readUInt32LE(8),bytes.length)
  assert.equal(bytes.readUInt32LE(16),0x4e4f534a)
  const len=bytes.readUInt32LE(12)
  assert.equal(bytes.readUInt32LE(24+len),0x004e4942)
  const json=JSON.parse(bytes.toString('utf8',20,20+len))
  const raw=bytes.subarray(28+len,28+len+bytes.readUInt32LE(20+len))
  function accessor(i:number){
    const a=json.accessors[i],v=json.bufferViews[a.bufferView]
    const width=({5121:1,5123:2,5125:4,5126:4} as Record<number,number>)[a.componentType]
    assert.ok(width&&!a.sparse&&!a.normalized&&v.buffer===0,path)
    const fields=a.type==='VEC3'?3:1,stride=v.byteStride??width*fields
    const base=(v.byteOffset??0)+(a.byteOffset??0)
    assert.ok(a.count>0&&stride>=width*fields&&base+stride*(a.count-1)+width*fields<=raw.length,path)
    return {count:a.count as number,type:a.type as string,size:width,kind:a.componentType as number,at:(j:number)=>base+j*stride}
  }
  const parts=new Map<number,Part>()
  function visit(i:number,parent:Matrix4){
    const n=json.nodes[i]
    assert.ok(n.skin===undefined&&!n.extensions?.EXT_mesh_gpu_instancing,path)
    const m=n.matrix?new Matrix4().fromArray(n.matrix):new Matrix4().compose(
      new Vector3(...(n.translation??[])),new Quaternion(...(n.rotation??[])),new Vector3(...(n.scale??[1,1,1])))
    m.premultiply(parent)
    if(n.mesh!==undefined){
      const box=new Box3(),faces:Triangle[]=[],p=new Vector3()
      for(const primitive of json.meshes[n.mesh].primitives){
        assert.ok(!primitive.targets&&(primitive.mode??4)===4,path)
        const a=accessor(primitive.attributes.POSITION)
        assert.ok(a.kind===5126&&a.type==='VEC3',path)
        const positions:XYZ[]=[]
        for(let j=0;j<a.count;j++){
          const start=a.at(j)
          p.set(raw.readFloatLE(start),raw.readFloatLE(start+4),raw.readFloatLE(start+8)).applyMatrix4(m)
          box.expandByPoint(p)
          positions.push([p.x,p.y,p.z])
        }
        const b=primitive.indices===undefined?undefined:accessor(primitive.indices)
        if(b)assert.ok(b.kind!==5126&&b.type==='SCALAR',path)
        const count=b?.count??a.count
        assert.equal(count%3,0,path)
        const vertex=(j:number)=>{
          const k=b?raw.readUIntLE(b.at(j),b.size):j
          assert.ok(k<positions.length,path)
          return positions[k]
        }
        for(let j=0;j<count;j+=3)faces.push([vertex(j),vertex(j+1),vertex(j+2)])
      }
      assert.ok(!box.isEmpty()&&!parts.has(i),path)
      parts.set(i,{box,faces})
    }
    for(const j of n.children??[])visit(j,m)
  }
  for(const root of json.scenes[json.scene??0].nodes)visit(root,new Matrix4())
  return (item.variants??[[...parts.keys()]]).map((ids,variant)=>{
    const box=new Box3(),faces:Triangle[]=[]
    for(const id of ids){
      const part=parts.get(id)
      assert.ok(part,path+' missing node '+id)
      box.union(part.box)
      for(const triangle of part.faces)faces.push(triangle)
    }
    const center=box.getCenter(new Vector3()),base=item.supportY??box.min.y,h=box.max.y-base
    assert.ok(Number.isFinite(h)&&h>0,path)
    const expected=scanBounds[item.id][variant]
    assert.deepEqual({width:(box.max.x-box.min.x)/h,depth:(box.max.z-box.min.z)/h,low:(box.min.y-base)/h},expected,path)
    const cache=new Map<XYZ,XYZ>()
    function local(p:XYZ){
      let q=cache.get(p)
      if(!q){
        q=[(p[0]-center.x)/h,(p[1]-base)/h,(p[2]-center.z)/h]
        cache.set(p,q)
      }
      return q
    }
    return faces.map(([a,b,c]):Triangle=>[local(a),local(b),local(c)])
  })
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const rows=[
    '// Generated by node --import tsx tools/measure-tops.mts --write',
    "import type {RestSurface} from './model.js'",
    'export const scanTops:Record<string,RestSurface[][]>={',
  ]
  let variants=0,usable=0,triangles=0,rectangles=0
  for(const item of library)if(item.source==='scan'){
    const profiles=await scanTriangles(item)
    const tops=profiles.map((faces,i)=>measureTops(faces,reason=>{
      throw Error(item.id+'#'+i+' 超过测量预算 '+reason)
    }))
    rows.push('  '+JSON.stringify(item.id)+':'+JSON.stringify(tops)+',')
    for(let i=0;i<tops.length;i++){
      triangles+=profiles[i].length;variants++
      if(tops[i].length)usable++
      rectangles+=tops[i].length
    }
  }
  const code=[...rows,'}',''].join('\n')
  if(process.argv.includes('--write'))await writeFile(destination,code)
  else assert.equal((await readFile(destination,'utf8')).replaceAll('\r\n','\n'),code,'承托面表已变化，请检查资源和测量结果。')
  console.log({models:rows.length-3,variants,triangles,usable,rectangles})
}
