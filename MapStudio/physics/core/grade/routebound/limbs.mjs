import {dist} from '../../../actors/math.mjs'

const check=(v,m)=>{if(!v)throw Error(m)}

// Radius of a ball tangent to a piecewise-linear body of revolution.
// The profile is ordered from hip to knee or knee to ankle. Distances
// along and across the bone are both in metres.
export function supportRadius(center,profile,radial=0){
  let best=Math.min(center-profile[0][0],profile.at(-1)[0]-center)
  for(let i=1;i<profile.length;i++){
    const [a,r]=profile[i-1],[b,s]=profile[i],dx=b-a,dy=s-r
    const t=Math.max(0,Math.min(1,((center-a)*dx-(r-radial)*dy)/(dx*dx+dy*dy)))
    best=Math.min(best,Math.hypot(a+t*dx-center,r+t*dy-radial))
  }
  return best
}

export function shells(length,profile,pitch=.024){
  check(length>0&&pitch>0&&profile.length>=2&&profile.every(([x,r],i)=>
    Number.isFinite(x)&&Number.isFinite(r)&&r>0&&(!i||x>profile[i-1][0])),'腿段轮廓无效')
  const count=Math.ceil(length/pitch)
  check(count>1&&count<=32,'腿段密度超出允许范围')
  const shapes=Array.from({length:count+1},(_,i)=>{
    const p=length*i/count,radius=supportRadius(p,profile)
    check(radius>0,'轮廓必须覆盖两端骨点')
    return {type:'sphere',radius,offset:[0,p-length/2,0],weight:radius**2*((i===0||i===count) ? .5 : 1)}
  })
  // The two shoulders of a blunt profile need a radial ring. Otherwise
  // the only inscribed axial sphere touching a horizontal lip is too small.
  for(const [x,r] of [profile[1],profile.at(-2)]){
    const p=x+(x<length*.5?1:-1)*r*.14
    const radial=r*.63,radius=supportRadius(p,profile,radial)
    for(let i=0;i<12;i++){
      const phi=i*Math.PI/6
      shapes.push({type:'sphere',radius,offset:[radial*Math.cos(phi),p-length*.5,
        radial*Math.sin(phi)],weight:radius**2/12})
    }
  }
  return shapes
}

// This adapter models only the rehearsal mannequin from terrain/geometry.
// Approximate each elliptical ring with its mean radius. Never scale
// an unknown character's clothing based only on leg length.
export function rehearsal(take,id,{share=.5,pitch=.024,knee=false,joint=false}={}){
  check(share>=.2&&share<=.8,'大腿预算占比无效')
  const rigid=structuredClone(take.systems.rigid),parts=rigid.proxies
  const j=take.frames[0].actors.find(a=>a.id===id).joints
  const scale=(dist(j.LeftThigh,j.LeftShin)+dist(j.LeftShin,j.LeftFoot))/.82
  const rings=[[0,.09],[.06,.72],[.2,.92],[.42,1],[.77,.85],[.94,.72],[1,.09]]
  for(const side of ['Left','Right']){
    const select=key=>parts.filter(p=>p.actor===id&&p.joint===side+key)
    check(!select('Thigh').length&&select('Shin').length===1,'大腿已装配或小腿不唯一')
    const shin=select('Shin')[0]
    check(shin.end===side+'Foot'&&shin.shapes?.length===1&&shin.shapes[0].type==='capsule','需要原有胫骨胶囊')
    const mass=shin.mass??1.5,maxForce=shin.maxForce??300,maxTorque=shin.maxTorque??20
    const thigh={...shin,id:JSON.stringify(['joint',id,side+'Thigh',side+'Shin']),joint:side+'Thigh',end:side+'Shin'}
    parts.push(thigh)
    for(const [body,budget,width] of [[thigh,share,.0725],[shin,1-share,.049]]){
      const length=dist(j[body.joint],j[body.end])
      Object.assign(body,{mass:mass*budget,maxForce:maxForce*budget,maxTorque:maxTorque*budget})
      if(knee){
        if(body===shin)continue
        // Only the distal garment is an additional active part in this
        // variant. Its mass centre is close to the knee receiving the load.
        const radius=width*scale*.72
        body.radius=radius
        body.halfHeight=length/2
        body.shapes=[{type:'capsule',radius,halfHeight:radius*.75,
          offset:[0,length/2-radius*.75,0]}]
        continue
      }
      const profile=rings.map(([x,r])=>[length*(-.085+1.155*x),width*scale*r])
      let shapes=shells(length,profile,pitch)
      if(joint){
        // Retain the active half either side of the knee. Preserve the
        // remaining calf profile and shoe, bound only the distal thigh.
        if(body===thigh)shapes=shapes.filter(s=>s.offset[1]>=length/2-width)
        const s=body===thigh?1:-1
        const r=width*scale*.72
        const p=(s>0?length:0)-s*.055*r
        const radial=r*.787,radius=supportRadius(p,profile,radial)
        for(let i=0;i<24;i++){
          const phi=i*Math.PI/12
          shapes.push({type:'sphere',radius,offset:[radial*Math.cos(phi),p-length*.5,
            radial*Math.sin(phi)],weight:radius**2/24})
        }
      }
      Object.assign(body,{shapes,
        halfHeight:length/2,radius:Math.max(...shapes.map(p=>p.radius))})
    }
  }
  return rigid
}
