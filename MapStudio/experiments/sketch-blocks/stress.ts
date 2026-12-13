import {strict as assert} from 'node:assert'
import {blank,dist,edgeDistance,mid,rotate,rng,type XZ} from '../../sdk/index.js'
import {add} from '../../sdk/assembly-query.js'
import {fit} from './ink.js'
import {Desk,suggest} from './blocks.js'

const loop:XZ[]=[[-5,3],[5,3],[5,-2],[2,-4],[0,-2],[-5,-2]]
const site=new Desk(blank()).original.site
const groups=[]
for(const jitter of [1,2.5,4,6]){
  const data=[]
  for(let sample=0;sample<24;sample++){
    const random=rng(1800+sample)
    const scale=.6+random()*1.5,yaw=random()*360,pixelM=.028*scale
    const pose=([x,z]:XZ)=>add([7,-12],rotate([x*scale*(sample%2?-1:1),z*scale],yaw))
    const truth=loop.map(pose)
    const n=sample%3===0?2:sample%3===1?3:6
    const strokes:XZ[][]=[]
    for(let j=0;j<6;j++){
      if(j%(6/n)===0)strokes.push([])
      const len=dist(truth[j],truth[(j+1)%6])
      const offset=()=>pixelM*jitter*(random()*2-1)
      const start=strokes.at(-1)!.length===0?random()*.14*scale/len:0
      const end=(j+1)%(6/n)===0?1-random()*.14*scale/len:1
      for(let i=0;i<=32;i++)strokes.at(-1)!.push(add(mid(truth[j],truth[(j+1)%6],start+(end-start)*i/32),[offset(),offset()]))
      if((j+1)%(6/n)===0&&random()<.5)strokes.at(-1)!.reverse()
    }
    if(sample%2===1)strokes.reverse()
    let error=0,corners=0,closed=false,gate=false,reason=''
    try{
      const c=fit(strokes,pixelM)
      closed=c.closed;corners=c.points.length
      error=Math.max(...truth.map(p=>edgeDistance(p,c.points)),...c.points.map(p=>edgeDistance(p,truth)))/scale
      const {options}=suggest(site,strokes,pixelM)
      gate=options.some(o=>o.title==='围墙留门')
    }catch(e){reason=(e as Error).message}
    data.push({sample,n,corners,closed,error,gate,reason,...(corners?{points:fit(strokes,pixelM).points.map(p=>rotate(add(p,[7,-12],-1),-yaw).map(v=>+(v/scale).toFixed(3)))}:{})})
  }
  const clean=data.filter(d=>d.gate&&d.corners===6&&d.error<=.22)
  const row={jitter,all:data.length,gate:data.filter(d=>d.gate).length,clean:clean.length,
    maxError:Math.max(...clean.map(d=>d.error)),failed:data.filter(d=>!clean.includes(d))}
  groups.push(row)
  console.log(JSON.stringify(row))
}
assert(groups[0].clean>=20)
