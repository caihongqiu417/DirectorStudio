import * as T from 'three'
import type {Actor} from '../motion/index.js'
import type {Skill} from '../sdk/model.js'
import {sampleTurn} from '../sdk/turn.js'
import {meleePhase} from '../contrib/performance/index.js'

type Item='staff'|'fan'|'blade'
const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const up=v(0,1,0),tau=2*Math.PI
const gold=0xf3b754,ivory=0xffefbd,navy=0x28376b,blue=0x1886b8,mint=0x7cfff1
const select=(s:Skill):Item|undefined=>s.prop&&s.prop!=='none'?s.prop:undefined
const focus=(item:Item,time:number)=>item==='staff'?v(0,.83+.017*Math.sin(time*3.2),0)
  :item==='fan'?v(0,.494,.041):v(0,.88,0)

/** 同类装饰合批，一件道具不随羽片、镶边数量增加绘制次数。 */
class Shapes {
  private positions:number[]=[]
  private colors:number[]=[]
  add(g:T.BufferGeometry,color:number,position=v(),q=new T.Quaternion()){
    const attr=g.getAttribute('position'),p=v(),tint=new T.Color(color)
    for(let i=0;i<(g.index?.count??attr.count);i++){
      p.fromBufferAttribute(attr,g.index?g.index.getX(i):i).applyQuaternion(q).add(position)
      this.positions.push(p.x,p.y,p.z)
      this.colors.push(tint.r,tint.g,tint.b)
    }
    g.dispose()
  }
  beam(a:T.Vector3,b:T.Vector3,r:number,color:number,end=r){
    const dir=b.clone().sub(a)
    this.add(new T.CylinderGeometry(end,r,dir.length(),10),color,a.clone().lerp(b,.5),
      new T.Quaternion().setFromUnitVectors(up,dir.normalize()))
  }
  loop(p:T.Vector3,r:number,width:number,color:number,tilt=0){
    this.add(new T.TorusGeometry(r,width,7,44),color,p,new T.Quaternion().setFromAxisAngle(up,tilt))
  }
  gem(p:T.Vector3,x:number,y:number,color:number,angle=0,z=x){
    this.add(new T.OctahedronGeometry(1).scale(x,y,z),color,p,
      new T.Quaternion().setFromAxisAngle(v(0,0,1),angle))
  }
  // 以四条纵向棱线构成立体曲面，不依赖纹理或摄像机朝向。
  vane(color:number,steps:number,at:(u:number)=>[T.Vector3,T.Vector3,number]){
    let prev:T.Vector3[]=[]
    const tint=new T.Color(color)
    for(let i=0;i<=steps;i++){
      const [p,w,z]=at(i/steps)
      const ring=[p.clone().sub(w),p.clone().add(v(0,0,z)),p.clone().add(w),p.clone().sub(v(0,0,z))]
      if(i)for(let j=0;j<4;j++){
        const k=(j+1)%4
        for(const t of [prev[j],prev[k],ring[j],ring[j],prev[k],ring[k]]){
          this.positions.push(t.x,t.y,t.z)
          this.colors.push(tint.r,tint.g,tint.b)
        }
      }
      prev=ring
    }
  }
  finish(group:T.Group,lit:boolean){
    if(!this.positions.length)return
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.positions,3))
    g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3))
    g.computeVertexNormals()
    const common={vertexColors:true,side:T.DoubleSide}
    const m=lit?new T.MeshStandardMaterial({...common,roughness:.41,metalness:.23})
      :new T.MeshBasicMaterial({...common,toneMapped:false})
    const mesh=new T.Mesh(g,m)
    mesh.receiveShadow=lit
    group.add(mesh)
  }
}

function moon(s:Shapes,light:Shapes){
  const center=v(0,.83)
  s.beam(v(0,-.318),v(0,.63),.019,navy,.024)
  s.beam(v(0,-.32),v(0,-.239),.028,gold,.022)
  s.gem(v(0,-.339),.036,.07,blue)
  for(const y of [-.247,-.096,.102,.47,.538,.606]){
    s.beam(v(0,y-.011),v(0,y+.011),.03,gold)
  }
  s.gem(v(0,.598),.059,.115,gold)
  for(const side of [-1,1]){
    s.gem(v(0,.598,side*.041),.033,.063,blue)
    light.gem(v(0,.598,side*.055),.013,.039,mint)
    for(let i=0;i<2;i++){
      s.vane(i?ivory:gold,15,u=>{
        const tip=Math.sin(u*Math.PI)**.61
        const point=v(side*(.021+u*(i?.125:.203)-.035*tip),.51+u*(i?.158:.196))
        return [point,v(.034*tip,-side*.017*tip),.023*tip]
      })
    }
    light.beam(v(side*.018,.118,.012),v(side*.019,.455,.012),.0032,0x56cdec)
  }
  s.loop(center,.182,.008,gold)
  light.loop(center,.151,.0035,0xc7fff8)
  for(const side of [-1,1])s.vane(side===1?gold:ivory,32,u=>{
    const a=Math.PI*(1.5+side*u*.858),bulge=Math.cos(u*1.56)**1.3
    const d=v(Math.cos(a),Math.sin(a))
    return [center.clone().addScaledVector(d,.225-.021*u),d.multiplyScalar(.055*bulge),.038*bulge]
  })
  light.gem(v(0,1.036),.025,.06,ivory)
  for(const side of [-1,1]){
    s.gem(v(side*.225,.83),.047,.063,blue)
    light.gem(v(side*.228,.83,.039),.024,.037,mint)
    s.beam(v(side*.238,.803),v(side*.25,.662),.0036,ivory)
    light.gem(v(side*.25,.651),.014,.042,0x95edff)
  }
}

function feathers(s:Shapes,light:Shapes){
  s.beam(v(0,-.121),v(0,.165),.029,navy)
  s.gem(v(0,-.127),.037,.059,gold)
  for(let i=-5;i<=5;i++){
    const a=i*.217,d=v(Math.sin(a),Math.cos(a)),normal=v(d.y,-d.x)
    const len=.572-.052*Math.abs(i)/5
    const at=(u:number)=>v(0,.101,.004*i).addScaledVector(d,len*u).addScaledVector(normal,.056*u*u)
    s.vane(i%2?0x287795:0x305a8d,13,u=>[at(u),normal.clone().multiplyScalar(.072*Math.sin(u*Math.PI)**.69),.019*Math.sin(u*Math.PI)])
    for(const sign of [-1,1]){
      const depth=(t:number,h:number)=>at(t).addScaledVector(v(0,0,sign),h)
      s.vane(i%2?0x40d6d0:0x45a5db,9,u=>[depth(.42+.575*u,.015),normal.clone().multiplyScalar(.048*Math.sin(u*Math.PI)),.008])
      s.beam(depth(.08,.018),depth(.76,.023),.008,gold,.004)
      s.gem(depth(.81,.023),.032,.069,gold,-a,.008)
      s.gem(depth(.81,.031),.022,.05,navy,-a,.006)
      light.gem(depth(.82,.037),.009,.026,mint,-a,.006)
    }
  }
  s.gem(v(0,.14),.084,.103,gold)
  for(const side of [-1,1])light.gem(v(0,.14,side*.067),.038,.06,mint)
}

// 悬浮光形，交缠的极光带和星点从掌心向上舒展。
function aurora(s:Shapes,light:Shapes){
  for(let i=0;i<4;i++){
    const angle=tau*i/4
    const at=(u:number)=>{
      const d=.115*Math.sin(Math.PI*u)**.64
      return v(d*Math.cos(angle+u*4.4),.021+.87*u,d*.67*Math.sin(angle+u*4.4))
    }
    light.vane([0x8ab7ff,0x6955ff,0xc681ff,0xa3fff7][i],24,u=>{
      const taper=Math.sin(u*Math.PI)**.72
      return [at(u),v(taper*(i===1?.043:.021)),taper*.018]
    })
    light.gem(at(.25+i*.17),.023,.077,0xf4e7ff)
  }
  light.gem(v(0,.46),.028,.46,0xe4ffff)
  s.loop(v(0,.17),.13,.009,0xffdf91,.27)
  light.loop(v(0,.17),.105,.004,0xfffbcc,-.46)
  for(const sign of [-1,1]){
    light.gem(v(sign*.157,.17),.023,.052,ivory)
    light.gem(v(sign*.135,.41),.011,.037,0xa3faff)
  }
}

function make(item:Item){
  const root=new T.Group(),star=new T.Group()
  const s=new Shapes(),light=new Shapes()
  const fill={staff:moon,fan:feathers,blade:aurora}[item]
  fill(s,light)
  s.finish(root,true)
  light.finish(root,false)
  if(item==='staff'){
    const jewel=new Shapes(),shine=new Shapes()
    jewel.gem(v(),.094,.143,0x3edff4)
    jewel.gem(v(),.068,.12,0x556bff,.32)
    for(const side of [-1,1])shine.gem(v(0,0,side*.071),.032,.086,0xc5ffff)
    jewel.finish(star,true)
    shine.finish(star,false)
  }
  const aura=new T.ShaderMaterial({
    transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    uniforms:{tint:{value:new T.Color(item==='blade'?0xa78fff:0x4ddfff)},extent:{value:item==='fan'?.125:.24}},
    vertexShader:`varying vec2 p; uniform float extent; void main(){
      p=uv*2.-1.;vec4 c=modelViewMatrix*vec4(0.,0.,0.,1.);
      c.xy+=p*extent*length(modelViewMatrix[0].xyz);
      gl_Position=projectionMatrix*c;}`,
    fragmentShader:`varying vec2 p; uniform vec3 tint; void main(){
      float f=1.-smoothstep(0.,1.,length(p));
      gl_FragColor=vec4(tint,.58*f*f);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  })
  const halo=new T.Mesh(new T.PlaneGeometry(.01,.01),aura)
  halo.name='Prop/spark'
  halo.frustumCulled=false
  star.add(halo)
  root.add(star)
  root.name='Held/'+item
  return {root,star}
}

type Grip={slot?:T.Object3D;wrist?:T.Object3D;knuckle?:T.Object3D}
const rigCache=new WeakMap<Actor,Record<'left'|'right',Grip>>()
function grip(actor:Actor,hand:'left'|'right'){
  let anchors=rigCache.get(actor)
  if(!anchors){
    const find=(suffix:string)=>({
      slot:actor.root.getObjectByName('handslot_'+suffix),
      wrist:actor.root.getObjectByName('hand_'+suffix),
      knuckle:actor.root.getObjectByName('middle_01_'+suffix)
    })
    anchors={left:find('l'),right:find('r')}
    rigCache.set(actor,anchors)
  }
  return anchors[hand]
}

/** 直接读取完成采样的手掌与骨骼。预计算发射点时只求变换，不影响场上持物。 */
function mount(actor:Actor,s:Skill,item:Item,time:number){
  const hand=s.hand==='left'?'left':'right',side=hand==='left'?1:-1
  const p=actor.point(hand),rot=actor.root.getWorldQuaternion(new T.Quaternion())
  const {slot,wrist,knuckle}=grip(actor,hand)
  // 前伸时略向施法方向展开，收回时重新直立。偏转取自当前掌心相对胸廓的距离，
  // 使同一时刻的发射预计算、倒拖和切入连招拥有完全相同的物件姿态。
  const reach=p.clone().sub(actor.point('chest')).dot(v(0,0,1).applyQuaternion(rot))
  const advance=T.MathUtils.smoothstep(reach,-.165,.485)
  const outward=(item==='fan'?.5:.36)*(1-advance)+.02
  const y=v(side*outward,1,.07+1.16*advance).applyQuaternion(rot).normalize()
  // 无指骨的角色提供掌内插槽。可动手指角色由腕到指根的轴确定掌平面。
  if(slot){
    const dir=v().setFromMatrixColumn(slot.matrixWorld,1).normalize()
    y.lerp(dir,.28).normalize()
  }else if(wrist&&knuckle){
    const fingers=knuckle.getWorldPosition(v()).sub(wrist.getWorldPosition(v())).normalize()
    y.addScaledVector(fingers,-.39*y.dot(fingers)).normalize()
  }
  const melee=item==='blade'&&s.melee&&s.action==='sweep'&&!s.animation&&!s.spin?s.melee:undefined
  if(melee){
    const {phase,open,arcWidth:width,arcHeight:vertical}=meleePhase(melee,time,s.release,s.release+s.recovery,s.expression?.amplitude)
    // 用最终掌心和角色本地的胸高参考点定向。即使角色已转身、换位，也沿用同一出手平面。
    const aim=actor.root.localToWorld(v(0,1.30,1.45)).sub(p).applyQuaternion(rot.clone().invert())
    const yaw=Math.atan2(aim.x,aim.z)-side*width*phase*1.68
    const pitch=Math.atan2(aim.y,Math.hypot(aim.x,aim.z))+vertical*phase*1.36
    const dir=v(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).applyQuaternion(rot)
    const arc=new T.Quaternion().setFromUnitVectors(y,dir)
    y.applyQuaternion(new T.Quaternion().slerp(arc,open)).normalize()
  }else if(s.spin){
    const pivot=sampleTurn(s,time)
    const radial=p.clone().sub(actor.point('chest')).setY(.11+.08*Math.sin(pivot.angle)).normalize()
    y.lerp(radial,pivot.weight*.94).normalize()
  }
  const x=v(.76,0,-side*.65).applyQuaternion(rot)
  if(melee)x.copy(v(1,0,0).applyQuaternion(rot)).applyQuaternion(
    new T.Quaternion().setFromUnitVectors(up.clone().applyQuaternion(rot),y))
  x.addScaledVector(y,-x.dot(y)).normalize()
  const z=v().crossVectors(x,y).normalize()
  const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z))
  const w=s.spin?T.MathUtils.smoothstep(time,s.release-.08,s.release+.09)*(1-T.MathUtils.smoothstep(time,s.release+s.duration-.09,s.release+s.duration+.08)):0
  const scale=actor.root.getWorldScale(v()).y*(slot?.84:1)*T.MathUtils.lerp(1,s.propScale??1,w)
  return {p,q,scale}
}

export class HeldProps {
  readonly root=new T.Group()
  private readonly assets=new Map<Item,ReturnType<typeof make>>()
  constructor(parent:T.Object3D){
    parent.add(this.root)
  }
  point(actor:Actor,s:Skill,time:number):T.Vector3{
    const item=select(s)
    if(!item)return actor.point(s.hand)
    const {p,q,scale}=mount(actor,s,item,time)
    return focus(item,time).multiplyScalar(scale).applyQuaternion(q).add(p)
  }
  update(actor:Actor|undefined,s:Skill|undefined,time:number,blend?:{skill:Skill,time:number,weight:number}){
    const item=s&&select(s)
    this.root.visible=!!item&&!!actor
    if(!actor||!s||!item)return
    let asset=this.assets.get(item)
    if(!asset){
      asset=make(item)
      this.root.add(asset.root)
      this.assets.set(item,asset)
    }
    for(const [key,model] of this.assets)model.root.visible=key===item
    const pose=mount(actor,s,item,time)
    if(blend&&blend.weight>0&&select(blend.skill)===item){
      // 掌心已由上游骨骼混合求出，在同一只手上只需要混合道具的朝向和缩放。
      const previous=mount(actor,blend.skill,item,blend.time)
      const w=T.MathUtils.clamp(blend.weight,0,1)
      pose.q.slerp(previous.q,w)
      pose.scale=T.MathUtils.lerp(pose.scale,previous.scale,w)
    }
    this.root.position.copy(pose.p)
    this.root.quaternion.copy(pose.q)
    this.root.scale.setScalar(pose.scale)
    asset.star.position.copy(focus(item,time))
    asset.star.rotation.y=time*1.7
    this.root.updateMatrixWorld(true)
  }
  dispose(){
    this.root.removeFromParent()
    this.root.traverse(o=>{
      if(o instanceof T.Mesh){o.geometry.dispose();o.material.dispose()}
    })
    this.assets.clear()
  }
}
