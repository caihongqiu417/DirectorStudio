// Pure CPU orthographic projection, shared by the player and the offline video.
// Keep the camera fit fixed across all ticks and both takes.
export function cameraFit(takes,{handsOnly=false}={}){
  const lo=[Infinity,Infinity,Infinity], hi=lo.map(x=>-x)
  const actorIds=[],floor=[],positions=new Map(),moving=new Set()
  let hands=false,skeleton=false
  const include=(p,r=0)=>{
    if(!p||p.length!==3||!p.every(Number.isFinite))return
    for(let k=0;k<3;k++){
      lo[k]=Math.min(lo[k],p[k]-r);hi[k]=Math.max(hi[k],p[k]+r)
    }
  }
  const frames=takes.flatMap(t=>t.frames??[])
  const detail=handsOnly&&frames.some(f=>f.actors?.some(a=>
    Object.values(a.hands??{}).some(h=>h?.palm||h?.wrist)))
  for(const f of frames){
    for(const a of f.actors??[]){
      if(!actorIds.includes(a.id))actorIds.push(a.id)
      const joints=a.joints??{}
      if(!detail){
        if(joints.Pelvis||joints.Head||joints.LeftFoot||joints.RightFoot)skeleton=true
        for(const p of Object.values(joints))include(p)
      }
      for(const h of Object.values(a.hands??{})){
        if(!h)continue
        hands=true
        include(h.palm,.035);include(h.wrist,.025)
        for(const p of Object.values(h.pads??{}))include(p,.005)
        for(const chain of Object.values(h.fingers??{}))for(const p of chain??[])include(p,.012)
      }
    }
    if(!detail)for(const item of f.cloth??[])for(const p of item.vertices)include(p)
    for(const b of f.bodies??[]){
      if(b.ground){
        if(b.shape?.type==='box')floor.push(b.position[1]+b.shape.size[1]/2)
        continue
      }
      const id=b.proxyId??b.id
      const from=positions.get(id)
      if(!from)positions.set(id,b.position)
      if(b.mode==='dynamic'||from?.some((v,k)=>Math.abs(v-b.position[k])>1e-5))moving.add(id)
    }
  }
  // Lock the activity bounds before considering scenery. Far away set dressing
  // must not expand the box repeatedly across a long shot.
  const close=hands&&!skeleton
  const margin=close ? .12 : .46
  const active=Number.isFinite(lo[0])
  const min=lo.map(v=>v-margin),max=hi.map(v=>v+margin)
  const radius=shape=>shape.type==='box'?Math.hypot(...shape.size)/2:
    shape.type==='cylinder'?Math.hypot(shape.height/2,shape.radius):shape.radius
  const near=(p,r)=>p.every((x,k)=>x+r>=min[k]&&x-r<=max[k])
  // Keep the entire path once a prop enters the action, including a later drop.
  const involved=new Set()
  if(!detail&&active)for(const f of frames)for(const b of f.bodies??[]){
    if(b.ground||!b.shape||!moving.has(b.proxyId??b.id))continue
    if(near(b.position,radius(b.shape)))involved.add(b.id)
  }
  if(!detail)for(const f of frames)for(const b of f.bodies??[]){
    if(b.ground||!b.shape)continue
    const dynamic=moving.has(b.proxyId??b.id)
    if(!active&&moving.size&&!dynamic)continue
    const r=radius(b.shape)
    if(active&&!involved.has(b.id)&&!near(b.position,0))continue
    if(Number.isFinite(r)&&(!active||r<=margin*2))include(b.position,r)
  }
  if(!Number.isFinite(lo[0]))for(const g of frames[0]?.fields??[]){
    if(!g.bounds)continue
    const [x,z,X,Z]=g.bounds
    include([x,g.y,z]);include([X,g.y,Z])
  }
  if(!Number.isFinite(lo[0]))throw Error('未找到可取景的演员、物件、布料或地表')
  const floorY=floor.length?floor.reduce((a,b)=>Math.abs(a-lo[1])<=Math.abs(b-lo[1])?a:b):Math.min(0,lo[1]-(close ? .08 : 0))
  if(skeleton&&Math.abs(floorY-lo[1])<.5)lo[1]=Math.min(floorY,lo[1])
  return {center:lo.map((x,i)=>(x+hi[i])/2),span:hi.map((x,i)=>x-lo[i]),floorY,close,actorIds}
}

export function raster({center,span,close=false,floorY=0,actorIds=[]},width,height,view=0,sideAngle=0){
  const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
  const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]]
  const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2]
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
  const clamp=x=>Math.min(1,Math.max(0,x))
  const pitch=view===2 ? .96 : close ? .38 : .24
  const yaw=view===2 ? .24 : view===3 ? -Math.PI*.5+sideAngle : (close?-.26:-.61)+view*Math.PI
  const C=Math.cos(yaw), S=Math.sin(yaw), V=Math.sin(pitch), U=Math.cos(pitch)
  const right=[C,0,-S],down=[S*V,-U,C*V],front=[S*U,V,C*U]
  const extent=axis=>dot(axis.map(Math.abs),span)
  const padding=close ? Math.max(.05,Math.max(...span)*.07) : .45
  const scale=Math.min(width/(extent(right)+(close?padding:.48)),height/(extent(down)+padding))
  function project(point){
    const p=sub(point,center)
    return [width/2+scale*dot(p,right),height/2+scale*dot(p,down),scale*dot(p,front)]
  }
  const pixels=new Uint8ClampedArray(width*height*4), z=new Float32Array(width*height)
  const floorColor=new Uint8ClampedArray(width*height*4),floorDepth=new Float32Array(width*height)
  // A fixed metric grid and a soft visual contact shadow on the support datum.
  for(let y=0;y<height;y++){
    const sy=(y-height/2)/scale, d=(sy*U+floorY-center[1])/V
    for(let x=0;x<width;x++){
      const sx=(x-width/2)/scale
      const X=center[0]+C*sx+S*(V*sy+U*d), Z=center[2]-S*sx+C*(V*sy+U*d)
      const grid=Math.min(Math.abs(X*4-Math.round(X*4)),Math.abs(Z*4-Math.round(Z*4)))
      const dist=(X-center[0])**2+(Z-center[2])**2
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
    const [cx,cy]=project([point[0],floorY,point[2]])
    const dx=rx*scale,dy=Math.max(2,rz*scale*V)
    const lo=Math.max(0,Math.floor(cx-dx)),hi=Math.min(width-1,cx+dx)
    for(let y=Math.max(0,Math.floor(cy-dy));y<=Math.min(height-1,cy+dy);y++){
      for(let x=lo;x<=hi;x++){
        const f=1-((x-cx)/dx)**2-((y-cy)/dy)**2
        if(f<=0||z[y*width+x]!==floorDepth[y*width+x])continue
        const i=(y*width+x)*4,k=1-f*f*strength
        pixels[i]*=k; pixels[i+1]*=k; pixels[i+2]*=k
      }
    }
  }
  // For each pixel solve for the foremost point on the swept sphere,
  // clamping the axial parameter to the two round ends.
  function capsule(u,v,radius,color){
    if(!u||!v||!(radius>0))return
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
  function triangle(a,b,c,color,wire=false,water=false){
    const u=sub(b,a),v=sub(c,a),n=cross(u,v),det=n[2]
    if(Math.abs(det)<1e-8)return
    const s=.54+.53*Math.abs(dot(n,lamp))/Math.sqrt(dot(n,n))
    const x0=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),x1=Math.min(width-1,Math.max(a[0],b[0],c[0]))
    const y0=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),y1=Math.min(height-1,Math.max(a[1],b[1],c[1]))
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const tx=x-a[0],ty=y-a[1],p=(tx*v[1]-ty*v[0])/det,q=(u[0]*ty-u[1]*tx)/det
      const edge=Math.min(p,q,1-p-q)
      if(edge < -1e-7)continue
      const id=y*width+x,d=a[2]+p*u[2]+q*v[2]
      if(water){
        // One translucent layer, depth checked against geometry already drawn.
        if(d<=z[id]+1e-4)continue
        z[id]=d
        const light=a[3]+p*(b[3]-a[3])+q*(c[3]-a[3])
        const tint=.35+.29*s
        const k=id*4
        pixels[k]=pixels[k]*.36+(48+128*light)*tint
        pixels[k+1]=pixels[k+1]*.36+(138+92*light)*tint
        pixels[k+2]=pixels[k+2]*.36+(175+66*light)*tint
      }else paint(id,d,color,wire?s*(.71+.29*clamp(edge*19)):s)
    }
  }
  function rotate(p,q){
    if(!q)return p
    const r=q.slice(0,3),u=cross(r,p),v=cross(r,u)
    return p.map((x,k)=>x+2*(q[3]*u[k]+v[k]))
  }
  function box(body,size){
    const points=[]
    for(let i=0;i<8;i++){
      const p=size.map((v,j)=>v*((i>>j)&1 ? .5 : -.5))
      points.push(project(add(body.position,rotate(p,body.rotation))))
    }
    const side=close?[122,163,222]:[170,113,76],top=close?[179,203,245]:[225,175,120]
    for(const [a,b,c,d] of [[0,1,3,2],[4,5,7,6],[0,1,5,4],[2,3,7,6],[0,2,6,4],[1,3,7,5]]){
      const color=a===2?top:side
      triangle(points[a],points[b],points[c],color)
      triangle(points[a],points[c],points[d],color)
    }
  }
  function cylinder(body){
    const {radius:r,height:h}=body.shape
    const place=p=>project(add(body.position,rotate(p,body.rotation)))
    const n=Math.min(64,Math.max(16,Math.ceil(Math.PI*Math.sqrt(scale*r))))
    const bottom=place([0,-h/2,0]),top=place([0,h/2,0])
    let a=place([r,-h/2,0]),b=place([r,h/2,0])
    for(let i=1;i<=n;i++){
      const theta=2*Math.PI*i/n,x=r*Math.cos(theta),z=r*Math.sin(theta)
      const c=place([x,-h/2,z]),d=place([x,h/2,z])
      triangle(a,c,d,[176,138,89]);triangle(a,d,b,[176,138,89])
      triangle(bottom,a,c,[135,100,78]);triangle(top,b,d,[242,194,145])
      a=c;b=d
    }
  }
  // Local positions are indexed triples. The mesh library is shared across
  // the take. Only world-space rigid poses are sampled per frame.
  const palette=[[161,193,237],[73,114,180],[241,226,188],[248,94,71]]
  function propMesh(pose,mesh){
    let triangles=0
    const {position,rotation,scale:s=[1,1,1]}=pose
    if(!position||!mesh?.primitives?.length)return false
    for(const part of mesh.primitives){
      const {positions:v,indices}=part
      if(!v?.length||!indices?.length)continue
      const color=palette[part.material%palette.length]??palette[0]
      const points=[]
      for(let i=0;i+2<v.length;i+=3){
        const local=[v[i]*s[0],v[i+1]*s[1],v[i+2]*s[2]]
        points.push(project(add(position,rotate(local,rotation))))
      }
      for(let i=0;i+2<indices.length;i+=3){
        const a=points[indices[i]],b=points[indices[i+1]],c=points[indices[i+2]]
        if(!a||!b||!c)continue
        triangle(a,b,c,color)
        triangles++
      }
    }
    return triangles>0
  }
  // World-space pads and chains are measurements. Do not rotate them a second
  // time, invent missing fingertips or draw a full palm mesh over a missing grip.
  function hand(h,wrist,base,light){
    const palm=h.palm,chains=Object.entries(h.fingers??{}).filter(([,c])=>c?.length)
    const roots=chains.filter(([digit])=>digit!=='thumb').map(([,c])=>c[0])
    const span=roots.length>1?Math.max(...roots.flatMap(a=>roots.map(b=>Math.hypot(...sub(a,b))))):.057
    const unit=Math.max(.55,Math.min(1.7,span/.061))
    const r=unit*.011
    if(palm){
      capsule(h.wrist??wrist,palm,r*1.88,base)
      capsule(palm,palm,r*2.2,base)
      if(!roots.length){
        capsule(add(palm,rotate([-r,0,0],h.rotation)),add(palm,rotate([r,0,0],h.rotation)),r*1.85,base)
      }
    }
    for(const [digit,chain] of chains){
      const thick=(h.radii?.[digit]??r)*(digit==='thumb'?1.18:digit==='little' ? .82 : 1)
      const root=chain[0]
      if(palm){
        const m=mid(palm,root)
        capsule(palm,m,thick*1.64,base)
        capsule(m,root,thick*1.3,base)
      }
      for(let i=0;i<chain.length;i++){
        const joint=chain[i],width=thick*(1-.26*i/chain.length)
        capsule(joint,joint,width*1.09,light)
        if(i+1<chain.length)capsule(joint,chain[i+1],width,base)
      }
    }
    for(const p of Object.values(h.pads??{})){
      capsule(palm,p,r*.07,light)
      capsule(p,p,r*.42,[250,237,186])
    }
  }
  function actor(a,index){
    const j=a.joints??{},hands=a.hands??{},id=actorIds.indexOf(a.id)
    const alternate=((id>=0?id:index)+(actorIds.length>1?1:0))%2
    const ivory=[235,226,205],near=alternate?[239,158,92]:[102,216,193]
    const far=alternate?[203,110,79]:[81,153,167],gold=[252,172,82]
    const hips=j.LeftThigh&&j.RightThigh&&mid(j.LeftThigh,j.RightThigh)
    const shoulders=j.LeftUpperArm&&j.RightUpperArm&&mid(j.LeftUpperArm,j.RightUpperArm)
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
      capsule(e,e,.064,col)
      const h=hands[side.toLowerCase()]??hands[side]
      if(h)hand(h,g,near,alternate?[255,199,135]:[155,238,225])
      else capsule(g,g,.035,gold)
    }
  }
  function water(grid){
    const {bounds,nx,nz,dx,dz,height,y}=grid
    if(!bounds)return
    const at=(x,h,z,light=0)=>{
      const p=project([x,y+h,z])
      p[2]+=.02
      p.push(light)
      return p
    }
    const [x,z,X,Z]=bounds
    const face=(a,b,c)=>triangle(a,b,c,null,false,true)
    if(!height?.length){
      const a=at(x,0,z),b=at(X,0,z),c=at(X,0,Z),d=at(x,0,Z)
      face(a,b,c);face(a,c,d)
      return
    }
    let prev=[]
    for(let j=0;j<nz;j++){
      const row=[]
      for(let i=0;i<nx;i++){
        const k=j*nx+i,h=height[k]
        const gx=(height[i+1<nx?k+1:k]-height[i?k-1:k])/(2*dx)
        const gz=(height[j+1<nz?k+nx:k]-height[j?k-nx:k])/(2*dz)
        const light=clamp(Math.hypot(gx,gz)*10+Math.abs(h)*23)
        row.push(at(x+dx*i,h,z+dz*j,light))
        if(i&&j){
          face(prev[i-1],prev[i],row[i])
          face(prev[i-1],row[i],row[i-1])
        }
      }
      prev=row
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
        // Small screen-depth bias to keep the diagnostic overlay on the floor.
        for(const a of p)a[2]+=.75
        triangle(p[0],p[1],p[2],color);triangle(p[0],p[2],p[3],color)
      }
      if(bendX){
        const q=bendX[k],r=bendZ[k],h=grid.bladeHeight??.32
        const high=Math.sqrt(Math.max(.0001,h*h-q*q-r*r))
        const color=[90,143+23*Math.sin(k*47),97]
        const root=project([x,y,w])
        const half=Math.max(.6,Math.abs(C)*.007*scale)
        triangle([root[0]-half,root[1],root[2]],[root[0]+half,root[1],root[2]],
          project([x+q,y+high,w+r]),color)
      }
    }
  }
  return function draw(frame,cloth=true,terrain=true,meshes){
    z.set(floorDepth)
    pixels.set(floorColor)
    const {actors=[],bodies=[],fields=[]}=frame
    const replaced=new Set()
    if(meshes)for(const pose of frame.meshPoses??[]){
      if(propMesh(pose,meshes[pose.geometry]))replaced.add(pose.id)
    }
    for(const a of actors){
      const j=a.joints??{}
      if(j.Pelvis)shade(j.Pelvis,.55,.68,.46)
      for(const foot of [j.LeftFoot,j.RightFoot])if(foot)shade(foot,.19,.22,.62*clamp(1.3-4*(foot[1]-floorY)))
    }
    for(const b of bodies)if(!b.ground&&!close&&!replaced.has(b.id))shade(b.position,.29,.36,.35)
    if(terrain)for(const grid of fields)field(grid)
    for(const b of bodies){
      if(b.ground||replaced.has(b.id))continue
      if(b.shape?.type==='box')box(b,b.shape.size)
      if(b.shape?.type==='cylinder')cylinder(b)
      if(b.shape?.type==='sphere')capsule(b.position,b.position,b.shape.radius,[236,102,77])
    }
    actors.forEach(actor)
    if(cloth)for(const item of frame.cloth??[]){
      const points=item.vertices.map(project)
      if(item.kind==='rope'){
        for(let i=1;i<points.length;i++)capsule(item.vertices[i-1],item.vertices[i],item.radius,[217,161,91])
      }else{
        for(const [a,b,c] of item.triangles)triangle(points[a],points[b],points[c],[104,129,195],true)
      }
    }
    if(terrain)for(const grid of fields)if(grid.kind==='water')water(grid)
    return pixels
  }
}
