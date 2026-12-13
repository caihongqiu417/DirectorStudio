import * as T from 'three'
import type {Contact,Point,Skill} from '../sdk/model.js'
import {inkPalette} from '../vfx/ink.js'
import {clamp,noise,smooth} from '../vfx/forms.js'

export interface ContactLayer {
  skill:Skill
  time:number
  contacts:Contact[]
  center:Point
  /** 可选的接触时地面高度（米）和来向速度（世界米/秒），不要传当前帧的浮空高度。 */
  floorAt?:(hit:Contact)=>number
  incoming?:(hit:Contact)=>Point|undefined
}

const limit=12,steps=6,maxChips=8
// 每个接触四道薄风、最多八块三面碎屑，所有图层共用一次提交。
const vertices=limit*(4*steps*6+maxChips*9)
const material=()=>new T.MeshBasicMaterial({
  transparent:true,vertexColors:true,side:T.DoubleSide,forceSinglePass:true,
  depthTest:true,depthWrite:false,blending:T.NormalBlending,toneMapped:false
})

export class ContactFx {
  readonly root=new T.Group()
  private readonly mesh=new T.Mesh(new T.BufferGeometry(),material())
  private readonly data=new T.InterleavedBuffer(new Float32Array(vertices*7),7)
  private readonly earth=new T.Color(0x867974)
  private readonly dust=new T.Color()
  private readonly edge=new T.Color()
  private used=0
  constructor(){
    const mesh=this.mesh
    mesh.name='ContactFx/ground'
    mesh.userData.part='impact'
    mesh.frustumCulled=false
    mesh.raycast=()=>{}
    mesh.renderOrder=2
    mesh.visible=false
    this.data.setUsage(T.DynamicDrawUsage)
    mesh.geometry.setAttribute('position',new T.InterleavedBufferAttribute(this.data,3,0))
    mesh.geometry.setAttribute('color',new T.InterleavedBufferAttribute(this.data,4,3))
    this.root.add(mesh)
  }
  update(layers:readonly ContactLayer[]){
    this.used=0
    // 一处接触只保留最近一次反馈。爆发多弹与同次扩散不会在脚下叠成白片。
    const recent=new Map<number,{layer:ContactLayer;hit:Contact;age:number}>()
    for(const layer of layers){
      if(!layer.skill.impact)continue
      for(const hit of layer.contacts){
        const age=layer.time-hit.time
        if(hit.target<0||hit.immune||hit.secondary||age<0||age>=.4)continue
        if(age<(recent.get(hit.target)?.age??Infinity))recent.set(hit.target,{layer,hit,age})
      }
    }
    for(const {layer,hit,age} of [...recent.values()].sort((a,b)=>a.age-b.age).slice(0,limit)){
      this.stamp(layer,hit,age)
    }
    this.mesh.visible=this.used>0
    this.mesh.geometry.setDrawRange(0,this.used/7)
    this.data.clearUpdateRanges()
    if(this.used){
      this.data.addUpdateRange(0,this.used)
      this.data.needsUpdate=true
    }
  }
  private stamp(layer:ContactLayer,hit:Contact,age:number){
    const {skill:s,center}=layer,p=hit.pos
    const incoming=layer.incoming?.(hit)
    const dx=incoming?.x??p.x-center.x,dz=incoming?.z??p.z-center.z
    const length=Math.hypot(dx,dz)
    if(length<1e-6)return
    const x=dx/length,z=dz/length
    const floor=layer.floorAt?.(hit)??center.y
    const speed=clamp((incoming?length:s.speed)/22)
    const force=smooth((Math.sqrt(s.power*(s.expression?.weight??1))-.58)/.98)
    const u=age/(.22+.16*force)
    if(u>=1)return
    const spread=1-(1-u)**3
    const reach=(.33+.48*force)*(.82+.33*speed)
    const seed=hit.shot*43+hit.target*17
    const ink=s.expression?.shade==='ink'
    const {dust,edge}=this
    dust.set(s.look?.impact??s.color)
    edge.set(s.accent)
    if(ink)inkPalette(dust,edge)
    else {dust.lerp(this.earth,.57);edge.lerp(dust,.53)}
    const put=(ahead:number,side:number,h:number,c:T.Color,a:number)=>{
      const v=this.data.array
      let j=this.used
      v[j++]=p.x+x*ahead+z*side;v[j++]=floor+h;v[j++]=p.z+z*ahead-x*side
      v[j++]=c.r;v[j++]=c.g;v[j++]=c.b;v[j++]=a
      this.used=j
    }
    // 风从双脚两侧掠过。中央通道留空，不向脚下刷整片颜色。
    const fade=(ink?.68:.42)*(1-smooth(u*1.4))*(.63+.37*force)
    if(fade>.002)for(let i=0;i<4;i++){
      const sign=i%2?1:-1,outer=i>1
      const run=reach*(outer?.66:1)*(.86+.2*noise(seed+i))
      const vertex=(j:number,side:number)=>{
        const f=j/steps,k=Math.sin(f*Math.PI)
        const ahead=run*(.09+spread*.72+f*(.27+.28*spread))
        const offset=(outer?.354:.284)+run*(.32*spread+f*(outer?.37:.19))
        const width=k*(outer?.022:.046)*(.8+force*.5)
        put(ahead,sign*(offset+side*width),.012+.019*k*(1-u),side>0?edge:dust,fade*k*(side>0?.58:1))
      }
      for(let j=0;j<steps;j++){
        vertex(j,-1);vertex(j,1);vertex(j+1,-1)
        vertex(j+1,-1);vertex(j,1);vertex(j+1,1)
      }
    }
    const count=3+Math.round(force*(maxChips-3))
    for(let i=0;i<count;i++){
      const n=seed+i*7,t=u/(.69+.31*noise(n+1))
      if(t>=1)continue
      const ahead=.034+reach*t*(.54+.67*noise(n+2))
      const side=(i%2?1:-1)*(.278+.068*noise(n)+t*(.14+.22*noise(n+3)))
      const h=.017+4*t*(1-t)*(.045+.104*force)*(.55+.45*noise(n+4))
      const w=(.012+.015*force)*(.67+.44*noise(n+5))*(1-t*t)
      const a=(ink?.92:.8)*(1-smooth((t-.57)/.43))
      // 三角薄片沿抛物线飞离，前端随上升和落地转动。
      const tip=()=>put(ahead+w*1.8,side,h+w*.59*(1-2*t),edge,a)
      const left=()=>put(ahead-w,side-w,h,dust,a)
      const right=()=>put(ahead-w,side+w,h,dust,a)
      const peak=()=>put(ahead-w*.35,side,h+w*1.2,dust,a)
      left();peak();tip();right();peak();tip();left();right();peak()
    }
  }
  dispose(){
    this.root.removeFromParent()
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
