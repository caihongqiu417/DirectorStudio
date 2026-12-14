import {Vector3,Quaternion} from 'three'
import {mannequin} from '../../project/terrain/geometry.mjs'
import {projectFloor} from '../recheck/fit/case.mjs'
import {mix} from '../../../actors/math.mjs'

// Sample the actual authored glTF channels, including the projected root.
// A linear world-space ankle interpolation misses below-ground arcs.
function skeleton(take){
  const {id}=take.metadata.grade
  const poses=take.frames.map(f=>f.actors.find(a=>a.id===id).joints)
  const {bytes,origins,names}=mannequin(poses,take.fps)
  const count=new DataView(bytes.buffer).getUint32(12,true)
  const doc=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+count)))
  const animation=doc.animations[0]
  function read(n){
    const a=doc.accessors[n],v=doc.bufferViews[a.bufferView]
    return new Float32Array(bytes.buffer,28+count+(v.byteOffset??0)+(a.byteOffset??0),v.byteLength/4)
  }
  const tracks=names.map(()=>({}))
  for(const c of animation.channels)
    tracks[c.target.node][c.target.path]=read(animation.samplers[c.sampler].output)
  for(const [i,node] of doc.nodes.entries())for(const k of node.children??[])tracks[k].parent=i
  const legs=tracks.map((v,i)=>({...v,i})).filter(({i})=>i===0||/Thigh|Shin|Foot|Toes/.test(names[i]))
  return (t,w)=>{
    const world=[],q=[],points={}
    for(const {i,translation:p,rotation:r,parent} of legs){
      const u=3*t,v=4*t
      world[i]=new Vector3().fromArray(p,u).lerp(new Vector3().fromArray(p,u+3),w)
      q[i]=new Quaternion().fromArray(r,v).slerp(new Quaternion().fromArray(r,v+4),w)
      if(parent!==undefined){
        world[i].applyQuaternion(q[parent]).add(world[parent])
        q[i].premultiply(q[parent])
      }else world[i].add(new Vector3(...mix(origins[t],origins[t+1],w)))
      points[names[i]]=world[i].toArray()
    }
    return points
  }
}

export function floorLoop(take,{margin=.10}={}){
  const fk=skeleton(take)
  const {id,bedId,supports}=take.metadata.grade
  const {heel,toe}=take.systems.actors.tracks[id].rig
  const n=take.systems.rigid.hz/take.fps
  if(!Number.isInteger(n)||n<1||n>32)throw Error('需要可整分的物理采样频率')
  const heights=take.frames.map(()=>({Left:0,Right:0}))
  const sample=projectFloor(take)
  let worst=Infinity,at,limb
  for(let t=0;t<take.frames.length-1;t++)for(let k=t?1:0;k<=n;k++){
    const w=k/n,j=fk(t,w)
    for(const side of ['Left','Right']){
      const a=j[side+'Foot'],b=j[side+'Toes']
      let gap=Infinity
      for(const u of [0,.5,1]){
        const p=mix(a,b,u),h=sample(p)
        if(!h.valid||h.unit!=='m'||h.body!==bedId||h.normal[1]<.75)throw Error('子步越过已知地形')
        gap=Math.min(gap,1000*(p[1]-h.point[1]-(heel+(toe-heel)*u)/h.normal[1]))
      }
      if(gap<worst){worst=gap;at=t+w;limb=side}
      if(gap>=margin)continue
      const frame=t+w
      const within=supports.find(s=>s.side===side&&s.start<=frame&&s.end>=frame)
      const amount=(margin-gap)*1.12
      if(within){
        for(let i=within.start;i<=within.end;i++)heights[i][side]=Math.max(heights[i][side],amount)
      }else{
        const free=[t,t+1].filter(i=>!supports.some(s=>s.side===side&&i>=s.start&&i<=s.end))
        for(const i of free){
          const weight=free.length===2?1:(i===t?1-w:w)
          heights[i][side]=Math.max(heights[i][side],amount/weight)
        }
      }
    }
  }
  return {worst,at,limb,heights}
}
