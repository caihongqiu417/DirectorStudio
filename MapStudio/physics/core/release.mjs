// An authored prop can change hands without breaking the original motion.
// Give the rigid world ownership only when its last grip is released.
import {add,sub,mul,rotate,unit,inv,product,rotationVector,finite,zero} from '../rigid/math.mjs'

function massCenter(spec){
  const parts=spec.shapes??[spec.shape]
  let weighted=zero,total=0
  for(const part of parts){
    const weight=part?.weight??1
    if(!part||!(weight>0)||!Number.isFinite(weight))throw Error('松手物件缺少有效的碰撞体或质量权重')
    weighted=add(weighted,mul(finite(part.offset??zero),weight))
    total+=weight
  }
  if(!total)throw Error('松手物件缺少碰撞体')
  return mul(weighted,1/total)
}

function sample(b,offset){
  if(!b)throw Error('松手前需要连续的物件位置')
  const position=finite(b.position).slice()
  const rotation=unit(finite(b.rotation??[0,0,0,1],4))
  return {position,rotation,center:add(position,rotate(rotation,offset))}
}

export function releaseSystem({releaseBody,firstFree,...base},create){
  const id=releaseBody
  const prop=base.bodies?.find(b=>b.id===id)
  if(!prop||prop.mode!=='dynamic'||!Number.isFinite(prop.mass)||prop.mass<=0)
    throw Error('松手物件必须有正质量和动态碰撞体')
  if(base.bodies.some(b=>b!==prop&&!['fixed','static'].includes(b.mode))||base.joints?.length||base.proxies?.length)
    throw Error('延迟启动的刚体世界支持单个松手物件和固定布景')
  const offset=massCenter(prop)
  const ground=new Set(base.bodies.filter(b=>b.ground).map(b=>b.id))
  let prev=null,world=null,launch=null,landed=false
  function start(state){
    const config={...base,bodies:base.bodies.map(b=>b.id===id?{...b,...state}:b)}
    const backend=create(structuredClone(config))
    if(!['step','snapshot','restore'].every(k=>typeof backend?.[k]==='function')){
      backend?.dispose?.()
      throw Error('松手后端需要支持快照和回放')
    }
    world=backend
    launch=state
  }
  function dispose(){
    world?.dispose?.()
    world=null
  }
  function step(frame){
    const events=[]
    if(!world){
      const held=frame.channels.grasp?.owners?.some(o=>o.bodyId===id)
      const letGo=firstFree===undefined?!held&&frame.events.some(e=>e.type==='grasp.release'&&e.bodyId===id):
        frame.tick===firstFree-1
      const body=frame.bodies.find(b=>b.id===id)
      if(!letGo){
        prev=body?sample(body,offset):null
        return {}
      }
      // The last authored pose is the release boundary. It must not be
      // advanced a second time by integrating the velocity just sampled.
      const now=sample(body,offset)
      const velocity=prev?mul(sub(now.center,prev.center),1/frame.dt):zero
      const angularVelocity=prev?mul(rotationVector(product(now.rotation,inv(prev.rotation))),1/frame.dt):zero
      start({position:now.position,rotation:now.rotation,velocity,angularVelocity})
      return {bodies:[{id,...launch}],events:firstFree===undefined?[{type:'scene.detached',tick:frame.tick,body:id,...launch}]:[]}
    }
    const result=world.step(frame)
    if(firstFree===frame.tick)events.push({type:'scene.detached',tick:frame.tick,body:id,...launch})
    const impact=result.channels?.rigid?.contacts?.find(c=>c.impulse>0&&
      (c.a===id&&ground.has(c.b)||c.b===id&&ground.has(c.a)))
    if(!landed&&impact){
      landed=true
      events.push({type:'scene.landed',body:id,tick:frame.tick,point:impact.point,impulse:impact.impulse})
    }
    return {...result,events:[...result.events??[],...events]}
  }
  return {
    step,dispose,
    snapshot:()=>structuredClone({prev,launch,landed,solver:world?.snapshot()}),
    restore(saved){
      dispose()
      const copy=structuredClone(saved)
      prev=copy.prev;launch=copy.launch;landed=copy.landed
      if(launch){
        start(launch)
        world.restore(copy.solver)
      }
    }
  }
}
