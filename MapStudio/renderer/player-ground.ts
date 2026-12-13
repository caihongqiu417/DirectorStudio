import {walk,walker,overlaps,type Compiled} from '../sdk/compiler.js'
import type {XZ} from '../sdk/model.js'
import {deg} from '../sdk/geometry.js'
import {surfaces} from '../sdk/library.js'
import type {FootContact} from '../sdk/walk-segment.js'

type Spawn={x:number,z:number,yaw:number}

/** Use the same terrain, decks, water and blockers as editor walk mode.
 * The optional previous foot height disambiguates a bridge and its underpass. */
export function playerGround(site:Compiled){
  const g=site.ground,span=site.world.terrain.span
  const barriers=[...g.roads.values()].filter(r=>r.node.visible&&['wall','fence','rail'].includes(r.route.use))
  const ground=(x:number,z:number,previous=Infinity)=>g.floor([x,z],previous,walker.step)
  const waterAt=(x:number,z:number)=>g.waterAt([x,z])
  const obstacles=site.obstacles.map(({id,center,half,round,yaw,low,high})=>({
    id,x:center[0],z:center[1],half:{x:half[0],z:half[1]},round,yaw:yaw*deg,low,high
  }))
  function surface(x:number,z:number,previousY=Infinity){
    const p:XZ=[x,z],contact:FootContact={}
    const {floor:height,ceiling}=g.walkSpace(p,previousY,walker.step,contact)
    // Across a stair nose the adjacent tread belongs to a different support.
    // A one-sided derivative on the current surface avoids a fictitious ramp.
    const sample=(a:number,b:number)=>{
      const next:FootContact={}
      const value=g.walkSpace([a,b],height,walker.step,next).floor
      if(next.owner===contact.owner&&next.level===contact.level)return value
    }
    const h=.14
    function slope(a?:number,b?:number){
      if(a!=null&&b!=null)return (b-a)/(2*h)
      return ((b??height)-(a??height))/h
    }
    const nx=-slope(sample(x-h,z),sample(x+h,z)),nz=-slope(sample(x,z-h),sample(x,z+h))
    const length=Math.hypot(nx,1,nz),normal={x:nx/length,y:1/length,z:nz/length}
    const water=waterAt(x,z),soil=site.world.terrain,patch=g.sample(p)
    const owner=contact.owner as {node?:{id:string},id?:string}|undefined
    let sourceId=owner?.node?.id??owner?.id
    const support=sourceId?site.byId.get(sourceId)?.body:undefined
    let material=normal.y<.75?soil.steep:soil.relief&&height>.78*soil.relief?soil.high:soil.ground
    if(patch.paint&&patch.amount>=.5){
      material=patch.paint
      sourceId=g.masks.findLast(m=>m.patch.mode==='paint'&&m.weight(p)>=.5)?.node.id
    }
    if(support?.kind==='shape'||support?.kind==='path'||support?.kind==='building'){
      sourceId=owner?.node?.id??owner?.id
      material=support.kind==='building'?support.trim:support.surface
    }else if(contact.owner!==g){
      const road=g.decks.find(r=>g.deckAt(r,p)?.y===height)
      if(road){sourceId=road.node.id;material=road.route.surface}
    }
    const vegetation=contact.owner===g&&!patch.clear&&(!patch.paint||patch.amount<.5||material==='meadow')
      ?soil.cover*Math.max(0,Math.min(1,.48+.41*g.noise(.049*x,.049*z)+.22*g.noise(.19*x,.19*z)
        +.09*g.noise(.88*x,.88*z)-.24*Math.max(0,height/Math.max(soil.relief,1)))):0
    return {height,ceiling,normal,material,water,vegetation,sourceId}
  }
  function walkable(x:number,z:number,previous=Infinity){
    const p:XZ=[x,z],{radius,height,step,wade}=walker
    if(!Number.isFinite(x+z)||Math.max(Math.abs(x),Math.abs(z))>span/2-radius)return false
    const {floor,ceiling,support}=g.walkSpace(p,previous,step)
    const water=g.waterAt(p)
    if(ceiling-floor<height||support<radius||water!==null&&water-floor>wade)return false
    if(Number.isFinite(previous)&&(floor-previous>step||previous-floor>walker.drop))return false
    if(site.obstacles.some(o=>o.low<floor+height&&o.high>floor&&overlaps(o,p,radius)&&
      (g.isPlatform(o.id)?!g.stepEdge(o.id,p,floor,step):o.high>floor+.28)))return false
    return !barriers.some(r=>r.curve.nearest(p).distance<r.width/2+radius)
  }
  function move(x:number,z:number,dx:number,dz:number,y=ground(x,z),options:{wade?:number,drop?:number}={}){
    const [a,b,c]=walk(site,[x,y,z],dx,dz,walker.radius,walker.step,options)
    return {x:a,y:b,z:c}
  }
  // Actors may slide along a wall. A following camera must stay on the
  // requested axis, so shorten the arm to the last unobstructed centimetre.
  function sight(x:number,z:number,dx:number,dz:number,y=ground(x,z)){
    const length=Math.hypot(dx,dz)
    let near=0,far=1,eye={x,y,z}
    for(let t=1;;t=(near+far)/2){
      // Water limits a pedestrian, but does not occlude a camera or a cast.
      const p=move(x,z,dx*t,dz*t,y,{wade:1e4})
      if(Math.hypot(p.x-x-dx*t,p.z-z-dz*t)<1e-6){
        eye=p
        near=t
      }else far=t
      if((far-near)*length<=.01)return eye
    }
  }
  function choose(){
    let best:Spawn|undefined,score=-Infinity
    // Prefer a clear authored sightline, then road approaches, then open ground.
    // Reserve space for companions on both sides and a following camera behind.
    function tryAt(x:number,z:number,yaw:number,weight:number){
      if(!walkable(x,z))return
      const y=ground(x,z),s=Math.sin(yaw),c=Math.cos(yaw)
      const reach=(length:number)=>{
        const to=move(x,z,length*s,length*c,y)
        return Math.max(0,Math.abs(length)-Math.hypot(to.x-x-length*s,to.z-z-length*c))
      }
      const front=reach(10),back=reach(-5)
      let space=0
      for(const d of [0,2,5,8])for(const side of [-1.5,1.5]){
        const a=x+s*d+c*side,b=z+c*d-s*side
        if(walkable(a,b)&&Math.abs(ground(a,b)-y)<.5+d*.22)space++
      }
      const rank=front*2+back+space*2+weight-Math.hypot(x,z)/span
      if(rank>score){best={x,z,yaw};score=rank}
    }
    for(const {view} of site.world.cameras.slice(-5).reverse()){
      if(view.ortho)continue
      const [x,,z]=view.eye,[a,,b]=view.target
      if(Math.hypot(a-x,b-z)<.5)continue
      tryAt(x,z,Math.atan2(a-x,b-z),6)
      if(score>46)return best!
    }
    for(const {curve} of g.decks.slice(0,12)){
      for(const t of [.5,.25,.75]){
        const {point:[x,z],yaw}=curve.at(t)
        tryAt(x,z,yaw*deg,3)
        tryAt(x,z,yaw*deg+Math.PI,3)
      }
      if(score>43)return best!
    }
    for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++)
      tryAt(i*span/8,j*span/8,i||j?Math.atan2(-i,-j):0,0)
    if(!best)throw Error('没有找到可供角色站立的地面。请检查水面、障碍物和道路。')
    return best
  }
  let start:Spawn|undefined
  function spawn(){
    start??=choose()
    return {...start}
  }
  return {ground,walkable,move,sight,spawn,surface,waterAt,wind:site.world.sky.wind,
    materials:{...surfaces},obstacles}
}
