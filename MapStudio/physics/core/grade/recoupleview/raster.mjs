import {Vector3,Quaternion} from 'three'

const point=(x,y,z)=>new Vector3(x,y,z)
export function camera(yaw,pitch){
  const view=point(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))
  const side=point(Math.cos(yaw),0,-Math.sin(yaw)),up=view.clone().cross(side)
  return [side,up.negate(),view].map(v=>v.toArray())
}

function project(coords,m,scale,c,out){
  const [a,b,d]=m
  for(let k=0;k<coords.length;k+=3){
    const x=coords[k],y=coords[k+1],z=coords[k+2]
    out[k]=scale*(a[0]*x+a[1]*y+a[2]*z)+c[0]
    out[k+1]=scale*(b[0]*x+b[1]*y+b[2]*z)+c[1]
    out[k+2]=d[0]*x+d[1]*y+d[2]*z
  }
  return out
}

export function fit(all,w,h,view){
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity
  for(const coords of all){
    const p=project(coords,view,1,[0,0],new Float32Array(coords.length))
    for(let i=0;i<p.length;i+=3){
      x0=Math.min(x0,p[i]);x1=Math.max(x1,p[i]);y0=Math.min(y0,p[i+1]);y1=Math.max(y1,p[i+1])
    }
  }
  return {view,center:[(x0+x1)/2,(y0+y1)/2],scale:Math.min((w-68)/(x1-x0),(h-66)/(y1-y0))}
}

export function cube(box){
  const {position,rotation,size}=box
  const q=new Quaternion(...rotation),c=new Vector3(...position)
  const xyz=[],indices=[],rgb=[]
  // Bands distinguish faces and rotation. They occupy the original box planes.
  for(let i=0;i<3;i++)for(const sign of [-1,1]){
    const x=(i+1)%3,y=(i+2)%3
    const normal=point(0,0,0).setComponent(i,sign).applyQuaternion(q)
    const shade=.69+.42*Math.max(0,normal.y*.79-normal.x*.5+normal.z*.36)
    const points=[-.5,-.458,-.33,-.283,.283,.33,.458,.5]
    for(let u=0;u<7;u++)for(let v=0;v<7;v++){
      const edge=u===0||u===6||v===0||v===6
      const tone=edge?[251,178,93]:(u===2||u===4)?[142,83,46]:[222,135,66]
      const k=xyz.length/3
      for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
        const p=[0,0,0]
        p[i]=sign*.5*size[i];p[x]=points[u+a]*size[x];p[y]=points[v+b]*size[y]
        xyz.push(...new Vector3(...p).applyQuaternion(q).add(c).toArray())
        rgb.push(...tone.map(c=>Math.min(255,c*shade)))
      }
      indices.push(k,k+1,k+2,k,k+2,k+3)
    }
  }
  return {xyz,rgb,indices}
}

const cap=x=>Math.max(0,Math.min(1,x))
export function draw(w,h,cam,part,t){
  const {view,center,scale}=cam,origin=[w/2-scale*center[0],h/2-scale*center[1]]
  const rgb=Buffer.alloc(w*h*3),depth=new Float32Array(w*h).fill(-Infinity)
  const f=part.frames[t],box=f.box.position
  const j=f.joints,a=j.LeftFoot,b=j.RightFoot
  const mark=p=>project(p,view,scale,origin,[]).slice(0,2)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const k=3*(y*w+x)
    rgb[k]=39+14*y/h;rgb[k+1]=57+18*y/h;rgb[k+2]=72+12*y/h
  }
  function mesh({xyz,rgb:colors,indices}){
    const p=project(xyz,view,scale,origin,new Float32Array(xyz.length))
    for(let k=0;k<indices.length;k+=3){
      const i=3*indices[k],m=3*indices[k+1],n=3*indices[k+2]
      const ox=p[i],oy=p[i+1],dx=p[m]-ox,dy=p[m+1]-oy,ex=p[n]-ox,ey=p[n+1]-oy
      const d=dx*ey-dy*ex
      if(Math.abs(d)<1e-6)continue
      const x0=Math.max(0,Math.ceil(Math.min(ox,p[m],p[n]))),x1=Math.min(w-1,Math.floor(Math.max(ox,p[m],p[n])))
      const y0=Math.max(0,Math.ceil(Math.min(oy,p[m+1],p[n+1]))),y1=Math.min(h-1,Math.floor(Math.max(oy,p[m+1],p[n+1])))
      if(x0>x1||y0>y1)continue
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
        const u=((x-ox)*ey-(y-oy)*ex)/d,v=((y-oy)*dx-(x-ox)*dy)/d,z=1-u-v
        if(u<-.00001||v<-.00001||z<-.00001)continue
        const l=y*w+x,dist=p[i+2]*z+p[m+2]*u+p[n+2]*v
        if(depth[l]>=dist)continue
        depth[l]=dist
        if(colors){
          for(let cc=0;cc<3;cc++)rgb[3*l+cc]=colors[i+cc]*z+colors[m+cc]*u+colors[n+cc]*v
          continue
        }
        const X=xyz[i]*z+xyz[m]*u+xyz[n]*v,Y=xyz[i+1]*z+xyz[m+1]*u+xyz[n+1]*v,Z=xyz[i+2]*z+xyz[m+2]*u+xyz[n+2]*v
        const grid=Math.min(Math.abs(X*2-Math.round(X*2)),Math.abs(Z*2-Math.round(Z*2)))
        const shade=cap(1-5*((X-box[0])**2+(Z-box[2])**2))*.37+
          cap(1-32*((X-a[0])**2+(Z-a[2])**2))*.32+cap(1-32*((X-b[0])**2+(Z-b[2])**2))*.32
        const tile=1-shade-.10*cap(1-grid*scale*.55)+.017*((Math.floor(X*2)+Math.floor(Z*2))&1)
        const light=cap((Y+.18)*4)
        rgb[3*l]=(97+24*light)*tile;rgb[3*l+1]=(124+20*light)*tile;rgb[3*l+2]=(131+8*light)*tile
      }
    }
  }
  for(const g of part.ground)mesh(g)
  mesh(part.crates[t]);mesh(part.actor.frames[t])
  return {rgb,mark}
}
export function close(view,w,parts,t){
  const f=parts.flatMap(p=>[p.frames[t].joints.LeftFoot,p.frames[t].joints.RightFoot])
  const c=f.reduce((v,p)=>v.add(new Vector3(...p)),new Vector3()).multiplyScalar(1/f.length)
  c.y+=.2
  const anchor=project(c.toArray(),view,1,[0,0],[])
  const crate=parts.reduce((s,p)=>s+project(p.frames[t].box.position,view,1,[0,0],[])[0],0)/parts.length
  const offset=crate-anchor[0]
  anchor[0]+=.46*offset*cap((1.25-Math.abs(offset))/.65)
  return {view,scale:w/1.62,center:anchor.slice(0,2)}
}
