// Depth-tested inspection of actual player vertices. No pose interpolation.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {once} from 'node:events'
import {readPack} from '../pack.mjs'

const [base,n,width,height,...only]=process.argv.slice(2)
const W=Number(width),H=Number(height)
const load=s=>readFileSync(join(base,s))
const read=s=>JSON.parse(load(s))
const run=read('run.json')
const rgb=new Uint8Array(W*H*3),depth=new Float32Array(W*H)
function triangle(a,b,c,base,water){
  const loX=Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0]))),hiX=Math.min(W-1,Math.floor(Math.max(a[0],b[0],c[0])))
  const loY=Math.max(0,Math.ceil(Math.min(a[1],b[1],c[1]))),hiY=Math.min(H-1,Math.floor(Math.max(a[1],b[1],c[1])))
  if(hiX<loX||hiY<loY)return
  const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2]
  const det=x*v-u*y
  if(Math.abs(det)<1e-7)return
  const nx=y*w-z*v,ny=z*u-x*w
  const l=Math.hypot(nx,ny,det)
  const light=Math.max(0,(-.34*nx-.75*ny+.56*det)*Math.sign(det)/l)
  const lit=.50+.55*light
  const glint=water?Math.min(81,Math.abs(nx/l)*920):0
  const red=Math.min(255,base[0]*lit+glint),green=Math.min(255,base[1]*lit+glint),blue=Math.min(255,base[2]*lit+glint+4)
  for(let j=loY;j<=hiY;j++)for(let i=loX;i<=hiX;i++){
    const p=((i-a[0])*v-(j-a[1])*u)/det,q=((j-a[1])*x-(i-a[0])*y)/det
    if(p<0||q<0||p+q>1)continue
    const d=a[2]+p*z+q*w,k=j*W+i
    if(depth[k]>=d)continue
    if(water&&depth[k]>-1e6){
      const alpha=Math.max(.45,Math.min(.88,(d-depth[k])*.013+.43))
      rgb[3*k]=rgb[3*k]*(1-alpha)+red*alpha
      rgb[3*k+1]=rgb[3*k+1]*(1-alpha)+green*alpha
      rgb[3*k+2]=rgb[3*k+2]*(1-alpha)+blue*alpha
    }else{rgb[3*k]=red;rgb[3*k+1]=green;rgb[3*k+2]=blue}
    depth[k]=d
  }
}
const gamma=color=>Array.from(color,v=>Math.pow(Math.min(1,Math.max(0,v)),1/2.2)*255)
async function setup(label){
  const {doc,parts}=await readPack(load(label+'.directorpack'))
  const plan=read('../'+run.build+'/'+label+'.plan.json')
  const report=read(label+'.json')
  const buf=load(label+'.bin')
  const v=new Float32Array(buf.buffer,buf.byteOffset,buf.byteLength/4)
  const objects=[...doc.actors,...doc.props]
  let offset=plan.names.length
  const views=report.parts.map((p,i)=>{
    const file=parts['Models/'+objects[i].asset.split(':')[1]+'.glb']
    const size=new DataView(file.buffer,file.byteOffset).getUint32(12,true)
    const g=JSON.parse(new TextDecoder().decode(file.slice(20,20+size)))
    const attr=g.meshes[0].primitives[0].attributes
    const a=g.accessors[attr.COLOR_0]
    const colors=a?new Float32Array(file.slice(28+size+g.bufferViews[a.bufferView].byteOffset).buffer):null
    const color=gamma(g.materials[0].pbrMetallicRoughness.baseColorFactor)
    const faces=[]
    for(let j=0;j<p.triangles.length;j+=3){
      const [u,v,w]=p.triangles.slice(j,j+3)
      faces.push([offset+u,offset+v,offset+w,colors?gamma(colors.subarray(3*u,3*u+3)):color])
    }
    offset+=p.count
    return {faces,water:plan.panels.some(panel=>panel.id===p.id&&panel.kind==='water')}
  })
  if(v.length!==plan.duration*offset*3)throw Error('顶点流长度错误')
  return {v,views,offset,frames:plan.duration,models:objects.map(o=>o.id),plan}
}
const clips=await Promise.all(['before','after'].map(v=>setup(n+'-'+v)))
const centers=[]
for(const clip of clips)for(let t=0;t<clip.frames;t++){
  const j=t*clip.offset*3
  centers.push([clip.v[j],clip.v[j+1],clip.v[j+2]])
}
const bounds=[0,1,2].map(i=>[Math.min(...centers.map(c=>c[i])),Math.max(...centers.map(c=>c[i]))])
const [mx,my,mz]=bounds.map(b=>(b[0]+b[1])/2)
const widthM=Math.max(5.35,bounds[2][1]-bounds[2][0]+1.55)
const points=Array.from({length:Math.max(...clips.map(c=>c.offset))},()=>[0,0,0])
async function draw({v,views,offset},t,reverse){
  depth.fill(-1e8)
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const k=(y*W+x)*3,a=y/H
    rgb[k]=32+50*a;rgb[k+1]=51+63*a;rgb[k+2]=70+68*a
  }
  const tilt=reverse?.50:.20,az=reverse?Math.PI-.54:-.34
  const A=Math.cos(az),B=Math.sin(az),C=Math.cos(tilt),D=Math.sin(tilt)
  const scale=W/(widthM+(reverse?.56:0))
  for(let j=0;j<offset;j++){
    const k=3*(t*offset+j)
    const x=v[k]-mx,y=v[k+1]-my+.13,z=v[k+2]-mz
    const d=A*x-B*z
    points[j][0]=W*.5+(A*z+B*x)*scale
    points[j][1]=H*.5+(d*D-y*C)*scale
    points[j][2]=(d*C+y*D)*scale
  }
  for(const {faces,water} of views)for(const [a,b,c,color] of faces)triangle(points[a],points[b],points[c],color,water)
  if(!process.stdout.write(Buffer.from(rgb)))await once(process.stdout,'drain')
}
for(const t of only.length?only.map(Number):Array.from({length:clips[0].frames},(_,i)=>i)){
  for(const opposite of [false,true])for(const shot of clips)await draw(shot,t,opposite)
}
