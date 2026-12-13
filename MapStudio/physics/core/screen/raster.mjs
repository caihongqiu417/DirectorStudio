// Pure CPU orthographic projection, shared by the player and the offline video.
// Keep the camera fit fixed across all ticks and both takes.
export function cameraFit(takes){
  const lo=[Infinity,Infinity,Infinity], hi=lo.map(x=>-x)
  for(const take of takes)for(const f of take.frames){
    for(const a of f.actors)for(const p of Object.values(a.joints))for(let k=0;k<3;k++){
      lo[k]=Math.min(lo[k],p[k]); hi[k]=Math.max(hi[k],p[k])
    }
    for(const item of f.cloth)for(const p of item.vertices)for(let k=0;k<3;k++){
      lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k])
    }
  }
  if(!Number.isFinite(lo[0]))throw Error('未找到演员关节')
  lo[1]=Math.min(0,lo[1])
  return {center:lo.map((x,i)=>(x+hi[i])/2),span:hi.map((x,i)=>x-lo[i])}
}

export function raster({center,span},width,height,view){
  const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
  const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]]
  const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2]
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
  const clamp=x=>Math.min(1,Math.max(0,x))
  const pitch=view===2?.96:.24, yaw=view===2?.24:-.61+view*Math.PI
  const C=Math.cos(yaw), S=Math.sin(yaw), V=Math.sin(pitch), U=Math.cos(pitch)
  const right=[C,0,-S],down=[S*V,-U,C*V],front=[S*U,V,C*U]
  const extent=axis=>dot(axis.map(Math.abs),span)
  const scale=Math.min(width/(extent(right)+.48),height/(extent(down)+.45))
  function project(point){
    const p=sub(point,center)
    return [width/2+scale*dot(p,right),height/2+scale*dot(p,down),scale*dot(p,front)]
  }
  const pixels=new Uint8ClampedArray(width*height*4), z=new Float32Array(width*height)
  const floorColor=new Uint8ClampedArray(width*height*4),floorDepth=new Float32Array(width*height)
  // A fixed metric grid and a soft visual contact shadow on the y=0 datum.
  for(let y=0;y<height;y++){
    const sy=(y-height/2)/scale, d=(sy*U-center[1])/V
    for(let x=0;x<width;x++){
      const sx=(x-width/2)/scale
      const X=center[0]+C*sx+S*(V*sy+U*d), Z=center[2]-S*sx+C*(V*sy+U*d)
      const grid=Math.min(Math.abs(X*4-Math.round(X*4)),Math.abs(Z*4-Math.round(Z*4)))
      const dist=X*X+Z*Z
      const step=1/(1+.6*dist)
      const light=step*(15+16*clamp(1-grid*14))+.025*y
      const i=y*width+x
      floorDepth[i]=d*scale
      floorColor.set([17+light,26+light,35+light,255],i*4)
    }
  }
  const lamp=[-.44,-.72,.54]
  function paint(i,d,c,s){
    if(d<z[i])return
    z[i]=d
    i*=4
    pixels[i]=c[0]*s; pixels[i+1]=c[1]*s; pixels[i+2]=c[2]*s
  }
  function shade(point,rx,rz,strength){
    const [cx,cy]=project([point[0],0,point[2]])
    const dx=rx*scale,dy=Math.max(2,rz*scale*V)
    const lo=Math.max(0,Math.floor(cx-dx)),hi=Math.min(width-1,cx+dx)
    for(let y=Math.max(0,Math.floor(cy-dy));y<=Math.min(height-1,cy+dy);y++){
      for(let x=lo;x<=hi;x++){
        const f=1-((x-cx)/dx)**2-((y-cy)/dy)**2
        if(f<=0)continue
        const i=(y*width+x)*4,k=1-f*f*strength
        pixels[i]*=k; pixels[i+1]*=k; pixels[i+2]*=k
      }
    }
  }
  // For each pixel solve for the foremost point on the swept sphere,
  // clamping the axial parameter to the two round ends.
  function capsule(u,v,radius,color){
    const a=project(u),b=project(v),r=radius*scale
    const [dx,dy,dz]=sub(b,a)
    const w=dx*dx+dy*dy, len=w+dz*dz
    const sx=Math.max(0,Math.floor(Math.min(a[0],b[0])-r)),ex=Math.min(width-1,Math.max(a[0],b[0])+r)
    const sy=Math.max(0,Math.floor(Math.min(a[1],b[1])-r)),ey=Math.min(height-1,Math.max(a[1],b[1])+r)
    for(let y=sy;y<=ey;y++)for(let x=sx;x<=ex;x++){
      const px=x-a[0],py=y-a[1],u0=w?(px*dx+py*dy)/w:0
      const h=r*r-(px-dx*u0)**2-(py-dy*u0)**2
      if(h<0)continue
      const t=w?clamp(u0+dz*Math.sqrt(h/(w*len))):Number(dz>0)
      const X=px-dx*t,Y=py-dy*t,D=r*r-X*X-Y*Y
      if(D<0)continue
      const Z=Math.sqrt(D)
      const s=.49+.56*clamp((X*lamp[0]+Y*lamp[1]+Z*lamp[2])/r)+.16*(1-Z/r)
      paint(y*width+x,a[2]+dz*t+Z,color,s)
    }
  }
  function triangle(a,b,c,color,wire=false){
    const u=sub(b,a),v=sub(c,a),n=cross(u,v),det=n[2]
    if(Math.abs(det)<1e-8)return
    const s=.54+.53*Math.abs(dot(n,lamp))/Math.sqrt(dot(n,n))
    const x0=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),x1=Math.min(width-1,Math.max(a[0],b[0],c[0]))
    const y0=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),y1=Math.min(height-1,Math.max(a[1],b[1],c[1]))
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const tx=x-a[0],ty=y-a[1],p=(tx*v[1]-ty*v[0])/det,q=(u[0]*ty-u[1]*tx)/det
      const edge=Math.min(p,q,1-p-q)
      if(edge >= -1e-7)paint(y*width+x,a[2]+p*u[2]+q*v[2],color,wire?s*(.71+.29*clamp(edge*19)):s)
    }
  }
  function box(body,size){
    const q=body.rotation??[0,0,0,1],r=q.slice(0,3)
    const points=[]
    for(let i=0;i<8;i++){
      const p=size.map((v,j)=>v*(i>>j&1?.5:-.5))
      const u=cross(r,p),v=cross(r,u)
      points.push(project(add(body.position,p.map((x,k)=>x+2*(q[3]*u[k]+v[k])))))
    }
    const side=[170,113,76],top=[225,175,120]
    for(const [a,b,c,d] of [[0,1,3,2],[4,5,7,6],[0,1,5,4],[2,3,7,6],[0,2,6,4],[1,3,7,5]]){
      const color=a===2?top:side
      triangle(points[a],points[b],points[c],color)
      triangle(points[a],points[c],points[d],color)
    }
  }
  function actor(j){
    const ivory=[235,226,205],near=[102,216,193],far=[81,153,167],gold=[252,172,82]
    const hips=mid(j.LeftThigh,j.RightThigh),shoulders=mid(j.LeftUpperArm,j.RightUpperArm)
    capsule(j.Pelvis,hips,.08,far)
    capsule(j.LeftThigh,j.RightThigh,.077,far)
    capsule(j.Pelvis,j.Chest,.115,near)
    capsule(j.Chest,shoulders,.095,near)
    capsule(j.LeftUpperArm,j.RightUpperArm,.061,near)
    capsule(shoulders,j.Head,.047,ivory)
    capsule(j.Head,j.Head,.104,ivory)
    for(const side of ['Left','Right']){
      const [a,b,c,d,e,f,g]=['Thigh','Shin','Foot','Toes','UpperArm','Forearm','Hand'].map(k=>j[side+k])
      const col=side==='Left'?near:far
      capsule(a,b,.063,col); capsule(b,c,.047,col)
      capsule(c,d??c,.035,ivory);capsule(c,c,.08,ivory)
      capsule(e,f,.045,col);capsule(f,g,.034,col)
      capsule(e,e,.064,col);capsule(g,g,.035,gold)
    }
  }
  function field(grid){
    const {nx,nz,bounds,dx,dz,y,depression,bendX,bendZ}=grid
    if(!bounds||(!depression&&!bendX))return
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const k=j*nx+i,x=bounds[0]+i*dx,w=bounds[1]+j*dz
      if(depression?.[k]>.0001){
        const half=dx*.55,s=dz*.55,c=clamp(depression[k]/.025)
        const color=[54+94*c,58+41*c,60+7*c]
        const p=[[x-half,y,w-s],[x+half,y,w-s],[x+half,y,w+s],[x-half,y,w+s]].map(project)
        // Highlight depression as a diagnostic heat map, without altering depth.
        for(const a of p)a[2]+=.75
        triangle(p[0],p[1],p[2],color);triangle(p[0],p[2],p[3],color)
      }
      if(bendX){
        const q=bendX[k],r=bendZ[k],h=grid.bladeHeight??.32
        const high=Math.sqrt(Math.max(.0001,h*h-q*q-r*r))
        const color=[90,143+23*Math.sin(k*47),97]
        triangle(project([x-.007,y,w]),project([x+.007,y,w]),project([x+q,y+high,w+r]),color)
      }
    }
  }
  return function draw(frame,cloth=true,terrain=true){
    z.set(floorDepth)
    pixels.set(floorColor)
    for(const a of frame.actors){
      const j=a.joints
      shade(j.Pelvis,.55,.68,.46)
      for(const foot of [j.LeftFoot,j.RightFoot])shade(foot,.19,.22,.62*clamp(1.3-4*foot[1]))
    }
    for(const b of frame.bodies)if(!b.ground)shade(b.position,.29,.36,.35)
    if(terrain)for(const grid of frame.fields)field(grid)
    for(const b of frame.bodies){
      if(b.ground)continue
      if(b.shape?.type==='box')box(b,b.shape.size)
      if(b.shape?.type==='sphere')capsule(b.position,b.position,b.shape.radius,[236,102,77])
    }
    for(const a of frame.actors)actor(a.joints)
    if(cloth)for(const item of frame.cloth){
      const points=item.vertices.map(project)
      if(item.kind==='rope'){
        for(let i=1;i<points.length;i++)capsule(item.vertices[i-1],item.vertices[i],item.radius,[217,161,91])
      }else{
        for(const [a,b,c] of item.triangles)triangle(points[a],points[b],points[c],[104,129,195],true)
      }
    }
    return pixels
  }
}
