// Pose deltas only. One filter per actor. Metres, seconds, radians, Y up,
// yaw 0 faces +Z. Foot samples are ordered left then right in world space.
const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(x,hi))
const number=(v,f=0)=>Number.isFinite(v)?v:f
const blend=(x,y,rate,h)=>x+(y-x)*-Math.expm1(-rate*h)
function footSample(foot,y,weather){
  const {material,normal}=foot
  const height=number(foot.height,y),rise=height-y
  // Ignore a cliff or another storey under an overhanging foot.
  const valid=1-clamp((Math.abs(rise)-.23)/.15)
  const raw=number(foot.clearance)
  const clearance=Math.max(0,raw)
  const contact=1-clamp((clearance-.012)/.085)
  const depth=clamp(number(foot.water,height)-height,0,1.2)
  const layer=material==='snow'?number(foot.snowDepth,.06+.065*number(weather.snow)):
    material==='mud'?number(foot.mudDepth,.04+.045*number(foot.wetness)):0
  const soft=clamp(layer,0,.24)
  const nx=number(normal?.x),nz=number(normal?.z),ny=number(normal?.y,1)
  const slopeScale=valid*contact/Math.max(.55,ny,1.35*Math.hypot(nx,nz))
  // A clip can leave the supporting shoe a few millimetres above its rest
  // plane. Remove that clearance only on an uneven support, never in flight.
  const rest=clamp(raw,-.014,.014)*contact*clamp(Math.abs(rise)/.04)
  return {rise:valid*(rise-rest),contact,depth,soft,clearance,
    resistance:clamp(depth/.58+soft/.2),sx:nx*slopeScale,sz:nz*slopeScale}
}

/** Additive hip, torso, arm and two ankle targets, independent of the renderer.
 * Supply the actor's world velocity and two surface samples at the actual feet.
 * Each sample includes the animated sole clearance over the actor's base plane.
 * Optional snowDepth and mudDepth are in metres. Water is an absolute elevation.
 */
export function createStance(){
  let state
  function reset(){state=undefined}
  /**
   * @param {number} dt Seconds since the previous pose sample.
   * @param {{id?:string|number, y?:number,yaw?:number,vx?:number,vy?:number,vz?:number,
   *   grounded?:boolean,swimming?:boolean,action?:string,wind?:{x:number,z:number}|number[],
   *   weather?:{wind?:number[],snow?:number},events?:{type:string,id?:string|number,speed?:number}[],
   *   feet?:{height:number,clearance:number,normal?:{x:number,y:number,z:number},
   *      material?:string,wetness?:number,water?:number|null,snowDepth?:number,mudDepth?:number}[]}} input
   */
  function step(dt,input={}){
    if(!Number.isFinite(dt)||dt<0)throw Error('Expected elapsed seconds')
    const h=Math.min(dt,.15)
    const {weather={},events=[]}=input
    const y=number(input.y),yaw=number(input.yaw)
    const vx=number(input.vx),vz=number(input.vz),vy=number(input.vy)
    const wind=input.wind??weather.wind
    const wx=number(wind?.x??wind?.[0]),wz=number(wind?.z??wind?.[1])
    const swim=!!input.swimming,ground=!swim&&input.grounded!==false
    const samples=[0,1].map(i=>footSample(input.feet?.[i]??{},y,weather))
    state??={vx,vz,vy,ground,swim,phase:0,impact:0,pelvis:0,pitch:0,roll:0,armPitch:0,spread:0,
      feet:samples.map(()=>({offset:0,back:0,sx:0,sz:0,weight:0}))}
    const s=state
    const forward=(x,z)=>Math.sin(yaw)*x+Math.cos(yaw)*z
    const right=(x,z)=>Math.cos(yaw)*x-Math.sin(yaw)*z
    const speed=Math.hypot(vx,vz),drive=clamp(speed/5)
    // Velocity against a short moving average avoids dividing jitter by dt.
    const surge=clamp(forward(vx-s.vx,vz-s.vz)/3,-1,1)
    const turn=clamp(right(vx-s.vx,vz-s.vz)/3,-1,1)
    const headwind=clamp(-forward(wx,wz)/12,-.45,1)
    const crosswind=clamp(right(wx,wz)/12,-1,1)
    const braking=clamp((Math.hypot(s.vx,s.vz)-speed)/3)
    const liftoff=!ground&&!swim,up=clamp(vy/4),fall=clamp(-vy/4)
    const contacts=events.filter(e=>e.type==='land'&&(e.id==null||e.id===input.id))
    let landed=ground&&!s.ground&&!s.swim?-s.vy:0
    if(ground)for(const e of contacts)landed=Math.max(landed,number(e.speed))
    s.impact=Math.max(s.impact*Math.exp(-10*h),clamp(landed/5))
    s.vx=blend(s.vx,vx,8,h);s.vz=blend(s.vz,vz,8,h)
    s.vy=vy;s.ground=ground;s.swim=swim
    s.phase=(s.phase+h*(4+drive*3))%(2*Math.PI)
    const active=(input.action==='hit'||input.action==='cast') ? .14 : 1
    const drag=(samples[0].resistance+samples[1].resistance)*.5
    const nx=(samples[0].sx+samples[1].sx)*.5,nz=(samples[0].sz+samples[1].sz)*.5
    const slope=ground?-forward(nx,nz):0
    const bob=swim?Math.sin(s.phase):0
    const feet=samples.map((f,i)=>{
      const a=s.feet[i],side=i===0?1:-1
      const swing=clamp(f.clearance/.085)
      // Pull free of deep cover on the swing, compress it on support.
      const stepUp=.112*f.resistance*swing*clamp(speed/.9)
      const sink=Math.min(.035,.21*f.soft)*f.contact
      const lift=swim?.095+.07*side*bob:liftoff?.046+.068*up+.026*side*(1-fall):0
      const offset=ground?f.rise*(.65+.35*f.contact)+(stepUp-sink)*active:lift*active
      a.offset=blend(a.offset,clamp(offset,-.19,.25),ground?43:17,h)
      a.back=blend(a.back,active*(swim?.19-.08*side*bob:liftoff?.06+.085*up:0),15,h)
      a.sx=blend(a.sx,ground?f.sx:0,33,h)
      a.sz=blend(a.sz,ground?f.sz:0,33,h)
      a.weight=blend(a.weight,ground?f.contact:0,30,h)
      const length=Math.hypot(a.sx,1,a.sz)
      return {offset:a.offset,back:a.back,weight:a.weight,
        normal:{x:a.sx/length,y:1/length,z:a.sz/length}}
    })
    const low=Math.min(0,...feet.map(f=>f.offset*f.weight))
    const compress=ground?.106*s.impact+.046*braking+.026*drag:.012*up
    s.pelvis=blend(s.pelvis,.94*low-active*compress,24,h)
    const pitch=.13*forward(vx,vz)/5+.195*surge+.17*slope+.165*headwind+
      .11*s.impact+(liftoff?.065+.09*up:0)+(swim?.34+.055*bob:ground?.09*drive*drag:0)
    const roll=.16*crosswind-.14*turn+(ground?.155*right(nx,nz):0)
    const open=.105*Math.abs(crosswind)+.17*braking+.135*s.impact+
      (liftoff?.24+.23*fall:swim?.42+.21*bob:.22*drag+.19*Math.abs(slope))
    s.pitch=blend(s.pitch,active*clamp(pitch,-.26,.44),14,h)
    s.roll=blend(s.roll,active*clamp(roll,-.27,.27),12,h)
    s.spread=blend(s.spread,active*open,14,h)
    s.armPitch=blend(s.armPitch,active*(.21*surge+.115*headwind-.17*s.impact+
      (liftoff?.2*up-.18*fall:swim?-.44+.32*Math.cos(s.phase):-.11*drag)),15,h)
    return {feet,pelvis:s.pelvis,pitch:s.pitch,roll:s.roll,armPitch:s.armPitch,spread:s.spread,
      impact:s.impact,resistance:drag}
  }
  return {step,reset}
}
