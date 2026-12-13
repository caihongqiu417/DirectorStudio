import R from '@dimforge/rapier3d-compat'
import {createBody} from '../bodies.mjs'
import {mount,inspect} from '../mechanics.mjs'
import {collect} from '../contacts.mjs'
import {finite,check,cap,clamp,add,sub,mul,dot,length,vec,xyz,quat,rot,inv,rotate,unit,identity,zero} from '../math.mjs'
import {interactionLayout} from './layout.mjs'
export {interactionLayout} from './layout.mjs'

let ready
const plain=p=>({x:p.x,y:p.y,z:p.z})
const point=p=>finite([p.x,p.y??0,p.z])
const orient=q=>q?unit(finite([q.x,q.y,q.z,q.w],4)):identity
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
function heading(d){
  const l=Math.hypot(d?.x??0,d?.z??0)
  return l>1e-6?{x:d.x/l,z:d.z/l}:{x:0,z:1}
}
const pose=b=>({...plain(b.translation()),rotation:quat(rot(b)),velocity:plain(b.linvel()),angular:plain(b.angvel())})
const round=s=>s.kind==='ball'||s.kind==='pendulum'
const local=(b,p)=>rotate(inv(rot(b)),sub(point(p),xyz(b.translation())))
function intersects(b,size,from,to,pad,height){
  const a=local(b,from),z=local(b,to)
  let lo=0,hi=1
  for(let i=0;i<3;i++){
    const min=-size[i]/2-(i===1?height:pad),max=size[i]/2+(i===1?0:pad)
    const v=z[i]-a[i]
    if(Math.abs(v)<1e-9){
      if(a[i]<min||a[i]>max)return false
    }else{
      const l=(min-a[i])/v,h=(max-a[i])/v
      lo=Math.max(lo,Math.min(l,h)); hi=Math.min(hi,Math.max(l,h))
      if(lo>hi)return false
    }
  }
  return true
}
function along(a,b,q){
  const ab=sub(point(b),point(a)),aq=sub(point(q),point(a))
  return length(sub(aq,mul(ab,clamp(dot(aq,ab)/(dot(ab,ab)||1),0,1))))
}

/** Create a local Rapier scene. The host keeps ownership of its scene, avatar
 * controller and map. All returned positions are right-handed Y-up metres. */
export async function createInteraction(options={}) {
  await (ready??=R.init())
  const layout=structuredClone(options.layout??interactionLayout(options))
  const origin=layout.origin??options.origin??{x:0,y:0,z:0}
  const stage=options.stage??{}
  const ground=(x,z,y=origin.y)=>stage.ground?.(x,z,y)??origin.y??0
  const waterAt=options.waterAt??stage.waterAt
  const gravity=finite(layout.gravity??[0,-9.81,0])
  const specs=new Map(),fixed=new Map()
  check(Array.isArray(layout.bodies)&&layout.bodies.length<=256,'最多支持 256 个场景道具')
  for(const b of layout.bodies){
    check(typeof b.id==='string'&&b.id&&!b.id.startsWith('@')&&!specs.has(b.id),'道具编号无效或重复')
    finite(point(b));orient(b.rotation)
    const size=b.size??Array(3).fill(2*(b.radius??.25))
    check(finite(size).every(n=>n>0),'道具尺寸必须为正')
    const mass=b.mass??(b.kind==='box'||round(b)?1:0)
    check(Number.isFinite(mass)&&mass>=0,'质量无效')
    specs.set(b.id,{...b,mass,size,radius:b.radius??size[0]/2,friction:b.friction??.68,
      restitution:b.restitution??.12,material:b.material??'wood',name:b.name??b.id})
  }
  const pSpec=specs.get(layout.plate?.id??'plate'),dSpec=specs.get(layout.door?.id??'door')
  const lSpec=specs.get(layout.lever?.id??'lever')
  const doorLift=layout.door?.lift??2.4
  let world,bodies,joints,colliders,tiles,held,guide,tick,plate,door,lever,contacts,broken,wet,used,paths,closed=false
  const rb=id=>bodies.get(id)
  function addBody(b){
    const config={...b,mode:b===dSpec?'kinematic':b.mass>0?'dynamic':'fixed',position:point(b),rotation:orient(b.rotation),
      shape:round(b)?{type:'sphere',radius:b.radius}:{type:'box',size:b.size},
      velocity:b.velocity?point(b.velocity):zero,angularVelocity:b.angular?point(b.angular):zero}
    const body=world.getRigidBody(createBody(R,world,config,colliders))
    body.collider(0).setActiveHooks(0)
    bodies.set(b.id,body)
  }
  function floorTile(x,z){
    const width=16, nx=Math.floor((x-origin.x+8)/width), nz=Math.floor((z-origin.z+8)/width)
    const key='@floor/'+nx+'/'+nz
    if(tiles.has(key))return
    const cx=origin.x+nx*width,cz=origin.z+nz*width
    const body=world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(cx,0,cz))
    const steps=32,verts=[],indices=[]
    for(let j=0;j<=steps;j++)for(let i=0;i<=steps;i++){
      const dx=width*(i/steps-.5),dz=width*(j/steps-.5),h=ground(cx+dx,cz+dz)
      check(Number.isFinite(h),'地表查询未返回有限高度')
      verts.push(dx,h,dz)
      if(i<steps&&j<steps){
        const a=i+j*(steps+1),b=a+steps+1
        indices.push(a,b,a+1,a+1,b,b+1)
      }
    }
    const shape=R.ColliderDesc.trimesh(Float32Array.from(verts),Uint32Array.from(indices),R.TriMeshFlags.FIX_INTERNAL_EDGES)
    const c=world.createCollider(shape.setFriction(layout.friction??.73),body)
    bodies.set(key,body);colliders.set(c.handle,key);tiles.add(key)
  }
  function ensureFloor(p){
    floorTile(p.x,p.z)
    const side=n=>Math.abs(n-Math.round(n/16)*16)>7.1
    const x=side(p.x-origin.x),z=side(p.z-origin.z)
    for(const dx of x?[-1,1]:[0])for(const dz of z?[-1,1]:[0])floorTile(p.x+dx,p.z+dz)
  }
  function info(s){
    const b=rb(s.id)
    return {id:s.id,kind:s.kind,name:s.name,size:s.size.slice(),radius:s.radius,mass:s.mass,
      friction:s.friction,restitution:s.restitution,material:s.material,trim:!!s.trim,...pose(b),
      carry:s.mass>0&&s.carry!==false,held:held===s.id,broken:broken.has(s.id),wet:wet.has(s.id)}
  }
  function build(saved){
    world?.free()
    world=new R.World(vec(gravity))
    world.numSolverIterations=9
    world.integrationParameters.maxCcdSubsteps=2
    bodies=new Map();colliders=new Map();tiles=new Set();fixed.clear()
    held=null;guide=null;tick=0;contacts=new Set();broken=new Set();wet=new Set();used=new Set();paths=new Map()
    plate={active:false,weight:0}
    door={active:false,open:false,amount:0}
    lever={active:false,angle:0}
    for(const s of specs.values())addBody(s)
    const obstacles=layout.obstacles??options.obstacles??stage.obstacles??[]
    for(const [i,s] of obstacles.entries()){
      // Compiled map footprints use degrees. Generic 3D boxes use radians or a quaternion.
      const yaw=(s.yaw??0)*(s.center?Math.PI/180:1)
      const rotation={x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)}
      const box=s.center?{x:s.center[0],y:(s.low+s.high)/2,z:s.center[1],
        size:[2*s.half[0],s.high-s.low,2*s.half[1]],rotation}:{...s,rotation:s.rotation??rotation}
      if(!box.size?.every(n=>n>0))continue
      const obstacle={...box,kind:'box',mass:0,id:'@obstacle/'+i}
      addBody(obstacle);fixed.set(obstacle.id,obstacle)
    }
    joints=(layout.joints??[]).map(j=>mount(R,world,rb,j))
    if(saved){
      for(const item of saved.bodies){
        const b=rb(item.id)
        b.setTranslation(vec(point(item)),true)
        b.setRotation(quat(orient(item.rotation)),true)
        if(b.isDynamic()){
          b.setLinvel(vec(point(item.velocity)),true)
          b.setAngvel(vec(point(item.angular)),true)
        }
        if(item.broken){broken.add(item.id);b.setEnabled(false)}
        if(item.wet)wet.add(item.id)
      }
      held=saved.held;guide=saved.guide;tick=saved.tick
      plate=saved.plate;door=saved.door;lever=saved.lever
      contacts=new Set(saved.contacts);used=new Set(saved.used);paths=new Map(saved.paths)
    }
    for(const s of specs.values())if(s.mass>0)ensureFloor(rb(s.id).translation())
  }
  function blocked(from,to,radius=.28,height=1.65){
    for(const s of [...specs.values(),...fixed.values()]){
      if(s.kind!=='post'&&s!==dSpec&&!fixed.has(s.id))continue
      if(intersects(rb(s.id),s.size,from,to,radius,height))return true
    }
    return false
  }
  function nearest(player,dir,forGrab=false){
    if(!player)return null
    let score=Infinity,id=null
    for(const s of specs.values()){
      if(!s.mass||broken.has(s.id)||s.id===held||forGrab&&s.carry===false)continue
      const p=rb(s.id).translation(),d=distance(p,player)
      const facing=((p.x-player.x)*dir.x+(p.z-player.z)*dir.z)/(d||1)
      if(d>1.95||Math.abs(p.y-(player.y+.85))>1.4||facing<-.15)continue
      const next=d-.48*facing
      if(next>=score||blocked({...player,y:player.y+.9},p,.025,0))continue
      if(stage.sight){
        const end=stage.sight(player.x,player.z,p.x-player.x,p.z-player.z,player.y)
        if(distance(end,p)>.14)continue
      }
      score=next;id=s.id
    }
    return id
  }
  function state(events=[],player=null,dir=heading()){
    const frames=[...specs.values()].map(info)
    const pick=s=>frames.find(p=>p.id===s?.id)
    const links=joints.map(j=>({id:j.id,parent:j.parent,child:j.child,
      pivot:vec(add(xyz(rb(j.parent).translation()),rotate(rot(rb(j.parent)),j.pa)))}))
    return {tick,bodies:frames,links,events,held,nearest:nearest(player,dir),
      plate:{...pick(pSpec),...plate},door:{...pick(dSpec),...door},lever:{...pick(lSpec),...lever}}
  }
  function event(events,type,id,details={}){
    const p=rb(id)?.translation()
    events.push({type,id,tick,...(p&&plain(p)),...details})
  }
  function fracture(id,impulse,events){
    const s=specs.get(id)
    if(!s||broken.has(id)||!(impulse>=s.breakImpulse))return
    broken.add(id)
    if(held===id)held=null
    if(guide?.id===id)guide=null
    rb(id).setEnabled(false)
    event(events,'break',id,{impulse})
  }
  function apply(id,impulse,events,type='impact'){
    const s=specs.get(id)
    if(!s?.mass||broken.has(id))return
    const b=rb(id),f=cap(finite(impulse),s.mass*14)
    b.applyImpulse(vec(f),true)
    if(s===lSpec){
      const arm=rotate(rot(b),[s.size[0]*.41,0,0])
      b.applyImpulseAtPoint({x:0,y:-length(f)*.34,z:0},vec(add(xyz(b.translation()),arm)),true)
    }
    event(events,type,id,{impulse:length(f)})
    fracture(id,length(f),events)
  }
  function atPlate(player,dir){
    if(!player||!pSpec)return false
    const p=rb(pSpec.id).translation(),d=distance(player,p)
    const facing=(p.x-player.x)*dir.x+(p.z-player.z)*dir.z
    return d<1.8&&facing>-.15&&distance(p,{x:player.x+dir.x,z:player.z+dir.z})<1.25&&
      !blocked({...player,y:player.y+.9},{...plain(p),y:p.y+.5},.1,0)
  }
  function action(input,player,dir,events){
    const requested=input.action
    if(!requested||!player)return
    if(requested==='grab'&&!held){
      held=nearest(player,dir,true)
      if(held){
        guide=null
        event(events,'grab',held)
      }
    }else if(held&&['drop','grab','throw'].includes(requested)){
      const id=held,b=rb(id)
      held=null
      if(requested==='throw'){
        const speed=4.65/Math.max(1,Math.sqrt(b.mass()*.65))
        b.setLinvel({x:dir.x*speed,y:2.25,z:dir.z*speed},true)
        event(events,'throw',id)
      }else{
        if(atPlate(player,dir))guide={id,remaining:.61}
        b.setLinvel(vec(zero),true)
        event(events,'drop',id,{other:guide?pSpec.id:undefined})
      }
    }else if(requested==='push'){
      const id=nearest(player,dir)
      if(id)apply(id,[dir.x*2.8,.22,dir.z*2.8],events,'push')
    }
  }
  function effects(input,events){
    for(const p of input.pushes??[])apply(p.id,point(p.impulse),events,'push')
    const areas=[...(input.areaImpacts??[]),...(input.hits??[]).map(h=>({...h,id:null,radius:h.radius??1.25,strength:h.impulse??1}))]
    for(const a of areas){
      if(a.id!=null){
        if(used.has(a.id))continue
        used.add(a.id)
        if(used.size>256)used.delete(used.values().next().value)
      }
      if(!(a.radius>0&&a.strength>0))continue
      for(const s of specs.values()){
        if(!s.mass||s.id===held||broken.has(s.id))continue
        const p=rb(s.id).translation(),d=sub(xyz(p),point(a)),r=length(d)
        if(r>=a.radius+s.radius||blocked(a,p,.02,0))continue
        const magnitude=a.strength*(1-r/(a.radius+s.radius))
        apply(s.id,mul(unit([d[0],Math.max(.32,d[1]),d[2]]),magnitude),events)
      }
    }
    const next=new Map()
    for(const shot of input.shots??[]){
      if(shot.tail)continue
      const previous=paths.get(shot.id),from=previous?.p??shot.trail?.[0]??shot
      const path={p:plain(shot),hit:previous?.hit??false}
      next.set(shot.id,path)
      if(path.hit)continue
      const ds=sub(point(shot),point(from))
      if(length(ds)<1e-7)continue
      for(const s of specs.values()){
        if(!s.mass||broken.has(s.id)||s.id===held)continue
        const target=rb(s.id).translation()
        if(along(from,shot,target)>s.radius+(shot.radius??.1)||blocked(from,target,.02,0))continue
        path.hit=true
        apply(s.id,mul(unit(ds),shot.impulse??1.6),events)
        break
      }
    }
    paths=next
  }
  function forces(input,player,dir,h,events){
    for(const s of specs.values()){
      if(!s.mass||broken.has(s.id))continue
      const b=rb(s.id),p=b.translation(),v=b.linvel()
      ensureFloor(p)
      if(s.id===held&&player){
        const target={x:player.x+dir.x*.88,y:player.y+1.04,z:player.z+dir.z*.88}
        if(atPlate(player,dir)){target.x=pSpec.x;target.z=pSpec.z}
        const delta=sub(point(target),xyz(p))
        if(length(delta)>2.65){
          held=null;event(events,'drop',s.id)
        }else{
          const dv=sub(mul(delta,260),mul(xyz(v),31))
          dv[1]-=gravity[1]
          b.applyImpulse(vec(mul(cap(dv,64),h*s.mass)),true)
          b.setAngvel(vec(mul(xyz(b.angvel()),Math.exp(-12*h))),true)
        }
      }else if(guide?.id===s.id){
        const delta=[pSpec.x-p.x,0,pSpec.z-p.z]
        const accel=sub(mul(delta,320),mul([v.x,0,v.z],33))
        b.applyImpulse(vec(mul(cap(accel,50),h*s.mass)),true)
        guide.remaining-=h
        if(guide.remaining<=0)guide=null
      }
      const level=waterAt?.(p.x,p.z)
      if(Number.isFinite(level)){
        const immersion=clamp((level-p.y)/s.size[1]+.5,0,1)
        if(immersion>0){
          if(!wet.has(s.id))event(events,'splash',s.id,{y:level})
          wet.add(s.id)
          const volume=round(s)?4*Math.PI*s.radius**3/3:s.size.reduce((a,b)=>a*b)
          const up=Math.min(2.5,1000*volume/s.mass)*-gravity[1]
          b.applyImpulse(vec(mul(sub([0,up,0],mul(xyz(v),5)),h*immersion*s.mass)),true)
        }else wet.delete(s.id)
      }else wet.delete(s.id)
      const external=(input.forceAt??options.forceAt)?.(info(s),h)
      if(external){
        if(external.force||'x' in external)b.applyImpulse(vec(mul(point(external.force??external),h)),true)
        if(external.torque)b.applyTorqueImpulse(vec(mul(point(external.torque),h)),true)
      }
    }
  }
  function moveDoor(input,h,events){
    if(!dSpec)return
    const open=plate.active||lever.active
    let amount=clamp(door.amount+(open?1:-1)*(layout.door?.speed??2.8)*h/doorLift,0,1)
    if(amount<door.amount){
      const gate=rb(dSpec.id)
      const unsafe=p=>intersects(gate,dSpec.size,{...p,y:dSpec.y},{...p,y:dSpec.y},.36,0)
      if([input.player,...input.targets??[]].some(q=>q&&unsafe(q))||
        [...specs.values()].some(s=>s.mass&&!broken.has(s.id)&&unsafe(rb(s.id).translation())))amount=door.amount
    }
    rb(dSpec.id).setNextKinematicTranslation({x:dSpec.x,y:dSpec.y+amount*doorLift,z:dSpec.z})
    if(open!==door.active)event(events,'door',dSpec.id,{active:open})
    door={amount,active:open,open:amount*doorLift>1.77}
  }
  function readContact(h,events){
    const pairs=new Map()
    collect(world,colliders,rb,()=>false,pairs,1,1)
    let load=0
    for(const [key,c] of pairs){
      const id=specs.get(c.a)?.mass?c.a:c.b,other=id===c.a?c.b:c.a
      if(pSpec&&(c.a===pSpec.id||c.b===pSpec.id)&&Math.abs(c.normal[1])>.65)
        load+=c.impulse*Math.abs(c.normal[1])/h/Math.abs(gravity[1]||9.81)
      if(c.impulse>.028&&!contacts.has(key)){
        event(events,'collision',id,{other,impulse:c.impulse,...vec(c.point),normal:vec(c.normal)})
        fracture(id,c.impulse,events)
        fracture(other,c.impulse,events)
      }
    }
    contacts=new Set(pairs.keys())
    if(pSpec){
      // Low-pass the measured normal load. A bouncing light ball must not
      // latch a plate intended for a resting crate.
      const threshold=layout.plate?.threshold??1
      const weight=plate.weight+(Math.min(load,threshold*2.5)-plate.weight)*(1-Math.exp(-h*9))
      const active=weight>=threshold*(plate.active?.76:1)
      if(active!==plate.active)event(events,'plate',pSpec.id,{active,weight})
      plate={weight,active}
    }
    for(const j of joints){
      const m=inspect(rb,j,[...pairs.values()],()=>{})
      if(j.id===layout.lever?.joint&&lSpec){
        const active=Math.abs(m.value)>=(layout.lever.threshold??.24)*(lever.active?.8:1)
        if(active!==lever.active)event(events,'lever',lSpec.id,{active,angle:m.value})
        lever={active,angle:m.value}
      }
    }
  }
  function step(dt,input={}){
    check(!closed,'道具场景已释放')
    check(Number.isFinite(dt)&&dt>=0&&dt<=1,'步长应为 0 到 1 秒')
    const events=[],dir=heading(input.direction),player=input.player
    action(input,player,dir,events)
    effects(input,events)
    if(dt>0){
      const n=Math.ceil(dt*120),h=dt/n
      world.timestep=h
      for(let i=0;i<n;i++){
        forces(input,player,dir,h,events)
        moveDoor(input,h,events)
        world.step()
        readContact(h,events)
        tick++
      }
    }
    return state(events,player,dir)
  }
  function snapshot(){
    check(!closed,'道具场景已释放')
    return structuredClone({format:'director/props@1',layout,tick,held,guide,plate,door,lever,
      contacts:[...contacts],used:[...used],paths:[...paths],bodies:[...specs.values()].map(info)})
  }
  function restore(input){
    check(!closed,'道具场景已释放')
    const saved=structuredClone(input)
    check(saved?.format==='director/props@1'&&JSON.stringify(saved.layout)===JSON.stringify(layout),'道具布局或版本不符')
    check(Number.isSafeInteger(saved.tick)&&saved.tick>=0&&saved.bodies.length===specs.size&&
      new Set(saved.bodies.map(b=>b.id)).size===specs.size,'快照编号或帧号无效')
    for(const b of saved.bodies){
      check(specs.has(b.id),'未知道具')
      point(b);point(b.velocity);point(b.angular);orient(b.rotation)
    }
    check((saved.held===null||specs.get(saved.held)?.mass>0)&&saved.door.amount>=0&&saved.door.amount<=1,
      '持有物或门位置无效')
    build(saved)
    return state()
  }
  function reset(){
    check(!closed,'道具场景已释放')
    build()
    return state()
  }
  function dispose(){
    if(!closed){world.free();closed=true}
  }
  try{build()}catch(error){dispose();throw error}
  return {layout:structuredClone(layout),step,state:()=>state(),blocked,snapshot,restore,reset,dispose}
}
