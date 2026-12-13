// Metres, seconds, +Y up. Only the contact grids move with the observer.
// Absolute body coordinates, time, traces and world callbacks stay in world space.
import {field,positive} from '../fields.mjs'
import {createSpray} from '../spray.mjs'

const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const cap=v=>{v=clamp(v);return v*v*(3-2*v)}
const num=(x,d=0)=>Number.isFinite(x)?x:d
const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z)
const vector=v=>Array.isArray(v)?[num(v[0]),num(v[2]??v[1])]:[num(v?.x),num(v?.z)]
const classes=['actor','prop','hit']

export function createField(options={}){
  const size=options.size??97,cell=options.cell??.14
  if(!Number.isInteger(size)||size<17||size>193||!(cell>=.065&&cell<=.6))throw RangeError('field resolution')
  const limits={actors:12,props:48,hits:16,marks:144,particles:160}
  for(const k of Object.keys(limits)){
    const value=options.limits?.[k]
    if(value==null)continue
    if(!Number.isInteger(value)||value<0||value>limits[k])throw RangeError('field budget '+k)
    limits[k]=value
  }
  const extent=cell*(size-1),half=extent/2,bounds=[0,0,extent,extent]
  // Avoid a floating-point ceil expanding the field by a spurious row.
  const grid=kind=>field({kind,id:kind,bounds,cell:cell*(1+1e-10),depth:4,speed:2.05,
    damping:2.2,coupling:1.38,response:.043,recovery:.235,reach:.22,height:.55},9.81)
  const water=grid('water'),grass=grid('grass')
  const {height,velocity}=water.state,{bendX,bendZ}=grass.state
  const wet=new Float32Array(size*size)
  const layers={height,velocity,bendX,bendZ,vx:grass.state.vx,vz:grass.state.vz,wet}
  const pool=createSpray({maxParticles:limits.particles,seed:options.seed??37})
  const empty=pool.snapshot()
  let originX=-half,originZ=-half,tick=0,seconds=0,humidity=0,weather,alive=0
  let previous=new Map(),marks=[],particles=[]
  function setWeather(next={}){
    const wind=next.wind==null?weather?.wind??[0,0]:typeof next.wind==='number'?[next.wind,0]:vector(next.wind)
    weather={wind:wind.map(v=>clamp(v,-80,80)),rain:clamp(num(next.rain,weather?.rain??0)),
      temperature:clamp(num(next.temperature,weather?.temperature??19),-80,80)}
  }
  setWeather(options)
  function windAt(x,y,z){
    const v=options.windAt?.(x,y,z)
    return v?{x:num(v.x),y:num(v.y),z:num(v.z)}:{x:weather.wind[0],y:0,z:weather.wind[1]}
  }
  function siteAt(x,y,z){
    const site=options.surface?.(x,z,y)
    const floor=num(site?.height,num(site?.y,num(site)))
    const body=options.waterAt?options.waterAt(x,z):site?.water
    const level=num(body?.y,num(body?.height,num(body,null)))
    const depth=level===null?0:Math.max(0,num(body?.depth,level-floor))
    return {floor,level:depth>0?level:null,depth,flow:vector(body?.flow??options.flow),
      material:site?.kind??site?.material??'soil',vegetation:site?.vegetation}
  }
  function get(a,x,z){
    const u=(x-originX)/cell,v=(z-originZ)/cell
    if(u<0||v<0||u>=size-1||v>=size-1)return 0
    const i=Math.floor(u),j=Math.floor(v),k=j*size+i,f=u-i,g=v-j
    return (a[k]*(1-f)+a[k+1]*f)*(1-g)+(a[k+size]*(1-f)+a[k+size+1]*f)*g
  }
  function sample(x,y,z){
    const site=siteAt(x,y,z),inWater=site.level!=null&&y<=site.level&&y>=site.level-site.depth
    const wave=site.level===null?0:get(height,x,z)
    return {...site,inWater,wave,water:site.level===null?null:site.level+wave,
      bend:[get(bendX,x,z),get(bendZ,x,z)],wetness:inWater?1:Math.max(humidity,get(wet,x,z)),
      wind:windAt(x,y,z),temperature:weather.temperature}
  }
  function force(body,dt,site){
    const {x,y,z}=body,r=positive(body.radius??.18,'radius'),mass=positive(body.mass??1,'mass')
    const {level,depth,flow}=site,wind=windAt(x,y,z)
    const wave=level===null?0:clamp(get(height,x,z),-.12,.12)
    const submerged=level===null?0:Math.max(0,cap(.5+(level+wave-y)/(2*r))-cap(.5+(level-depth-y)/(2*r)))
    const buoyancy=1000*9.81*submerged*4*Math.PI*r**3/3
    const vx=num(body.vx,body.velocity?.x??0),vy=num(body.vy,body.velocity?.y??0),vz=num(body.vz,body.velocity?.z??0)
    const drag=(density,ratio,u,v,w)=>{
      const k=.5*density*.68*Math.PI*r*r*ratio*Math.hypot(u,v,w)
      return k/(1+k*dt/mass)
    }
    const waterDrag=drag(1000,submerged,flow[0]-vx,-vy,flow[1]-vz)
    const air=drag(1.225,1-submerged,wind.x-vx,wind.y-vy,wind.z-vz)
    return {x:waterDrag*(flow[0]-vx)+air*(wind.x-vx),
      y:buoyancy-waterDrag*vy+air*(wind.y-vy),
      z:waterDrag*(flow[1]-vz)+air*(wind.z-vz),buoyancy,submerged}
  }
  function forceAt(body,dt=1/60){
    if(!finite(body))throw TypeError('body position')
    const {x,y,z}=force(body,positive(dt,'dt'),siteAt(body.x,body.y,body.z))
    return {x,y,z}
  }
  function follow(p){
    const dx=Math.round((p.x-originX-half)/cell),dz=Math.round((p.z-originZ-half)/cell)
    if(Math.max(Math.abs(dx),Math.abs(dz))<size*.15)return
    const ax=Math.max(0,-dx),bx=Math.min(size,size-dx)
    for(const a of Object.values(layers)){
      const copy=a.slice()
      a.fill(0)
      if(ax<bx)for(let j=Math.max(0,-dz);j<Math.min(size,size-dz);j++){
        const k=(j+dz)*size+dx
        a.set(copy.subarray(k+ax,k+bx),j*size+ax)
      }
    }
    originX+=dx*cell;originZ+=dz*cell
  }
  function deposit(x,z,r,amount){
    const i=(x-originX)/cell,j=(z-originZ)/cell,s=r/cell
    for(let a=Math.max(0,Math.floor(j-s));a<=Math.min(size-1,j+s);a++)
      for(let b=Math.max(0,Math.floor(i-s));b<=Math.min(size-1,i+s);b++){
        const k=a*size+b
        wet[k]=Math.max(wet[k],amount*clamp(1-((b-i)**2+(a-j)**2)/(s*s)))
      }
  }
  /** @param {number} dt
   * @param {{actors?:any[],props?:any[],hits?:any[],focus?:{x:number,z:number},weather?:object}} [input] */
  function step(dt,{actors=[],props=[],hits=[],focus,weather:change}={}){
    if(!(dt>0&&dt<=.25))throw RangeError('step must be in (0,0.25] seconds')
    if(change)setWeather(change)
    const centre=focus??actors[0]??props[0]??hits[0]
    if(centre&&Number.isFinite(centre.x)&&Number.isFinite(centre.z))follow(centre)
    const drying=.024*Math.exp(weather.temperature*.035)
    const rain=weather.rain
    humidity=clamp(humidity+dt*(rain*(1-humidity)*.55-drying*humidity))
    const dry=Math.exp(-dt*drying)
    marks=marks.filter(m=>(m.age+=dt)<m.life)
    for(let k=0;k<wet.length;k++)wet[k]*=dry
    tick++;seconds+=dt
    const next=new Map(),feedback=[],events=[],contacts=[],surfaces=[],velocities=Object.create(null)
    let dropped=0
    function stamp(m){
      marks.push({...m,age:0})
      if(marks.length>limits.marks)marks.shift()
    }
    function touch(p,kind,index){
      if(!finite(p)){dropped++;return}
      const actor=kind==='actor',hit=kind==='hit',id=p.id??index
      const key=kind+':'+(hit?tick+':'+index:String(id))
      if(next.has(key))throw RangeError('duplicate body '+key)
      const site=siteAt(p.x,p.y,p.z),{floor,level}=site
      const r=clamp(num(p.radius,actor?.16:hit?.46:.18),.035,1.5)
      const mass=clamp(num(p.mass,actor?65:1),.01,1e6)
      const old=previous.get(key),dx=p.x-(old?.x??p.x),dz=p.z-(old?.z??p.z)
      const moved=Math.hypot(dx,dz),continuous=!!old&&moved<=Math.max(1,dt*16)
      const vx=num(p.vx,continuous?dx/dt:0),vz=num(p.vz,continuous?dz/dt:0)
      const vy=hit?-clamp(num(p.strength,1)*3,.2,8):num(p.vy,continuous?(p.y-old.y)/dt:0)
      const cy=actor?p.y+r:hit?(level??floor):p.y
      const ground=cy-r-floor
      const submerged=level!==null&&cy-r<level&&cy+r>level-site.depth
      const inReach=ground<=.6&&ground>=-r*2
      const pressing=ground<=.06&&inReach
      const local=[p.x-originX,Math.max(.002,ground+r),p.z-originZ]
      if(inReach){
        const probe={radius:actor?.34:r}
        if(actor)local[1]=Math.max(.01,ground+.34)
        grass.contact({a:local,b:[local[0]+vx*.012,local[1],local[2]+vz*.012],probe})
      }
      const moistened=submerged?1:Math.max(humidity,get(wet,p.x,p.z),(old?.wetness??0)*Math.exp(-dt*drying*5))
      const newTouch=submerged&&(!continuous||!old?.inWater)
      let stride=continuous?old.stride+moved:0,side=old?.side??1
      const landed=actor&&pressing&&(!old?.pressing||stride>=.65)
      if(landed||hit||(!actor&&pressing&&!old?.pressing)){
        const yaw=num(p.yaw,Math.atan2(vx,vz))
        const x=p.x+(actor?side*.115*Math.cos(yaw):0),z=p.z-(actor?side*.115*Math.sin(yaw):0)
        if(!submerged&&pressing){
          stamp({x,y:floor,z,yaw,side,kind,material:site.material,wetness:moistened,
            radius:actor?.14:r,life:hit?2:3+moistened*8})
          if(moistened>.04)deposit(x,z,.25,moistened)
        }
        if(landed){side=-side;stride%=.65}
      }
      if(submerged||(old?.inWater&&continuous&&level!=null)){
        const a=[local[0],cy-level,local[2]]
        const last=[a[0]-(continuous?dx:0),newTouch?r:old.cy-level,a[2]-(continuous?dz:0)]
        const direction=[vx,vy,vz]
        water.contact({probe:{radius:r},a,old:last,velocity:direction})
        if(newTouch||moved>.001||Math.abs(vy)>.01||!submerged)alive=3
        const surface='water:'+key,pos=[p.x,level,p.z]
        const contact={surface,probe:key,body:key,kind:'water',position:pos}
        surfaces.push({id:surface,kind:'water',y:level,bounds:[p.x-1,p.z-1,p.x+1,p.z+1]})
        velocities[key]=[vx,newTouch?Math.min(vy,-.78):vy,vz]
        if(submerged)contacts.push(contact)
        if(newTouch||!submerged)events.push({...contact,phase:newTouch?'enter':'exit',alpha:1})
        if(submerged)deposit(p.x,p.z,r+.25,1)
      }
      if(hit)return
      const f=force({x:p.x,y:cy,z:p.z,radius:r,mass,vx,vy,vz},dt,site)
      feedback.push({id,kind,wetness:moistened,material:site.material,submerged:f.submerged,
        buoyancy:f.buoyancy,impulse:[f.x*dt,f.y*dt,f.z*dt]})
      next.set(key,{x:p.x,y:p.y,z:p.z,cy,wetness:moistened,inWater:submerged,pressing,stride,side})
    }
    for(const [k,items] of [actors,props,hits].entries()){
      const limit=limits[classes[k]+'s']
      for(let i=0;i<Math.min(items.length,limit);i++)touch(items[i],classes[k],i)
      dropped+=Math.max(0,items.length-limit)
    }
    previous=next
    grass.advance(dt)
    if(alive>0){
      const count=Math.ceil(dt/water.maxDt)
      for(let i=0;i<count;i++)water.advance(dt/count)
      alive=Math.max(0,alive-dt)
      if(!alive){height.fill(0);velocity.fill(0)}
    }
    const spray=pool.step({tick,dt},{surfaces,contacts,events,velocities})
    particles=spray.particles
    return {tick,feedback,particles,events,marks,dropped,droppedParticles:spray.dropped}
  }
  function save(){
    const channels={}
    for(const [key,value] of Object.entries(layers))channels[key]=Array.from(value)
    return structuredClone({format:'director/field@1',size,cell,tick,seconds,alive,humidity,weather,
      originX,originZ,channels,marks,particles,contacts:[...previous],spray:pool.snapshot()})
  }
  function restore(state){
    if(state?.format!=='director/field@1'||state.size!==size||state.cell!==cell||
       !Number.isSafeInteger(state.tick)||state.tick<0||
       ![state.seconds,state.alive,state.humidity,state.originX,state.originZ].every(Number.isFinite)||
       !Array.isArray(state.marks)||state.marks.length>limits.marks||!state.marks.every(finite)||
       !Array.isArray(state.particles)||state.particles.length>limits.particles||
       !Array.isArray(state.contacts)||state.contacts.length>limits.actors+limits.props)
      throw RangeError('invalid field snapshot')
    for(const key in layers){
      const saved=state.channels?.[key]
      if(!Array.isArray(saved)||saved.length!==size*size||!saved.every(Number.isFinite))throw RangeError('invalid channel '+key)
    }
    const input=structuredClone(state)
    const contacts=new Map(input.contacts)
    for(const p of contacts.values())if(!finite(p)||![p.cy,p.stride,p.side,p.wetness].every(Number.isFinite))throw RangeError('invalid contact')
    pool.restore(input.spray)
    setWeather(input.weather)
    for(const [key,a] of Object.entries(layers))a.set(input.channels[key])
    tick=input.tick;seconds=input.seconds;alive=input.alive;humidity=input.humidity
    originX=input.originX;originZ=input.originZ;marks=input.marks;particles=input.particles;previous=contacts
  }
  function reset(){
    for(const a of Object.values(layers))a.fill(0)
    pool.restore(empty)
    previous.clear()
    tick=seconds=alive=humidity=0;originX=originZ=-half
    marks=[];particles=[]
  }
  // Typed channels are borrowed views. Hosts that retain frames should call save().
  function gridView(){
    return {size,cell,originX,originZ,seconds,height,bendX,bendZ,wet,marks,particles,humidity,weather,alive}
  }
  return {step,forceAt,sample,windAt,grid:gridView,setWeather,save,restore,reset,limits:Object.freeze(limits)}
}
