import * as T from 'three'
import {directing} from '../sdk/action.mjs'
const V=(...p)=>new T.Vector3(...p)
const {sin,cos,PI}=Math
const up=V(0,1,0)
const ramp=x=>Math.min(1,Math.max(0,x))
const color=(rgb,gain)=>new T.Color(rgb).multiplyScalar(gain)
const steps=54

// A ward is a presentation relationship. The host resolves the contact
// separately. Break the link on a confirmed impact, never on release.
export function wardState(take,frame){
  const links=[]
  for(const [guard,actor] of take.cast.entries()){
    if(!actor.wardBy)continue
    const caster=take.cast.findIndex(c=>c.id===actor.wardBy)
    if(caster<0||caster===guard)continue
    let broken=Infinity,power=0
    for(const c of take.cues){
      if(c.frame>frame)break
      if(!c.skill)continue
      const {arrival,result}=directing(take,c)
      const contact=c.frame+Math.round(arrival*take.fps)
      if(c.target===actor.wardBy&&result==='hit')broken=Math.min(broken,contact)
      if(c.target===actor.id&&result==='block')
        power=Math.max(power,Math.exp(-Math.abs(frame-contact)/(take.fps*.42)))
    }
    const age=(frame-broken)/take.fps
    if(age<.54)links.push({guard,caster,age,power})
  }
  return links
}

export function wardLights(scene,glow){
  const pool=[]
  function build(){
    const root=new T.Group()
    const positions=new T.BufferAttribute(new Float32Array((steps+1)*2*4*3),3)
    const colors=new T.BufferAttribute(new Float32Array(positions.array.length),3)
    const geo=new T.BufferGeometry(),index=[]
    geo.setAttribute('position',positions)
    geo.setAttribute('color',colors)
    for(let s=0;s<4;s++)for(let i=0;i<steps;i++){
      const j=2*((steps+1)*s+i)
      index.push(j,j+1,j+2,j+2,j+1,j+3)
    }
    geo.setIndex(index)
    const mat=new T.MeshBasicMaterial({vertexColors:true,transparent:true,side:T.DoubleSide,
      depthWrite:false,blending:T.AdditiveBlending})
    const arc=new T.Mesh(geo,mat)
    arc.frustumCulled=false;root.add(arc)
    const motes=Array.from({length:23},()=>{
      const spr=new T.Sprite(new T.SpriteMaterial({map:glow,transparent:true,
        depthWrite:false,blending:T.AdditiveBlending}))
      root.add(spr);return spr
    })
    scene.add(root)
    return {root,positions,colors,motes,mat}
  }
  return (take,frame,people,active)=>{
    pool.forEach(p=>p.root.visible=false)
    if(!active)return
    const time=frame/take.fps
    for(const [i,{guard,caster,age,power}] of wardState(take,frame).entries()){
      const {root,positions,colors,motes,mat}=pool[i]??=build()
      root.visible=true
      const p=people[caster],q=people[guard]
      const dir=q.at.clone().sub(p.at).normalize(),across=V().crossVectors(dir,up)
      const from=p.face.clone().lerp(p.at,.22).addScaledVector(dir,.19)
      const to=q.face.clone().lerp(q.at,.19).addScaledVector(dir,-.25)
      const f=ramp(age/.49),flash=age>=0?Math.exp(-age*9):0
      const gain=1+.7*power+flash
      mat.opacity=.85*(1-f)
      const point=(u,s)=>{
        const phase=u*PI*2.72+s*2-time*3
        const bulge=sin(u*PI)
        return from.clone().lerp(to,u)
          .addScaledVector(up,bulge*(.45+.12*power+sin(phase)*.09-.49*f))
          .addScaledVector(across,bulge*(.12*cos(phase)+.12+.39*f*sin(u*PI*4)))
      }
      for(let s=0;s<4;s++)for(let j=0;j<=steps;j++){
        let u=j/steps
        const gap=f*f*.43
        u+=gap*(u<.5?-1:1)*sin(u*PI)
        const x=point(u,s===3?0:s)
        const w=(s===3?.066:s?.009:.016)*gain
        const c=color(s===3?0x630b8e:s===1?0xb675ff:0xffae3d,s===3?.72:1.45+.63*sin(time*10-u*19))
        for(let h=0;h<2;h++){
          const n=2*(s*(steps+1)+j)+h
          positions.setXYZ(n,x.x,x.y+(h-.5)*w,x.z)
          colors.setXYZ(n,c.r*gain,c.g*gain,c.b*gain)
        }
      }
      positions.needsUpdate=colors.needsUpdate=true
      for(const [j,s] of motes.entries()){
        const u=j<2?j:(time*.54+j*.413)%1
        const x=point(u,j%3)
        if(j>1)x.y+=.07*sin(time*3+j)+f*(.41*sin(j)+.29)
        s.position.copy(x)
        s.scale.setScalar((j<2?.74:j%4?.082:.28)*gain*(1-f))
        s.material.color.copy(color(j%3?0xffb74e:0xb076ff,j<2?2:2.85))
      }
    }
  }
}
