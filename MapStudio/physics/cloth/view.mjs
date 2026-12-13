// 离线 CPU 正交视口，颜色和网格仅用于审片。每像素深度来自同一份世界轨迹。
import { sub,add,mul,dot,norm,cross } from './contact.mjs'
import { actorShapes } from './takes.mjs'

const unit=v=>mul(v,1/norm(v))
const clamp=x=>Math.min(1,Math.max(0,x))
export const width=800,height=450

export function draw(track,index,view,skinActor=null) {
  const {frame,items,bodies=[]}=track.frames[index], panel=track.shot.type==='panel'
  const camera=track.camera
  const moving=view==='move', reverse=view==='back'
  const phase=Math.sin(Math.PI*index/Math.max(1,track.frames.length-1))
  const az=(camera?.az??(panel ? 1.07 : 0.29))+(reverse || moving && panel ? Math.PI:0)+(moving ? (camera?.arc??(panel?-0.54:-0.22))*phase : 0)
  const el=(camera?.el??(panel ? 0.19 : 0.37))+(moving?phase*(camera?.rise??(panel?0.16:0.72)):0)
  const forward=[Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el)]
  const right=[Math.cos(az),0,-Math.sin(az)], up=cross(forward,right)
  const scale=camera?.scale??(panel?168:178)*(1+(moving?(panel?0.11:0.27)*phase:0))
  const target=camera?.target??(panel?[0.045,1.0+(moving?phase*0.036:0),0]:[0,0.885,-0.09])
  const project=p=>{
    const d=sub(p,target)
    return [width/2+scale*dot(right,d),height/2-scale*dot(up,d),scale*dot(forward,d)]
  }
  const z=new Float32Array(width*height).fill(-Infinity)
  const pixels=new Uint8Array(width*height*3)
  const light=unit([-0.53,0.79,0.34])
  const lamp=[dot(right,light),-dot(up,light),dot(forward,light)]
  function set(i,d,c,s) {
    if (z[i]>d) return
    z[i]=d
    pixels[i*3]=Math.min(255,s*c[0])
    pixels[i*3+1]=Math.min(255,s*c[1])
    pixels[i*3+2]=Math.min(255,s*c[2])
  }
  const shadows=(frame.actors??[]).map(({joints})=>joints.Pelvis).filter(Boolean)
  for (let j=0;j<height;j++) {
    const v=(height/2-j)/scale, t=-(target[1]+up[1]*v)/forward[1]
    const x0=target[0]+up[0]*v+forward[0]*t, z0=target[2]+up[2]*v+forward[2]*t
    for (let i=0;i<width;i++) {
      const u=(i-width/2)/scale, a=x0+u*right[0], b=z0+u*right[2]
      const dist=a*a+b*b, grid=Math.min(Math.abs(a*2-Math.round(a*2)),Math.abs(b*2-Math.round(b*2)))
      let s=0.65+0.51/(1+0.39*dist)+0.19*clamp(1-grid*70)
      for (const p of shadows) {
        const x=a-p[0]-0.09,y=b-p[2]+0.04
        s*=1-0.63/(1+16*x*x+26*y*y)
      }
      set(j*width+i,-1e6,[35,46,58],s)
    }
  }
  function capsule(a,b,r,c,bias=0) {
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2]
    const ll=dx*dx+dy*dy
    const x0=Math.max(0,Math.floor(Math.min(a[0],b[0])-r)),x1=Math.min(width-1,Math.max(a[0],b[0])+r)
    const y0=Math.max(0,Math.floor(Math.min(a[1],b[1])-r)),y1=Math.min(height-1,Math.max(a[1],b[1])+r)
    for (let y=y0;y<=y1;y++) for (let x=x0;x<=x1;x++) {
      const ax=x-a[0],ay=y-a[1], foot=ll>1e-9 ? (dx*ax+dy*ay)/ll : 0
      const residual=r*r-(ax-foot*dx)**2-(ay-foot*dy)**2
      if (residual<0) continue
      const t=ll>1e-9 ? clamp(foot+dz*Math.sqrt(residual/(ll*(ll+dz*dz)))) : Number(dz>0)
      const h=ax-dx*t,k=ay-dy*t,dd=r*r-h*h-k*k
      if (dd<0) continue
      const w=Math.sqrt(dd)
      const s=0.62+0.46*clamp((h*lamp[0]+k*lamp[1]+w*lamp[2])/r)+0.12*(1-w/r)
      set(y*width+x,a[2]+dz*t+w+bias,c,s)
    }
  }
  function triangle(a,b,c,color,s) {
    const dx=b[0]-a[0],dy=b[1]-a[1],ex=c[0]-a[0],ey=c[1]-a[1],det=dx*ey-dy*ex
    if (Math.abs(det)<1e-8) return
    const x0=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),x1=Math.min(width-1,Math.max(a[0],b[0],c[0]))
    const y0=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),y1=Math.min(height-1,Math.max(a[1],b[1],c[1]))
    for (let y=y0;y<=y1;y++) for (let x=x0;x<=x1;x++) {
      const u=((x-a[0])*ey-(y-a[1])*ex)/det, v=(dx*(y-a[1])-dy*(x-a[0]))/det
      const edge=Math.min(u,v,1-u-v)
      if (edge>=-1e-7) set(y*width+x,a[2]+u*(b[2]-a[2])+v*(c[2]-a[2]),color,s*(moving?1:0.75+0.25*clamp(edge*20)))
    }
  }
  for (const actor of frame.actors??[]) {
    const j=actor.joints, color=actor.id==='a'?[229,142,82]:[122,158,202]
    if (!j.Pelvis || !j.Head || !j.RightUpperArm) continue
    if (skinActor) {
      const {vertices:x,triangles,materials}=skinActor(actor), points=x.map(project)
      for (let i=0;i<triangles.length;i++) {
        const [a,b,c]=triangles[i]
        const n=cross(sub(x[b],x[a]),sub(x[c],x[a]))
        const s=0.56+0.56*Math.abs(dot(n,light))/Math.max(norm(n),1e-10)
        const shade=/hand|skin|palm|finger|face|head|掌|指|肤|脸/i.test(materials[i]) ? [246,210,165] : color
        triangle(points[a],points[b],points[c],shade,s)
      }
      continue
    }
    for (const shape of actorShapes(actor.id)) {
      const {jointA:a,jointB:b,radius}=shape
      const pale=a==='Head' || a.endsWith('Hand')
      capsule(project(j[a]),project(j[b]),scale*radius,pale?[249,218,172]:color)
    }
    capsule(project(j.LeftUpperArm),project(j.RightUpperArm),scale*0.072,color)
    capsule(project(j.LeftThigh),project(j.RightThigh),scale*0.083,color)
  }
  for (const c of track.config.colliders??[]) if (!c.actor) {
    const body=c.body && frame.bodies.find(b=>b.id===c.body)
    const world=p=>{
      if (!body) return p
      const q=body.rotation??[0,0,0,1],axis=mul(q,1/Math.hypot(...q)), t=mul(cross(axis,p),2)
      return add(body.position,add(p,add(mul(t,q[3]/Math.hypot(...q)),cross(axis,t))))
    }
    const a=c.a??[0,0,0]
    capsule(project(world(a)),project(world(c.b??a)),c.radius*scale,[143,149,161])
  }
  for (const body of bodies) {
    const p=project(body.position)
    capsule(p,p,(body.radius??0.07)*scale,[235,124,73])
  }
  for (let j=0;j<items.length;j++) {
    const {vertices:x,id}=items[j], spec=track.config.items[j], p=x.map(project)
    if (spec.kind==='cloth') {
      const color=spec.color??(id==='panel'||j%2===0?[54,195,184]:[207,93,110])
      for (const [a,b,c] of spec.triangles) {
        const normal=cross(sub(x[b],x[a]),sub(x[c],x[a]))
        const s=0.51+0.61*Math.abs(dot(normal,light))/Math.max(norm(normal),1e-10)
        triangle(p[a],p[b],p[c],color,s)
      }
      if (id==='panel') capsule(p[0],p[spec.pins.at(-1).index],2.3,[194,195,203])
    } else {
      for (let i=1;i<p.length;i++) {
        const r=scale*(spec.radius??0.012)
        capsule(p[i-1],p[i],r,spec.color??[255,187,54])
        if (!moving) capsule(p[i],p[i],r+0.42,[244,223,157])
      }
    }
    if (!moving) for (const {index:k} of spec.pins??[]) capsule(p[k],p[k],3.2,[255,242,166],1)
  }
  return pixels
}
