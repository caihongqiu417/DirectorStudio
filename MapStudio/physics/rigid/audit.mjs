// Independent geometric checks for the editable demonstration, in metres.
// Compute the minimum along the entire segment. The squared distance to a box
// is piecewise quadratic with breaks at the six face planes.
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {home} from './index.mjs'
import {add,sub,mul,dot,cross,unit,length,clamp,rotate,inv,zero,identity,product} from './math.mjs'

const dir=resolve(home,'review')
const read=name=>JSON.parse(readFileSync(resolve(dir,name+'.json'),'utf8'))
function segmentDistance(a,b,r) {
  const d=sub(b,a), cuts=[0,1]
  for(const i of [0,1,2]) if(d[i]!==0) for(const t of [-r[i],r[i]]) {
    const u=(t-a[i])/d[i]
    if(u>0&&u<1)cuts.push(u)
  }
  cuts.sort((x,y)=>x-y)
  let best=Infinity
  for(let k=1;k<cuts.length;k++) {
    const lo=cuts[k-1], hi=cuts[k], mid=(lo+hi)*.5
    let numerator=0,denominator=0
    for(let i=0;i<3;i++) {
      const v=a[i]+mid*d[i]
      if(Math.abs(v)<=r[i])continue
      numerator+=d[i]*(Math.sign(v)*r[i]-a[i])
      denominator+=d[i]**2
    }
    const t=denominator?clamp(numerator/denominator,lo,hi):mid
    const separation=a.map((x,i)=>Math.max(0,Math.abs(x+t*d[i])-r[i]))
    best=Math.min(best,length(separation))
  }
  return best
}
export function obbGap(a,b) {
  const axes=o=>[[1,0,0],[0,1,0],[0,0,1]].map(v=>rotate(o.q,v))
  const x=axes(a), y=axes(b)
  const extent=(n,v,r)=>dot(r,v.map(d=>Math.abs(dot(d,n))))
  const normals=[...x,...y,...x.flatMap(u=>y.map(v=>cross(u,v)))]
  return Math.max(...normals.filter(v=>length(v)>1e-6).map(v=>{
    const n=unit(v)
    return Math.abs(dot(n,sub(a.p,b.p)))-extent(n,x,a.r)-extent(n,y,b.r)
  }))
}
function audit(name) {
  const t=read(name+'.project'), frames=read(name+'.frames')
  const specs=new Map(t.config.bodies.map(b=>[b.id,b]))
  const worst={forearm:{gap:Infinity},palm:{gap:Infinity},tiles:{gap:0},elbowStep:{delta:0}}
  for (const f of frames) {
    const boxes=f.bodies.flatMap(b=>{
      const spec=specs.get(b.id)
      return (spec.shapes??[spec.shape]).map((part,index)=>({
        id:b.id,index,r:mul(part.size,.5),p:add(b.position,rotate(b.rotation,part.offset??zero)),
        q:product(b.rotation,part.rotation??identity)}))
    })
    const tiles=boxes.filter(b=>b.id.startsWith('tile'))
    for(const [i,a] of tiles.entries())for(const b of tiles.slice(i+1)) {
      const gap=obbGap(a,b)
      if(gap<worst.tiles.gap) worst.tiles={tick:f.tick,a:a.id,b:b.id,gap}
    }
    for(const [i,{id,joints:j}] of f.actors.entries()) for(const side of ['Left','Right']) {
      const a=j[side+'Forearm'],b=j[side+'Hand']
      if(f.tick>0){
        const delta=length(sub(a,frames[f.tick-1].actors[i].joints[side+'Forearm']))
        if(delta>worst.elbowStep.delta)worst.elbowStep={tick:f.tick,actor:id,side,delta}
      }
      for(const box of boxes){
        const local=p=>rotate(inv(box.q),sub(p,box.p))
        const x=local(a),y=local(b)
        const sample={tick:f.tick,actor:id,side,body:box.id,part:box.index}
        const gap=segmentDistance(x,y,box.r)-.041
        if(gap<worst.forearm.gap)worst.forearm={...sample,gap}
        const palm=length(y.map((v,k)=>Math.max(0,Math.abs(v)-box.r[k])))-.046
        if(palm<worst.palm.gap)worst.palm={...sample,gap:palm}
      }
    }
  }
  return worst
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) {
  const checks=Object.fromEntries(['counter','mass','shift','cabinet','clear','tuningBefore'].map(name=>[name,audit(name)]))
  writeFileSync(resolve(dir,'geometry.json'),JSON.stringify(checks,null,2))
  for(const [name,c] of Object.entries(checks))console.log(name,c.forearm,c.palm,c.tiles)
}
