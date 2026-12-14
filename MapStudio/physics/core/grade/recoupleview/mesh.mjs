import {Matrix4,Vector3,Quaternion} from 'three'
import {mannequin} from '../../project/terrain/geometry.mjs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

export function actor(take,raw,proof){
  const specs=take.systems.rigid.proxies.filter(p=>p.actor===raw.id)
  const feet=Object.fromEntries(specs.filter(p=>p.joint.endsWith('Foot')).map(p=>[p.joint,p.shapes]))
  const mesh=mannequin(raw.frames.map(f=>f.joints),raw.fps,feet)
  const {bytes,origins,names}=mesh
  assert.equal(createHash('sha256').update(bytes).digest('hex'),proof.actorAsset)
  const length=new DataView(bytes.buffer).getUint32(12,true)
  const doc=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+length)))
  const get=id=>{
    const a=doc.accessors[id],v=doc.bufferViews[a.bufferView]
    const T=a.componentType===5126?Float32Array:a.componentType===5125?Uint32Array:Uint16Array
    return new T(bytes.buffer,28+length+(v.byteOffset??0)+(a.byteOffset??0),v.byteLength/T.BYTES_PER_ELEMENT)
  }
  const primitive=doc.meshes[0].primitives[0],attr=name=>get(primitive.attributes[name])
  const pos=attr('POSITION'),normal=attr('NORMAL'),ids=attr('JOINTS_0'),weights=attr('WEIGHTS_0')
  const bind=get(doc.skins[0].inverseBindMatrices),colors=attr('COLOR_0')
  const tracks=names.map((name,i)=>({name,inv:new Matrix4().fromArray(bind,i*16)}))
  const anim=doc.animations[0]
  for(const {sampler,target} of anim.channels)tracks[target.node][target.path]=get(anim.samplers[sampler].output)
  for(const [i,node] of doc.nodes.entries())for(const child of node.children??[])tracks[child].parent=i
  const p=new Vector3(),q=new Quaternion(),one=new Vector3(1,1,1)
  const gamma=Float32Array.from(colors,c=>Math.sqrt(c)*255)
  const indices=get(primitive.indices)
  let max=0
  const frames=raw.frames.map(({joints},t)=>{
    const xyz=new Float32Array(pos.length),rgb=new Float32Array(pos.length)
    for(const tr of tracks){
      p.fromArray(tr.translation,t*3)
      if(tr.parent===undefined)p.add(new Vector3(...origins[t]))
      tr.world=new Matrix4().compose(p,q.fromArray(tr.rotation,t*4),one)
      if(tr.parent!==undefined)tr.world.premultiply(tracks[tr.parent].world)
      max=Math.max(max,p.setFromMatrixPosition(tr.world).distanceTo(new Vector3(...joints[tr.name])))
      tr.skin=tr.world.clone().multiply(tr.inv)
    }
    for(let i=0;i<pos.length/3;i++){
      assert.equal(weights[4*i],1)
      const matrix=tracks[ids[4*i]].skin
      p.fromArray(pos,3*i).applyMatrix4(matrix).toArray(xyz,3*i)
      p.fromArray(normal,3*i).transformDirection(matrix)
      const k=.58+.53*Math.max(0,p.y*.77-p.x*.5+p.z*.39)+.17*Math.max(0,p.x*.8-p.z*.45)
      for(let c=3*i;c<3*i+3;c++)rgb[c]=Math.min(255,k*gamma[c])
    }
    return {xyz,rgb,indices}
  })
  assert.ok(max<1e-5)
  return {maxMM:1000*max,frames}
}

export function terrain(take){
  const scene=take.systems.scene.scene
  return take.metadata.port.geometry.flatMap(g=>{
    const body=scene.bodies.find(b=>b.id===g.id)
    assert.equal(body.geometry,g.excerpt)
    const world=new Matrix4().compose(new Vector3(...body.position),new Quaternion(...body.rotation),new Vector3(...body.scale))
    return scene.meshes[g.excerpt].primitives.map(({positions,indices})=>{
      const xyz=Float32Array.from(positions),v=new Vector3()
      for(let i=0;i<xyz.length;i+=3)v.fromArray(xyz,i).applyMatrix4(world).toArray(xyz,i)
      return {xyz,indices}
    })
  })
}
