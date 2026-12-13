// Right-handed metres, Y up. The caller owns the terrain, scene and bodies.
// A motor owns only one character's state. Snapshots and events are copies.
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))
const finite=(n,otherwise=0)=>Number.isFinite(n)?n:otherwise
const vector=(v={})=>({x:finite(v?.x),y:finite(v?.y),z:finite(v?.z)})
const grip={ice:.055,glass:.36,mud:.54,sand:.66,gravel:.78,meadow:.91,wood:.88,metal:.74}
const up=()=>({x:0,y:1,z:0})
function unit(v){
  const n=Math.hypot(v.x,v.y,v.z)
  return n>1e-7?{x:v.x/n,y:v.y/n,z:v.z/n}:up()
}
function sample(field,x,z,y){
  const s=field(x,z,y)
  if(!Number.isFinite(s?.height))throw Error('surface must return a finite ground height in metres')
  return {...s,normal:unit(vector(s.normal??up())),material:s.material??'ground',
    water:Number.isFinite(s.water)?s.water:null}
}

/** The transport layer supplies surface(x,z,previousY), and optionally a swept
 * horizontal move(x,z,dx,dz,previousY,options) or walkable(x,z,previousY).
 * Input x,z are a world-space direction. speed is m/s, impulse is a one-shot
 * change of velocity, force is newtons. A body push event reports N·s.
 * @param {{surface:(x:number,z:number,previousY?:number)=>{height:number,[key:string]:any},
 * move?:(x:number,z:number,dx:number,dz:number,previousY:number,options:{wade:number,drop:number})=>{x:number,z:number},
 * walkable?:(x:number,z:number,previousY:number)=>boolean, radius?:number,height?:number,mass?:number,
 * gravity?:number,jumpSpeed?:number,maxStep?:number,maxDrop?:number,maxSlope?:number,swimDepth?:number}} options
 */
export function createLocomotion({surface,move,walkable,radius=.28,height=1.75,mass=70,
  gravity=9.81,jumpSpeed=4.7,maxStep=.48,maxDrop=.85,maxSlope=46,swimDepth=1.05}){
  if(typeof surface!=='function')throw Error('A surface sampler is required')
  if(![radius,height,mass,gravity,swimDepth].every(v=>Number.isFinite(v)&&v>0)||
     ![maxSlope,maxStep,maxDrop,jumpSpeed].every(v=>Number.isFinite(v)&&v>=0)||maxSlope>=90)
    throw Error('Invalid locomotion parameters')
  const slopeLimit=Math.cos(maxSlope*Math.PI/180)
  let p,v,ground,normal,grounded,held,platformId,lastPlatform,wet,swimming
  function describe(events=[]){
    return {...p,velocity:{...v},normal:{...normal},grounded,swimming,platformId,
      material:ground.material,waterDepth:Math.max(0,(ground.water??-Infinity)-ground.height),
      vegetation:ground.vegetation??0,sourceId:ground.sourceId,events}
  }
  function reset(position={}){
    p=vector(position)
    ground=sample(surface,p.x,p.z,position.y)
    p.y=Math.max(ground.height,finite(position.y,ground.height))
    v=vector(position.velocity)
    normal=ground.normal
    grounded=p.y<=ground.height+.001&&v.y<=0
    held=swimming=wet=false
    platformId=lastPlatform=undefined
    return describe()
  }
  // A skill can displace the feet between steps. An airborne character keeps
  // its jump arc and momentum even when the host reports a snapped floor Y.
  function warp(position){
    if(!p)return reset(position)
    const x=finite(position.x,p.x),z=finite(position.z,p.z)
    const next=sample(surface,x,z,position.y??p.y)
    p={x,z,y:grounded?next.height:Math.max(p.y,next.height)}
    ground=next
    if(grounded)normal=next.normal
    platformId=lastPlatform=undefined
    return describe()
  }
  function step(dt,input={}){
    if(!p)reset()
    if(!Number.isFinite(dt)||dt<0||dt>1)throw Error('Use elapsed seconds in [0,1]')
    if(!dt)return describe()
    const events=[],pushed=new Set()
    const emit=(type,extra={})=>events.push({type,x:p.x,y:p.y,z:p.z,...extra})
    const deck=input.platform,center=deck?.position
    const onDeck=(x,z)=>center&&Math.abs(x-center.x)<=deck.half.x&&Math.abs(z-center.z)<=deck.half.z
    const riding=!!center&&platformId!=null&&deck.id===platformId&&lastPlatform&&grounded
    let carry=vector()
    if(riding){
      carry={x:(center.x-lastPlatform.x)/dt,y:(center.y-lastPlatform.y)/dt,z:(center.z-lastPlatform.z)/dt}
      p.x+=carry.x*dt;p.z+=carry.z*dt;p.y=center.y
    }
    lastPlatform=center&&{...center}
    const jump=input.jump&&!held
    held=!!input.jump
    const kick=vector(input.impulse),force=vector(input.force)
    v.x+=kick.x;v.z+=kick.z;v.y+=kick.y
    if((jump&&grounded)||kick.y>0){
      if(jump&&grounded){v.y+=jumpSpeed;emit('jump')}
      v.x+=carry.x;v.y+=Math.max(0,carry.y);v.z+=carry.z
      grounded=false;platformId=undefined
    }
    const ix=finite(input.x),iz=finite(input.z),size=Math.max(1,Math.hypot(ix,iz))
    const speed=clamp(finite(input.speed,3),0,40)/size
    const parts=Math.max(1,Math.ceil(dt*120),Math.ceil(dt*Math.hypot(v.x,v.z)/radius))
    if(parts>2048)throw Error('Excessive displacement in one step')
    const h=dt/parts
    for(let i=0;i<parts;i++){
      const submerged=clamp(((ground.water??-Infinity)-p.y)/swimDepth,0,1)
      const friction=clamp(finite(ground.friction,grip[ground.material]??1),.01,3)
      const response=grounded?16*friction:swimming?5:1.2
      const flow=ground.flow??ground.current
      const k=speed*(1-.55*submerged)*(ground.material==='mud'?.72:1)
      const mix=1-Math.exp(-response*h)
      v.x+=(ix*k+finite(flow?.x)*submerged-v.x)*mix+force.x/mass*h
      v.z+=(iz*k+finite(flow?.z)*submerged-v.z)*mix+force.z/mass*h
      const dx=v.x*h,dz=v.z*h
      const startY=ground.height
      let x=p.x+dx,z=p.z+dz
      if(move&&(dx||dz)){
        const to=move(p.x,p.z,dx,dz,startY,{wade:1e4,drop:1e4})
        x=to.x;z=to.z
      }else if(!move&&walkable&&!walkable(x,z,startY)){x=p.x;z=p.z}
      for(const body of input.bodies??[]){
        if(p.y+height<(body.y??0)-body.radius||p.y>(body.y??0)+body.radius)continue
        const ax=x-body.x,az=z-body.z,d=Math.hypot(ax,az),gap=radius+body.radius
        if(!(d<gap))continue
        const nx=d>1e-6?ax/d:1,nz=d>1e-6?az/d:0
        const inward=Math.max(0,-(v.x*nx+v.z*nz))
        x=body.x+nx*gap;z=body.z+nz*gap
        v.x+=inward*nx;v.z+=inward*nz
        if(inward>0&&!pushed.has(body.id)&&body.mass>0){
          const impulse=inward/(1/mass+1/body.mass)
          pushed.add(body.id)
          emit('push',{id:body.id,impulse:{x:-nx*impulse,y:0,z:-nz*impulse}})
        }
      }
      let next=sample(surface,x,z,startY)
      const deckHere=onDeck(x,z)&&center.y>=next.height&&
        (p.y>=center.y-.001||grounded&&center.y-p.y<=maxStep)
      if(deckHere)next={...next,height:center.y,normal:up(),material:deck.material??'wood'}
      const rise=next.height-p.y
      const ledge=grounded&&-rise>maxDrop&&platformId==null&&!input.allowFall
      const uphill=next.normal.y<slopeLimit&&rise>1e-5
      let blocked=ledge||uphill||rise>(grounded?maxStep:.025)
      if(!blocked&&grounded&&rise>.08&&!deckHere){
        const run=Math.hypot(dx,dz)
        if(run>.00001){
          const ahead=sample(surface,x+dx*.18/run,z+dz*.18/run,next.height)
          blocked=ahead.height<next.height-.08
        }
      }
      if(blocked){
        if(ledge&&!events.some(e=>e.type==='ledge'))emit('ledge')
        x=p.x;z=p.z;next=ground
        v.x=v.z=0
      }else if(grounded&&rise>.08)emit('step',{height:rise})
      if(Math.abs(x-p.x)<1e-8&&Math.abs(dx)>1e-8)v.x=0
      if(Math.abs(z-p.z)<1e-8&&Math.abs(dz)>1e-8)v.z=0
      p.x=x;p.z=z
      ground=next
      const platform=deckHere&&!blocked?deck.id:undefined
      if(platformId!=null&&platform==null&&grounded&&!blocked){
        v.x+=carry.x;v.z+=carry.z
        grounded=false
      }
      const floatHeight=(ground.water??-Infinity)-swimDepth
      const waterHere=ground.water!=null&&ground.water>ground.height+.005
      const nowSwimming=waterHere&&floatHeight>ground.height&&p.y<=floatHeight+.08&&v.y<=0
      if(nowSwimming){
        p.y=floatHeight
        v.y=0;grounded=false
      }else if(grounded&&p.y-ground.height<=.2&&force.y<=mass*gravity){
        p.y=ground.height;v.y=0
      }else{
        grounded=false
        v.y+=(force.y/mass-gravity)*h
        p.y+=v.y*h
        if(Number.isFinite(ground.ceiling)&&p.y+height>ground.ceiling){
          p.y=Math.max(ground.height,ground.ceiling-height)
          v.y=Math.min(0,v.y)
        }
        if(p.y<=ground.height&&v.y<=0){
          if(v.y<-.65)emit('land',{speed:-v.y,material:ground.material})
          p.y=ground.height;v.y=0;grounded=true
        }
      }
      platformId=grounded?platform:undefined
      const inWater=waterHere&&p.y<ground.water
      if(inWater!==wet)emit(inWater?'splash':'dry',{depth:Math.max(0,(ground.water??0)-p.y)})
      if(nowSwimming!==swimming)emit(nowSwimming?'swim':'wade')
      swimming=nowSwimming;wet=inWater
      const a=1-Math.exp(-20*h),n=swimming?up():ground.normal
      normal=unit({x:normal.x+(n.x-normal.x)*a,y:normal.y+(n.y-normal.y)*a,z:normal.z+(n.z-normal.z)*a})
    }
    return describe(events)
  }
  return {reset,warp,step,get state(){return p&&describe()}}
}
