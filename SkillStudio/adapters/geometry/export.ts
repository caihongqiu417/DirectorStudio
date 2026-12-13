import {open,readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {Color,Mesh,Vector3,Box3,ShaderMaterial} from 'three'
import {projectSchema,timeline} from '../../sdk/document.js'
import type {Point,Skill} from '../../sdk/model.js'
import {createRuntime} from '../../sdk/runtime.js'
import {Effects} from '../../vfx/index.js'

// Offline transfer for hosts without the web shader pipeline. Positions stay
// in SDK space. Vertex colors approximate the palette and edge highlights.
const tilt=16,rad=tilt*Math.PI/180
const up=new Vector3(0,Math.cos(rad),-Math.sin(rad))
const clamp=(x:number)=>Math.max(0,Math.min(1,x))
const byte=(x:number)=>Math.round(255*clamp(x))
class Surface {
  points:number[]=[]
  indices:number[]=[]
  vertex(x:number,y:number,z:number,c:Color,a:number){
    this.points.push(x,y,z,byte(c.r)|byte(c.g)<<8|byte(c.b)<<16|byte(a)<<24)
  }
  async write(file:Awaited<ReturnType<typeof open>>){
    const n=this.points.length/4,m=this.indices.length
    const data=Buffer.allocUnsafe(8+16*n+4*m)
    data.writeUInt32LE(n,0)
    data.writeUInt32LE(m,4)
    for(let j=0;j<4*n;j++){
      if(j%4===3)data.writeInt32LE(this.points[j],8+4*j)
      else data.writeFloatLE(this.points[j],8+4*j)
    }
    this.indices.forEach((x,i)=>data.writeUInt32LE(x,8+16*n+4*i))
    await file.writeFile(data)
  }
}

// Preserve narrow wing veins and the bright core of each ribbon when the
// receiver only supports vertex colors. Barycentric refinement adds samples
// inside each triangle without changing its outline or world-space trajectory.
function refine(dst:Surface,v:Float32Array,tri:number[],steps:number,t:number,primary:Color,accent:Color){
  const [a,b,c]=tri.map(i=>i*9),kind=v[a+5]
  for(let i=0;i<=steps;i++){
    for(let j=0;j<=steps-i;j++){
      const u=i/steps,w=j/steps
      const sample=(field:number)=>v[a+field]*(1-u-w)+v[b+field]*u+v[c+field]*w
      const x=sample(3),y=sample(4),h=sample(6)
      const color=primary.clone().lerp(accent,clamp((h-.13)/.59))
      let alpha=1
      if(kind===1){
        const stripe=5*(y-.03+.09*Math.sin(x*4-1.5)+.08*x*x)
        const veins=clamp((.35-Math.abs(Math.sin(stripe*Math.PI)))*4)
        const rim=clamp((Math.abs(2*y-1)-.82)*6)
        const eye=Math.hypot((x-.763)*11,((stripe-Math.floor(stripe))-.5)*2.55)
        const sheen=Math.cos(6*x+4*y+t*.6)
        color.multiplyScalar((.35+.55*Math.sin(x*Math.PI)**2)*(.88+.15*sheen))
        color.multiplyScalar(1-.84*Math.max(veins,rim))
        if(eye<.58)color.lerp(accent,.93)
        if(y<.055||y>.945||x>.92)color.lerp(accent,.72)
      }else{
        const d=Math.abs(2*y-1),line=Math.exp(-d*5)
        color.multiplyScalar(.38+.65*line).addScalar(.33*line)
        alpha=sample(8)*clamp(1.55*(1-d))*(.78+.18*Math.sin(x*14+t*3))
      }
      const index=dst.points.length/4
      dst.vertex(sample(0),sample(1),sample(2),color,alpha)
      if(i){
        const prev=index-(steps-i+2)
        dst.indices.push(prev,index,prev+1)
        if(j)dst.indices.push(prev,index-1,index)
      }
    }
  }
}

function collect(fx:Effects,s:Skill,t:number,bounds:Box3){
  const out=[new Surface(),new Surface(),new Surface()]
  for(const child of fx.root.children){
    if(!(child instanceof Mesh)||!child.visible)continue
    // Each stage can carry a different tint. Read the effective material
    // after Effects.sample, without converting the shared uniforms in place.
    const uniforms=child.material instanceof ShaderMaterial?child.material.uniforms:undefined
    const palette=(key:string,fallback:string)=>{
      const value=uniforms?.[key]?.value
      return (value instanceof Color?value.clone():new Color(fallback)).convertLinearToSRGB()
    }
    const primary=palette('tint',s.color),accent=palette('accent',s.accent)
    const g=child.geometry, idx=g.index.array as Uint32Array
    const pass=child.name.endsWith('/spark')?2:child.name.endsWith('/ribbon')?1:0
    const dst=out[pass],first=dst.points.length/4
    const data=g.attributes.position.data as {array:Float32Array,updateRanges:{count:number}[]}
    const v=data.array,limit=data.updateRanges[0].count
    for(let j=0;j<limit;j+=pass===2?36:9){
      const x=v[j],y=v[j+1],z=v[j+2],u=v[j+3],w=v[j+4],kind=v[j+5],hue=v[j+6],size=v[j+7],a=v[j+8]
      bounds.expandByPoint(new Vector3(x,y,z))
      const color=primary.clone().lerp(accent,clamp((hue-.13)/.59))
      if(pass===2){
        // Turn a camera-facing shader quad into a small radial fan. Its
        // center remains in 3D and the cached fan faces the reference camera.
        const base=dst.points.length/4
        const strength=kind===4?.47*s.glow:kind===5?1.5:.94
        dst.vertex(x,y,z,color.clone().lerp(new Color(1,1,1),.27),a*strength)
        for(let k=0;k<12;k++){
          const angle=k*Math.PI/6
          const r=size*(kind===4?.8:kind===5?(k%3===0?.98:.24):.42)
          const dy=r*Math.sin(angle)
          dst.vertex(x+Math.cos(angle)*r,y+dy*up.y,z+dy*up.z,color,0)
          dst.indices.push(base,base+1+k,base+1+(k+1)%12)
        }
      }else{
        if(pass===0){
          const edge=Math.abs(2*w-1),rim=u>.9||edge>.91
          if(kind===1){
            color.multiplyScalar(.43+.44*Math.sin(u*Math.PI)**2)
            if(rim||Math.abs(Math.sin((w+.08*u*u)*5*Math.PI))<.14)color.multiplyScalar(.18)
            if(Math.abs(u-.76)<.06&&edge>.35)color.lerp(accent,.82)
          }else if(kind>=7){
            color.multiplyScalar(.3+.59*clamp(u*1.6)+.16*Math.sin(t*2-u*16))
            if(rim||edge<.035)color.lerp(accent,.85)
          }else color.multiplyScalar(.53+.4*Math.cos(5*u+11*w+t)).addScalar(.24*(w>.85||w<.1?1:0))
        }else color.multiplyScalar(.9+.1*Math.sin(20*u+t*4))
        dst.vertex(x,y,z,color,pass===0?1:a*.48)
      }
    }
    if(pass!==2)for(let i=0;i<g.drawRange.count;i+=3){
      const tri=[idx[i],idx[i+1],idx[i+2]],ink=v[tri[0]*9+5]
      const refineSteps=ink===1?5:ink===3?2:0
      if(refineSteps&&dst.points.length<7000000)
        refine(dst,v,tri,refineSteps,t,primary,accent)
      else dst.indices.push(first+tri[0],first+tri[1],first+tri[2])
    }
  }
  return out
}

export async function exportGeometry(project:unknown,directory:string,slot=0,sockets?:Point[]){
  const doc=projectSchema.parse(project),skill=doc.skills[slot],actor=doc.actors[0]
  if(!skill)throw Error('Missing skill slot')
  const origin=sockets?.[0]??{...actor.pos,y:actor.pos.y+actor.height*.75}
  const runtime=await createRuntime(await readFile(new URL('../../public/runtime.wasm',import.meta.url)))
  const fx=new Effects(),box=new Box3()
  const frames=Math.ceil(timeline(skill,doc.actors,doc.aim).span*doc.fps)+1
  const width=960,height=540
  await mkdir(directory)
  const file=await open(join(directory,'geometry.bin'),'wx')
  const stats:number[]=[]
  try{
    const header=Buffer.alloc(40)
    await file.writeFile(header)
    for(let index=0;index<frames;index++){
      const t=index/doc.fps
      const f=runtime.sample(skill,doc.actors,t,origin,doc.aim,sockets)
      const actors=doc.actors.map((a,i)=>({...a,pos:f.motion![i].pos}))
      fx.sample(skill,f,actors,t,origin,doc.aim)
      const surfaces=collect(fx,skill,t,box)
      stats.push(surfaces.reduce((n,b)=>n+b.indices.length/3,0))
      for(const b of surfaces)await b.write(file)
    }
    if(box.isEmpty())throw Error('No visible effects')
    const pivot=box.getCenter(new Vector3()),extent=box.getSize(new Vector3())
    const span=1.13*Math.max(2,extent.x,(extent.y*up.y-extent.z*up.z)*width/height)
    header.write('SG01')
    ;[frames,doc.fps,width,height].forEach((x,i)=>header.writeUInt32LE(x,4+i*4))
    ;[pivot.x,pivot.y,pivot.z,span,tilt].forEach((x,i)=>header.writeFloatLE(x,20+i*4))
    await file.write(header,0,40,0)
    const meta={format:'skillstudio/geometry@1',slot,origin,sockets,frames,fps:doc.fps,width,height,pivot,span,tilt,triangles:stats}
    await writeFile(join(directory,'project.json'),JSON.stringify(doc,null,2))
    await writeFile(join(directory,'geometry.json'),JSON.stringify(meta,null,2))
    console.log(directory,frames,'frames, peak',Math.max(...stats),'triangles')
  }finally{fx.dispose();await file.close()}
}
