import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {mesh} from './mesh.mjs'
import {digest,slide} from './index.mjs'
import {enclose} from './fit.mjs'
import {sub,add,mul} from '../../../cloth/contact.mjs'
import {Quaternion,Vector3} from 'three'
import assert from 'node:assert/strict'

export async function sample(root,folder,file){
  const grab=await mesh(join(root,'grade/drape',folder))
  const source=JSON.parse(await readFile(join(root,'grade',file)))
  const stamp=await digest(source)
  const {actor,meta}=grab
  assert.equal(stamp,meta.source)
  assert.equal(meta.fps,source.fps)
  assert.equal(meta.frames,source.frames.length)
  const {strip,trial}=source.metadata.port.extras
  const cloth=source.systems.cloth
  const item=cloth.items.find(i=>i.id===strip)
  // Find a matching horizontal support box below whose centreline the hooks lie.
  const rails=source.systems.rigid.bodies.flatMap(b=>{
    if(!trial.includes(b.id)||b.shape.type!=='box'||b.mode!=='static')return []
    const size=b.shape.size,axis=size.indexOf(Math.max(...size))
    const q=new Quaternion(...b.rotation)
    const n=new Vector3().setComponent(axis,1).applyQuaternion(q).toArray()
    if(axis===1||Math.abs(n[1])>1e-6||Math.abs(new Vector3(0,1,0).applyQuaternion(q).y-1)>1e-6)return []
    const mid=sub(b.position,[0,size[1]/2,0])
    const a=mul(n,size[axis]/2)
    const endpoints=[sub(mid,a),add(mid,a)]
    const support={from:endpoints[0],to:endpoints[1],body:b.id}
    try{slide(item,support,0)}catch{return []}
    return [support]
  })
  assert.equal(rails.length,1)
  const colliders=[]
  for(const side of ['Left','Right'])for(const key of ['UpperArm','Forearm','Hand']){
    const slot=side+key
    const input=cloth.colliders.find(c=>c.actor===actor&&c.jointA===slot)
    const [start,end]=(key==='UpperArm'?['UpperArm','Forearm']:['Forearm','Hand']).map(k=>side+k)
    const fit=enclose(source.frames,{actor,start,end},grab.part(slot),.0001)
    colliders.push({id:input.id,fit})
  }
  return {grab,source,request:{stamp,item:item.id,support:rails[0],colliders}}
}
