// CPU 复核视口。先缓存当前作品全部帧，再用同一份三角面做深度测试。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { reviewFolder } from '../record.mjs'
import { add,sub,mul,cross,dot,norm } from '../contact.mjs'
import { skinActor } from './index.mjs'

const dir=reviewFolder(), W=800,H=450
const unit=v=>mul(v,1/norm(v))
const light=unit([.49,.92,.37]),clamp=x=>Math.max(0,Math.min(1,x))
function render({frames,config,shot},i,view) {
  const {frame,items}=frames[i], panel=shot.type==='panel', close=view==='hand'
  const phase=view==='move'?Math.sin(i*Math.PI/(frames.length-1)):0
  const az=close?(panel?1.6:-.26):(panel?1.12:.29)+(view==='back'?Math.PI:0)-phase*.63
  const el=close?.31:(panel?.2:.35)+phase*.48
  const z=[Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el)]
  const x=[Math.cos(az),0,-Math.sin(az)],y=cross(z,x)
  const scale=close?1130:(panel?182:184)*(1+phase*.11)
  const target=close?frame.actors[0].joints[panel?'RightHand':'LeftHand']:(panel?[.05,.985,0]:[0,.89,0])
  const project=v=>{
    const r=sub(v,target)
    return [W/2+scale*dot(x,r),H/2-scale*dot(y,r),scale*dot(z,r)]
  }
  const pixels=new Uint8Array(W*H*3), depth=new Float32Array(W*H).fill(-Infinity)
  function put(k,d,rgb,s) {
    if (depth[k]>d) return
    depth[k]=d
    for (let j=0;j<3;j++) pixels[3*k+j]=Math.min(255,s*rgb[j])
  }
  const [l,r]=frame.actors.map(a=>a.joints.Pelvis)
  for (let j=0;j<H;j++) {
    const v=(H/2-j)/scale, t=-(target[1]+y[1]*v)/z[1]
    const a=target[0]+y[0]*v+z[0]*t,b=target[2]+y[2]*v+z[2]*t
    for (let k=0;k<W;k++) {
      const u=(k-W/2)/scale,p=a+u*x[0],q=b+u*x[2]
      const grid=Math.min(Math.abs(2*p-Math.round(2*p)),Math.abs(2*q-Math.round(2*q)))
      const shade=Math.min((p-l[0])**2+(q-l[2])**2,(p-r[0])**2+(q-r[2])**2)
      const m=.57+.64/(1+.32*(p*p+q*q))+.14*clamp(1-55*grid)-.65/(1+20*shade)
      put(j*W+k,-1e5,[36,49,67],m)
    }
  }
  function mesh(vertices,triangles,color,cloth=false) {
    const coords=vertices.map(project)
    for (const [id,[a,b,c]] of triangles.entries()) {
      const p=coords[a],q=coords[b],r=coords[c],u=sub(q,p),v=sub(r,p),det=u[0]*v[1]-u[1]*v[0]
      if (Math.abs(det)<1e-9) continue
      const n=unit(cross(sub(vertices[b],vertices[a]),sub(vertices[c],vertices[a])))
      const tone=.64+.45*(cloth?Math.abs(dot(n,light)):clamp(dot(n,light)))+.12*(1-Math.abs(dot(z,n)))
      const rgb=color(id)
      const top=Math.max(0,Math.ceil(Math.min(p[1],q[1],r[1]))),bottom=Math.min(H-1,Math.max(p[1],q[1],r[1]))
      const left=Math.max(0,Math.ceil(Math.min(p[0],q[0],r[0]))),right=Math.min(W-1,Math.max(p[0],q[0],r[0]))
      for (let j=top;j<=bottom;j++) for (let k=left;k<=right;k++) {
        const h=k-p[0],w=j-p[1],s=(h*v[1]-w*v[0])/det,t=(w*u[0]-h*u[1])/det
        if (s>=-1e-8 && t>=-1e-8 && s+t<=1.00000001) put(j*W+k,p[2]+s*u[2]+t*v[2],rgb,tone)
      }
    }
  }
  function line(start,end,radius,rgb) {
    const a=project(start),b=project(end),r=scale*radius
    const [dx,dy,dz]=sub(b,a),d=dx*dx+dy*dy
    const right=Math.min(W-1,Math.max(a[0],b[0])+r),bottom=Math.min(H-1,Math.max(a[1],b[1])+r)
    const left=Math.max(0,Math.ceil(Math.min(a[0],b[0])-r)),top=Math.max(0,Math.ceil(Math.min(a[1],b[1])-r))
    for (let j=top;j<=bottom;j++) for (let k=left;k<=right;k++) {
      const p=k-a[0],q=j-a[1],f=d?(p*dx+q*dy)/d:0
      const h=r*r-(p-f*dx)**2-(q-f*dy)**2
      if (h<0) continue
      const t=d?clamp(f+dz*Math.sqrt(h/(d*(d+dz*dz)))):Number(dz>0)
      const s=r*r-(p-t*dx)**2-(q-t*dy)**2
      if (s>=0) put(j*W+k,a[2]+dz*t+Math.sqrt(s),rgb,.67+.48*Math.sqrt(s)/r)
    }
  }
  for (const a of frame.actors) {
    const m=skinActor(a),jacket=a.id==='a'?[237,136,69]:[104,167,221]
    mesh(m.vertices,m.triangles,k=>{
      const mtl=m.materials[k]
      if (/Fingers|Thumb|face|neck/.test(mtl)) return [250,201,152]
      if (/Leg/.test(mtl)) return [83,105,128]
      if (/Boot|hair/.test(mtl)) return [57,56,71]
      if (/Cuff/.test(mtl)) return [245,220,160]
      if (/Palm/.test(mtl)) return [119,89,81]
      return jacket
    })
  }
  for (const c of config.colliders) if (c.body) {
    const p=frame.bodies.find(b=>b.id===c.body).position
    line(add(c.a,p),add(c.b,p),c.radius,[146,155,170])
  }
  for (const [k,item] of items.entries()) {
    const {vertices:v}=item,s=config.items[k]
    if (s.kind==='rope') for (let i=1;i<v.length;i++) line(v[i-1],v[i],s.radius,[255,186,49])
    else {
      mesh(v,s.triangles,()=>s.id==='cape'?[212,86,105]:[43,192,174],true)
      if (s.id==='panel') line(v[0],v[s.pins.at(-1).index],.012,[190,198,207])
    }
  }
  return pixels
}

async function encode(name,track,view) {
  const text='ORIGINAL LBS PROXY    /    '+name.toUpperCase().replaceAll('-',' ')+'    /    '+track.fps+' FPS    F%{n}'
  const filter="drawtext=fontfile='C\\:/Windows/Fonts/consola.ttf':text='"+text+"':fontsize=15:fontcolor=white:box=1:boxcolor=0x121d2bcc:boxborderw=6:x=16:y=14"
  const ff=spawn('ffmpeg',['-hide_banner','-nostdin','-loglevel','error','-threads','1','-filter_threads','1',
    '-f','rawvideo','-pix_fmt','rgb24','-s',W+'x'+H,'-framerate',String(track.fps),'-i','pipe:0',
    '-vf',filter,'-c:v','libx264','-threads','1','-preset','veryfast','-crf','15','-pix_fmt','yuv420p',
    '-movflags','+faststart','-y',name+'-'+view+'.mp4'],{cwd:dir,windowsHide:true,stdio:['pipe','ignore','inherit']})
  const done=once(ff,'close')
  for (let i=0;i<track.frames.length;i++) if (!ff.stdin.write(render(track,i,view))) await once(ff.stdin,'drain')
  ff.stdin.end()
  if ((await done)[0]!==0) throw new Error(name)
  console.log(name,view,track.frames.length)
}
const names=process.argv.slice(2)
for (const name of names.length?names:['original-panel','original-line','edited-panel','edited-line','alternate-line']) {
  if (!/^[a-z0-9_-]+$/i.test(name)) throw new Error(name)
  const track=JSON.parse(readFileSync(join(dir,name+'-track.json'),'utf8'))
  for (const view of ['front','back','move','hand']) await encode(name,track,view)
}
