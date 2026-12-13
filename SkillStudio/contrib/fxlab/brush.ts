import * as T from 'three'
import type {Skill} from '../../sdk/model.js'

import {vertexShader,fragmentShader} from './shader.js'
import type {Point} from '../../sdk/model.js'
export const Glaze={aura:1,glint:2,moon:3,shuttle:4} as const
export type Part='charge'|'body'|'trail'|'impact'|'status'
export function woven(s:Skill){
  return s.shape==='wing'||s.shape==='crystal'||(s.shape==='custom'&&s.form?.blade!=='petal')
}
type Section=(u:number,center:T.Vector3,half:T.Vector3)=>void
const stride=11
/** One dynamic mesh per editable part, independent of the number of strokes. */
export class Brush {
  private material=new T.ShaderMaterial({
    vertexShader,fragmentShader,depthTest:true,depthWrite:false,side:T.DoubleSide,
    transparent:true,forceSinglePass:true,
    uniforms:{coverage:{value:1},gain:{value:1},base:{value:new T.Color()},tip:{value:new T.Color()},shadow:{value:new T.Color()},clock:{value:0},energy:{value:0},silk:{value:0}}
  })
  readonly mesh=new T.Mesh(new T.BufferGeometry(),this.material)
  private used=0
  private indices=0
  private data!:T.InterleavedBuffer
  private index!:T.BufferAttribute
  private p=new T.Vector3()
  private h=new T.Vector3()
  constructor(readonly part:Part){
    this.mesh.name='FxLab/'+part
    this.mesh.userData.part=part
    this.mesh.frustumCulled=false
    this.mesh.renderOrder={charge:6,body:5,trail:3,impact:7,status:4}[part]
    this.allocate(512)
  }
  private allocate(vertices:number){
    const geo=new T.BufferGeometry()
    const data=new Float32Array(vertices*stride)
    const index=new Uint32Array(vertices*6)
    if(this.used){
      data.set(this.data.array.subarray(0,this.used*stride))
      index.set(this.index.array.subarray(0,this.indices))
    }
    this.data=new T.InterleavedBuffer(data,stride).setUsage(T.DynamicDrawUsage)
    this.index=new T.BufferAttribute(index,1).setUsage(T.DynamicDrawUsage)
    geo.setIndex(this.index)
    geo.setAttribute('position',new T.InterleavedBufferAttribute(this.data,3,0))
    geo.setAttribute('uv',new T.InterleavedBufferAttribute(this.data,2,3))
    geo.setAttribute('ink',new T.InterleavedBufferAttribute(this.data,4,5))
    geo.setAttribute('mode',new T.InterleavedBufferAttribute(this.data,2,9))
    this.mesh.geometry.dispose()
    this.mesh.geometry=geo
  }
  begin(){
    this.indices=this.used=0
    this.mesh.visible=false
  }
  private reserve(count:number){
    if(this.used+count>this.data.count)this.allocate(T.MathUtils.ceilPowerOfTwo(this.used+count))
  }
  private connect(k:number,w:number){
    const a=this.index.array
    a[this.indices++]=k-w;a[this.indices++]=k;a[this.indices++]=k-w+1
    a[this.indices++]=k;a[this.indices++]=k+1;a[this.indices++]=k-w+1
  }
  private write(x:number,y:number,z:number,u:number,v:number,seed:number,alpha:number,
                gold:number,loss:number,kind:number,r:number){
    const a=this.data.array
    let i=this.used++*stride
    a[i++]=x;a[i++]=y;a[i++]=z;a[i++]=u;a[i++]=v
    a[i++]=seed;a[i++]=alpha;a[i++]=gold;a[i++]=loss;a[i++]=kind;a[i]=r
  }
  stroke(n:number,seed:number,alpha:number,gold:number,loss:number,section:Section,columns=2){
    if(alpha<=.001||loss>=1)return
    const w=columns+1
    this.reserve((n+1)*w)
    const p=this.p,h=this.h
    for(let j=0;j<=n;j++){
      const u=j/n
      section(u,p,h)
      for(let i=0;i<w;i++){
        const v=i/columns,s=2*v-1
        if(j&&i<columns)this.connect(this.used,w)
        this.write(p.x+h.x*s,p.y+h.y*s,p.z+h.z*s,u,v,seed,alpha,gold,loss,0,0)
      }
    }
  }
  spark(kind:number,p:Point,r:number,alpha:number,gold=0,angle=0){
    if(alpha<=.001||r<=.001)return
    this.reserve(4)
    this.connect(this.used+2,2)
    for(let i=0;i<4;i++)this.write(p.x,p.y,p.z,i>>1,i%2,angle,alpha,gold,0,kind,r)
  }
  ground(p:Point,r:number,yaw:number,alpha:number,fan:boolean,pulse:number,loss:number,preview=false){
    if(alpha<=.001||r<=.001||loss>=1)return
    this.reserve(4)
    this.connect(this.used+2,2)
    for(let i=0;i<4;i++){
      const u=i>>1,v=i%2,x=(u*2-1)*r,z=(v*2-1)*r
      this.write(p.x+x*Math.cos(yaw)+z*Math.sin(yaw),p.y+.023,p.z+z*Math.cos(yaw)-x*Math.sin(yaw),
        u,v,0,alpha,pulse,loss,(fan?6:5)+(preview?2:0),r)
    }
  }
  end(s:Skill,t:number){
    const m=this.mesh,g=m.geometry
    g.setDrawRange(0,this.indices)
    m.visible=this.indices>0
    if(!m.visible)return
    m.userData.skillId=s.id
    m.userData.time=t
    const u=this.material.uniforms
    const color=this.part==='body'||this.part==='status'?s.color:s.look?.[this.part]??s.color
    u.base.value.set(color)
    u.tip.value.set(s.accent)
    u.shadow.value.copy(u.base.value).offsetHSL(woven(s)?-.073:.089,.08,-.075)
    // The ground sustain must not compete with the single contact accent.
    // Repeated SDK contacts have their own impact pass. Do not reflash the floor.
    const sustained=s.pattern==='field'&&(this.part==='body'||this.part==='trail')
    u.gain.value=sustained?.58-.24*T.MathUtils.smoothstep(t-s.release,0,.16):1
    // Spinning props carry the silhouette. Keep the parallel footprint readable
    // without tying its radius or luminance to propScale.
    u.coverage.value=sustained && s.spin ? .48 : 1
    u.energy.value=s.glow
    u.clock.value=t
    u.silk.value=Number(woven(s))
    this.data.clearUpdateRanges();this.index.clearUpdateRanges()
    this.data.addUpdateRange(0,this.used*stride);this.index.addUpdateRange(0,this.indices)
    this.data.needsUpdate=this.index.needsUpdate=true
    g.boundingSphere=null;g.boundingBox=null
  }
  dispose(){
    this.mesh.geometry.dispose()
    this.material.dispose()
    this.mesh.removeFromParent()
  }
}
