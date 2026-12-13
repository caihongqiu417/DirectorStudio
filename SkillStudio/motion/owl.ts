import * as T from 'three'
import type {Actor,Anchor,Pose} from './index'
import {armDirections} from './import'

type XYZ=[number,number,number]
const {clamp,smoothstep,lerp}=T.MathUtils
const ease=(x:number)=>smoothstep(x,0,1)
const ink=0x162041,plum=0x37305a,blue=0x355286,teal=0x328d9c,ice=0x77ffed
const copper=0xab5030,honey=0xf6ad44,straw=0xffdc91,snow=0xfff1d4

/** One indexed, vertex-coloured surface per articulated part. Each feather has
 * a convex cross section, a swept shaft and a thin edge towards the tip. */
class Surface {
  private points:number[]=[]
  private colors:number[]=[]
  private triangles:number[]=[]
  private add(p:T.Vector3,color:T.Color) {
    this.points.push(p.x,p.y,p.z)
    this.colors.push(color.r,color.g,color.b)
  }
  oval(center:XYZ,radii:XYZ,color:number,tilt=0,segments=16){
    const g=new T.SphereGeometry(1,segments,Math.max(6,Math.floor(segments*.68)))
    g.scale(...radii).rotateZ(tilt).translate(...center)
    const pos=g.getAttribute('position'),tint=new T.Color(color),v=new T.Vector3()
    const start=this.points.length/3
    for(let i=0;i<pos.count;i++)this.add(v.fromBufferAttribute(pos,i),tint)
    for(const i of g.index!.array)this.triangles.push(start+i)
    g.dispose()
  }
  feather(start:XYZ,end:XYZ,width:number,color:number,tip:number,curve=0,normal:XYZ=[0,0,1]){
    const from=new T.Vector3(...start),to=new T.Vector3(...end)
    const axis=to.clone().sub(from).normalize()
    const side=new T.Vector3(...normal).cross(axis).normalize()
    const face=axis.clone().cross(side)
    const steps=[0,.19,.47,.78,.94,1],radii=[.22,.83,1,.66,.29,.012]
    const n=8,offset=this.points.length/3
    for(const [k,t] of steps.entries()){
      const middle=from.clone().lerp(to,t).addScaledVector(side,4*t*(1-t)*curve)
      const base=new T.Color(color).lerp(new T.Color(tip),ease((t-.44)*2.4))
      for(let j=0;j<n;j++){
        const theta=j*2*Math.PI/n,d=width*radii[k]
        const v=middle.clone().addScaledVector(side,d*Math.cos(theta))
          .addScaledVector(face,d*.37*Math.sin(theta))
        this.add(v,base.clone().multiplyScalar(j===2?1.15:1))
        if(!k)continue
        const a=offset+(k-1)*n+j,b=offset+(k-1)*n+(j+1)%n
        this.triangles.push(a,b,a+n,b,b+n,a+n)
      }
    }
  }
  attach(parent:T.Object3D,material:T.Material,name:string){
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(this.points,3))
    geometry.setAttribute('color',new T.Float32BufferAttribute(this.colors,3))
    geometry.setIndex(this.triangles)
    geometry.computeVertexNormals()
    const mesh=new T.Mesh(geometry,material)
    mesh.name=name
    parent.add(mesh)
    return mesh
  }
}
function mount(parent:T.Object3D,name:string,x:number,y:number,z:number){
  const node=new T.Group()
  node.name=name
  parent.add(node)
  node.position.set(x,y,z)
  return node
}

/** A small airborne familiar. The editor treats each wing brooch as a palm. */
export function owlActor():Actor {
  const root=new T.Group()
  root.name='owl'
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.73,metalness:.09})
  const body=mount(root,'breast',0,.94,0)
  const neck=mount(body,'neck',0,.26,.035)
  const tail=mount(body,'fan',0,-.12,-.16)
  const chest=mount(body,'chest',0,.025,.165)
  const feet=mount(body,'talons',0,-.325,.062)
  const torso=new Surface(),mask=new Surface(),eyes=new Surface(),fan=new Surface()
  torso.oval([0,-.038,0],[.273,.32,.246],plum)
  torso.oval([0,-.05,.074],[.23,.265,.198],straw)
  for(const sign of [-1,1]){
    for(let j=0;j<3;j++){
      const x=sign*(.038+j*.061)
      torso.feather([x,.078,.24-j*.012],[x*1.08,-.218+j*.045,.242-j*.033],.05,snow,honey,-sign*.012)
    }
    torso.feather([0,.032,.275],[sign*.32,.138,.045],.068,copper,honey,sign*-.024)
    torso.feather([0,.061,.277],[sign*.318,.171,.052],.044,honey,straw,sign*-.024)
    torso.oval([sign*.119,-.253,.022],[.087,.096,.083],blue)
    for(let j=-1;j<=1;j++){
      const x=sign*.119+j*.037
      torso.oval([x,-.305,.082],[.025,.046,.052],honey,0,9)
      torso.feather([x,-.314,.113],[x,-.368,.132],.021,copper,ink)
    }
  }
  torso.oval([0,.028,.29],[.091,.096,.03],honey)
  torso.oval([0,.028,.313],[.062,.069,.029],teal)
  torso.oval([0,.033,.328],[.043,.054,.022],ice,0,8)
  for(let i=-3;i<=3;i++){
    const end:XYZ=[i*.105,-.28+Math.abs(i)*.049,-.55+Math.abs(i)*.053]
    fan.feather([i*.043,0,0],end,.083,i%2?blue:teal,i%2?straw:honey,i*.009,[0,1,0])
  }
  mask.oval([0,.065,0],[.355,.299,.29],ink)
  mask.oval([0,.13,-.023],[.353,.27,.28],blue)
  for(const d of [-1,1]){
    // Two swept crests, warm facial discs and a dark border read in silhouette.
    mask.feather([d*.156,.18,-.035],[d*.383,.5,-.135],.127,blue,teal,-d*.043)
    mask.feather([d*.173,.2,.017],[d*.36,.483,-.063],.073,honey,straw,-d*.02)
    mask.oval([d*.135,.054,.157],[.201,.198,.115],snow,d*-.18)
    mask.oval([d*.139,.075,.243],[.128,.138,.047],copper)
    eyes.oval([d*.142,0,.263],[.118,.122,.053],ink)
    eyes.oval([d*.146,.003,.285],[.092,.1,.05],honey)
    eyes.oval([d*.143,.012,.303],[.068,.083,.043],ink)
    eyes.oval([d*.143-.021,.049,.341],[.022,.022,.011],0xffffff,0,9)
    eyes.oval([d*.143+.026,-.019,.341],[.009,.009,.006],ice,0,8)
    mask.feather([d*.028,.184,.293],[d*.343,.266,.144],.047,straw,snow,d*.026)
    for(let j=0;j<3;j++){
      mask.feather([d*.24,.077-j*.041,.15],[d*(.41-j*.028),.068-j*.074,.018],
        .048,j===1?honey:teal,j===1?straw:blue,d*.018)
    }
  }
  mask.feather([0,.092,.309],[0,-.057,.357],.057,honey,copper)
  mask.feather([0,.153,.296],[0,.357,.148],.051,teal,honey)
  torso.attach(body,material,'breastplate')
  fan.attach(tail,material,'tail feathers')
  mask.attach(neck,material,'facial disc')
  const gaze=eyes.attach(neck,material,'eyes')
  gaze.position.y=.075
  const wings=(['left','right'] as const).map((side,index)=>{
    const d=index?-1:1
    const shoulder=mount(body,side+' shoulder',d*.214,.043,0)
    shoulder.scale.x=d
    const arm=mount(shoulder,side+' wing',0,0,0)
    const elbow=mount(arm,side+' elbow',.296,.026,0)
    const pin=mount(elbow,side,.072,.043,.089)
    const upper=new Surface(),lower=new Surface()
    upper.oval([.121,.004,0],[.227,.113,.109],blue,.12)
    for(let i=0;i<4;i++){
      upper.feather([.036+i*.059,.042,.024],[.14+i*.084,-.296+i*.028,-.145],
        .071,teal,straw,.029)
    }
    upper.feather([-.037,.073,.045],[.317,.106,.05],.038,honey,straw,.027)
    for(let i=0;i<6;i++){
      lower.feather([.015,-.037+i*.02,0],[.203+i*.088,-.37+i*.102,-.202+i*.033],
        .079,i%2?blue:ink,i<3?teal:straw,.048)
    }
    for(let i=0;i<4;i++){
      lower.feather([.034,.042,.034],[.239+i*.076,-.164+i*.075,-.027+i*.021],
        .057,i%2?teal:blue,i%2?ice:honey,.041)
    }
    lower.feather([-.034,.052,.031],[.518,.155,.037],.044,copper,honey,.034)
    lower.oval([.072,.043,.056],[.091,.086,.049],honey)
    lower.oval([.072,.043,.088],[.056,.058,.039],ice,0,9)
    upper.attach(arm,material,side+' coverts')
    lower.attach(elbow,material,side+' primaries')
    return {d,side,arm,elbow,pin}
  })
  const world=(object:T.Object3D)=>object.getWorldPosition(new T.Vector3())
  function point(k:Anchor):T.Vector3{
    if(k==='center')return world(wings[0].pin).lerp(world(wings[1].pin),.5)
    return world(k==='chest'?chest:k==='feet'?feet:wings[k==='left'?0:1].pin)
  }
  function sample(p:Pose){
    const end=Math.max(.01,p.duration),release=clamp(p.release,.005,end-.005)
    const frozen=p.action==='frozen',hit=p.action==='hit',step=p.action==='move'
    const cast=!p.motion&&['cast','sweep','gather','leap'].includes(p.action)
    const t=frozen?Math.min(p.time,.12):p.time
    const phase=2*Math.PI*(step?1.9:1.44)*t
    const beat=Math.sin(phase),lag=Math.sin(phase-.68)
    const contact=Math.min(.092,end*.42)
    const weight=frozen?ease(t/.085):hit?ease(t/contact)*(1-ease((t-contact)/(end-contact))):0
    const u=t/release,v=(t-release)/(end-release)
    const focus=cast?ease(u/.57)*(1-ease(v/.91)):0
    const wind=cast?ease(u/.42)*(1-ease((u-.43)/.57)):0
    const gather=p.action==='gather'?wind:0
    const push=cast?ease((u-.51)/.49)*(1-ease((v-.055)/.87)):0
    const lift=p.action==='leap'&&cast?ease((u-.16)/.84)*(1-ease(v/.8)):0
    const power=clamp(p.power,.5,1.5)
    const signed=p.hand==='left'?1:p.hand==='right'?-1:0
    const turn=(p.action==='sweep'?.56:.13)*signed*(wind-push)
    const flutter=1-.91*focus
    const glide=step?clamp(Math.abs(p.speed??1)/3,0,1):0
    body.position.set(.029*Math.sin(phase*.5)*flutter,.93+.038*Math.cos(phase)*flutter
      +lift*.69-.087*wind+.061*push-.05*weight,.095*push*power-.108*weight)
    body.rotation.set(.064*lag*flutter+.28*glide-.16*wind+.133*push*power-.38*weight,
      turn,.052*beat*flutter+.18*weight-.068*signed*push,'YXZ')
    neck.rotation.set(-body.rotation.x*.66-.115*push+.065*wind,-turn*.8,-body.rotation.z*.59)
    tail.rotation.set(.14*lag-.32*glide+.43*weight,-turn*.42,.066*beat)
    gaze.scale.y=1-.92*ease(1-Math.abs((t%2.8)-1.86)/.093)-.47*weight
    const imported=p.motion?armDirections(p.motion,t):undefined
    for(const {arm,elbow,side,d} of wings){
      const active=side===p.hand||p.hand==='center'
      const swing=active?push:push*.16
      const sideBeat=Math.sin(phase+d*.13)
      let yaw=.68+.25*glide+.4*wind-1.91*gather-swing*(1.92+.34*(power-1))+.37*weight
      let pitch=-.14+.37*sideBeat*flutter+.47*wind-.57*gather+.24*swing-.23*weight
      if(imported){
        const dir=imported[side]
        yaw=lerp(yaw,-Math.atan2(dir.z,Math.max(.18,d*dir.x)),imported.weight)
        pitch=lerp(pitch,clamp(Math.asin(clamp(dir.y,-1,1)),-.68,1.06),imported.weight)
      }
      arm.rotation.set(-.18*lag*flutter,yaw,pitch,'YXZ')
      elbow.rotation.set(.15*beat*flutter,.34+.19*wind-.53*swing-.82*gather,-.22+.23*lag*flutter+.39*swing,'YXZ')
    }
    material.emissive.setHex(frozen?0x69dfff:0xff7041)
    material.emissiveIntensity=p.showFx===false?0:weight*(frozen?.57:.25)
    root.updateWorldMatrix(true,true)
  }
  sample({time:0,action:'idle',release:.5,duration:1,power:1,hand:'center'})
  return {root,sample,point,dispose(){
    root.removeFromParent()
    root.traverse(o=>{if(o instanceof T.Mesh)o.geometry.dispose()})
    material.dispose()
  }}
}
