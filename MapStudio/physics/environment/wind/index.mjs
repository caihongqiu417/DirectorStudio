// Deterministic world-space air velocity. Units are metres and seconds, Y up.
// Samples do not advance the clock, so different consumers can share the field.
const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(v,hi))
const ease=v=>{v=clamp(v);return v*v*(3-2*v)}
const finite=(v,key)=>{
  if(!Number.isFinite(v))throw TypeError('wind: invalid '+key)
  return v
}
function pair(v){
  if(!v||v.length!==2)throw TypeError('wind: expected [vx,vz]')
  return [finite(v[0],'wind.x'),finite(v[1],'wind.z')]
}
function seedAngle(value){
  let h=2166136261
  for(const c of String(value))h=Math.imul(h^c.charCodeAt(0),16777619)
  return (h>>>0)/4294967296*Math.PI*2
}
function obstacle(item){
  const map=Array.isArray(item.center)&&item.center.length===2
  const x=map?item.center[0]:item.x??item.center?.[0]
  const z=map?item.center[1]:item.z??item.center?.[2]
  const y=item.y??item.center?.[1],h=item.size?.[1]??item.height
  const low=item.low??y-h*.5,high=item.high??y+h*.5
  const yaw=(item.yaw??0)*(map?Math.PI/180:1)
  const a=item.half?.[0]??item.size?.[0]/2
  const b=item.half?.[1]??item.size?.[2]/2
  if(![x,z,low,high,a,b,yaw].every(Number.isFinite)||a<=0||b<=0||high-low<.04)return
  return {x,z,low,high,a,b,c:Math.cos(yaw),s:Math.sin(yaw),round:!!item.round,
    opacity:clamp(item.windBlock??1),reach:clamp((high-low)*4,1.3,15)}
}

function occluders(items){
  // Index all possible downstream directions, so changing the wind needs no rebuild.
  const cells=new Map(),wide=[],cell=6
  for(const item of items){
    const o=obstacle(item)
    if(!o)continue
    const span=Math.hypot(o.a,o.b)+o.reach+1
    if(span>48){wide.push(o);continue}
    for(let i=Math.floor((o.x-span)/cell);i<=Math.floor((o.x+span)/cell);i++)
      for(let j=Math.floor((o.z-span)/cell);j<=Math.floor((o.z+span)/cell);j++){
        const key=i+','+j
        if(!cells.has(key))cells.set(key,[])
        cells.get(key).push(o)
      }
  }
  for(const list of cells.values())list.push(...wide)
  return (x,z)=>cells.get(Math.floor(x/cell)+','+Math.floor(z/cell))??wide
}

// Smoothly blend terrain tangents instead of introducing normal jumps at grid edges.
function terrain(surface,spacing) {
  const heights=new Map(),normals=new Map()
  // MapStudio's Ground methods take one XZ pair. A live viewport takes two scalars.
  const map=surface?.ground?.walkSpace?surface.ground:surface?.walkSpace?surface:null
  function vertex(i,j){
    const key=i+','+j
    if(heights.has(key))return heights.get(key)
    const x=i*spacing,z=j*spacing
    const result=map?map.height([x,z]):typeof surface==='function'?surface(x,z):
      surface?.ground?.(x,z)??surface?.height?.(x,z)??surface?.sample?.([x,z])
    const value=typeof result==='number'?result:result?.y??result?.height??result?.floor??0
    const water=map?map.waterAt([x,z]):result?.water??surface?.waterAt?.(x,z)
    const level=water?.y??water?.height??water
    const floor=Number.isFinite(value)?value:0
    const wet=Number.isFinite(level)&&level>floor
    const site={height:wet?level:floor,wet:wet?1:0}
    if(heights.size>8192)heights.clear()
    heights.set(key,site)
    return site
  }
  function node(i,j){
    const key=i+','+j
    if(normals.has(key))return normals.get(key)
    const slope=(a,b)=>clamp((a-b)/spacing*.5,-1.5,1.5)
    const v=vertex(i,j)
    const item={h:v.height,wet:v.wet,x:slope(vertex(i+1,j).height,vertex(i-1,j).height),
      z:slope(vertex(i,j+1).height,vertex(i,j-1).height)}
    if(normals.size>8192)normals.clear()
    normals.set(key,item)
    return item
  }
  return {
    clear(){heights.clear();normals.clear()},
    read(x,z){
      const u=x/spacing,v=z/spacing,i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j
      const p=node(i,j),q=node(i+1,j),r=node(i,j+1),s=node(i+1,j+1)
      const blend=k=>((1-a)*p[k]+a*q[k])*(1-b)+((1-a)*r[k]+a*s[k])*b
      return {h:blend('h'),dx:blend('x'),dz:blend('z'),wet:blend('wet')}
    }
  }
}
function actorPose(actor,index){
  const p=actor.pos??actor.position??actor
  const x=p.x??p[0],y=p.y??p[1]??0,z=p.z??p[2]
  if(![x,y,z].every(Number.isFinite))return
  return {id:actor.id??index,x,y,z}
}

/**
 * @typedef {{center:readonly number[],half:readonly number[],low:number,high:number,
 * yaw?:number,round?:boolean,windBlock?:number,id?:string}|
 * {x:number,y:number,z:number,size:readonly number[],yaw?:number,round?:boolean,windBlock?:number}} WindObstacle
 * @typedef {{seed?:number|string,spacing?:number,wind?:readonly number[],gust?:number,
 * obstacles?:ReadonlyArray<WindObstacle>,surface?:object|((x:number,z:number)=>number|object)}} WindOptions
 * @typedef {{actors?:ReadonlyArray<object>,wind?:readonly number[],gust?:number}} WindInput
 */

/** Sample world-space air velocity in metres per second. Y is up.
 * @param {WindOptions} [options]
 */
export function createWind(options={}){
  const spacing=options.spacing??.8
  if(!Number.isFinite(spacing)||spacing<.1||spacing>5)throw RangeError('wind: grid spacing must be 0.1–5 metres')
  const seed=options.seed??347,phase=seedAngle(seed)
  const ground=terrain(options.surface,spacing)
  let nearby=occluders(options.obstacles??options.surface?.obstacles??[])
  const initial=pair(options.wind??[1.7,.65]),initialGust=clamp(finite(options.gust??.75,'gust'),0,2)
  let time=0,travelX=0,travelZ=0,vx=0,vz=0,gust=0,wakes=[],actors=new Map()
  function reset(){
    time=travelX=travelZ=0
    ;[vx,vz]=initial
    gust=initialGust
    wakes=[]
    actors=new Map()
  }
  reset()
  /** @param {number} dt Seconds. @param {WindInput} [input] */
  function step(dt,input={}){
    if(!Number.isFinite(dt)||dt<0||dt>10)throw RangeError('wind: invalid step in seconds')
    if(input.wind!=null)[vx,vz]=pair(input.wind)
    if(input.gust!=null)gust=clamp(finite(input.gust,'gust'),0,2)
    time+=dt;travelX+=vx*dt;travelZ+=vz*dt
    wakes=wakes.filter(w=>time-w.t<1.32)
    const next=new Map()
    for(const [i,a] of (input.actors??[]).entries()){
      const p=actorPose(a,i)
      if(!p)continue
      const prev=actors.get(p.id)
      p.stamp=prev?.stamp??-10
      next.set(p.id,p)
      if(!dt||time-p.stamp<.07)continue
      // Position deltas include voluntary walking as well as solver displacement.
      const dx=prev?(p.x-prev.x)/dt:a.vx??a.velocity?.x??a.velocity?.[0]??0
      const dz=prev?(p.z-prev.z)/dt:a.vz??a.velocity?.z??a.velocity?.[2]??0
      const speed=Math.hypot(dx,dz)
      if(!Number.isFinite(speed)||speed<.18||speed>16)continue
      p.stamp=time
      wakes.push({x:p.x,y:p.y,z:p.z,dx:dx/speed,dz:dz/speed,speed:Math.min(6,speed),t:time})
    }
    actors=next
    if(wakes.length>64)wakes.splice(0,wakes.length-64)
    return {time,wind:[vx,vz],gust,wakes:wakes.length}
  }
  /** @param {number} x @param {number} y @param {number} z */
  function sample(x,y,z){
    finite(x,'x');finite(y,'y');finite(z,'z')
    const slope=ground.read(x,z),altitude=Math.max(0,y-slope.h)
    const speed=Math.hypot(vx,vz)
    let u=0,w=0,lift=0
    if(speed){
      // Two advected spatial scales. Sampled at world coordinates, not camera coordinates.
      const dx=vx/speed,dz=vz/speed,px=x-travelX,pz=z-travelZ
      const surge=Math.sin(px*.34+pz*.22+phase+time*.31)*.23+
        Math.sin(px*.61-pz*.48+y*.24+phase*2.8-time*.73)*.12
      const curl=Math.sin(pz*.63-px*.23+phase*.7+time*.46)*.106+
        Math.sin(px*1.53+pz*1.11+phase*4-time*1.41)*.049
      const shear=.44+.56*(1-Math.exp(-altitude/1.3))
      const strength=speed*shear*(1+gust*surge)
      const side=speed*gust*curl
      u=dx*strength-dz*side
      w=dz*strength+dx*side
      lift=speed*gust*.045*Math.sin(px*.87+pz*.57+phase*1.43-time*.86)
      const parallel=(u*slope.dx+w*slope.dz)/(1+slope.dx*slope.dx+slope.dz*slope.dz)*Math.exp(-altitude/2.65)
      u-=parallel*slope.dx
      w-=parallel*slope.dz
      lift+=parallel
      let shadow=0,skirt=0
      for(const o of nearby(x,z)){
        if(y<o.low-.55||y>o.high+1.3)continue
        const ax=x-o.x,az=z-o.z
        const depth=ax*dx+az*dz,across=-ax*dz+az*dx
        const c=Math.abs(dx*o.c-dz*o.s),s=Math.abs(dx*o.s+dz*o.c)
        const half=o.round?o.a:o.a*c+o.b*s
        const width=o.round?o.a:o.a*s+o.b*c
        if(depth< -half-.35||depth>half+o.reach)continue
        const behind=Math.max(0,depth-half)
        const edge=width+behind*.19
        const vertical=ease((y-o.low+.55)/.6)*ease((o.high+1.3-y)/1.42)
        const fade=ease((depth+half+.35)/.62)*(1-ease(behind/o.reach))*vertical*o.opacity
        const rim=1-ease((Math.abs(across)-edge*.58)/(edge*.42+.41))
        const amount=fade*rim
        if(amount>shadow){
          shadow=amount
          skirt=fade*Math.tanh(across/(edge+.1))*4*rim*(1-rim)
        }
      }
      const factor=1-.86*shadow
      u=u*factor-dz*speed*.23*skirt
      w=w*factor+dx*speed*.23*skirt
      lift=lift*factor+speed*.09*shadow*(1-shadow)
    }
    let stir=0
    for(const a of wakes){
      const age=time-a.t,rx=x-a.x-a.dx*age*.32,rz=z-a.z-a.dz*age*.32
      const span=.72+.72*age,d2=rx*rx+rz*rz
      if(d2>span*span||y<a.y-.15||y>a.y+2.3)continue
      const horizontal=1-d2/(span*span)
      const influence=horizontal*horizontal*ease((a.y+2.3-y)/1.6)*ease((y-a.y+.15)/.21)*
        Math.exp(-age*3.15)*(1-ease((age-1)/.32))*a.speed*.33
      const lateral=(-rx*a.dz+rz*a.dx)/span
      u+=influence*(a.dx*.52-a.dz*lateral*1.45)
      w+=influence*(a.dz*.52+a.dx*lateral*1.45)
      lift+=influence*.29
      stir+=influence
    }
    return {x:u,y:lift,z:w,stir}
  }
  /** Approximate proportion over open water at a terrain sample.
   * @param {number} x @param {number} z */
  function waterCover(x,z){
    return ground.read(x,z).wet
  }
  /** @param {number} x @param {number} z @param {boolean} [cover] */
  function floor(x,z,cover=false){
    let height=ground.read(x,z).h
    if(cover)for(const o of nearby(x,z)){
      const a=x-o.x,b=z-o.z
      if(o.round?a*a+b*b<=o.a*o.a:
        Math.abs(o.c*a-o.s*b)<=o.a&&Math.abs(o.s*a+o.c*b)<=o.b)height=Math.max(height,o.high)
    }
    return height
  }
  function snapshot(){
    return structuredClone({format:'director/wind@1',seed,time,travelX,travelZ,wind:[vx,vz],gust,wakes,actors:[...actors]})
  }
  function restore(snapshot){
    const a=structuredClone(snapshot)
    if(a?.format!=='director/wind@1'||a.seed!==seed||!Array.isArray(a.wakes)||a.wakes.length>64||
        !Array.isArray(a.actors))throw Error('wind: incompatible snapshot')
    const wind=pair(a.wind)
    for(const v of [a.time,a.travelX,a.travelZ,a.gust])finite(v,'snapshot')
    for(const wake of a.wakes)for(const k of ['x','y','z','t','dx','dz','speed'])finite(wake[k],'wake')
    const restored=new Map(a.actors)
    for(const p of restored.values())for(const k of ['x','y','z','stamp'])finite(p[k],'actor')
    actors=restored;time=a.time;travelX=a.travelX;travelZ=a.travelZ;gust=a.gust
    ;[vx,vz]=wind
    wakes=a.wakes
  }
  /** @param {ReadonlyArray<WindObstacle>} [obstacles] */
  function invalidate(obstacles){
    ground.clear()
    if(obstacles)nearby=occluders(obstacles)
  }
  return {step,sample,floor,waterCover,reset,snapshot,restore,invalidate,get time(){return time}}
}
