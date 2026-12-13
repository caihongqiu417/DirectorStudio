import { clamp, horizontal, lerp, mid, rect, rotate, worldXZ, entrySlabs, kerbDepth,
  type Compiled, type StreetSlice, type XZ, type XYZ } from '../../sdk/index.js'
import { bridgeStructure } from '../../sdk/landform/bridge.js'
import { riverHalfWidth } from '../../sdk/landform/corridor.js'

export type ViewOptions = {
  stroke:XZ[], selection:XZ[], active?:string, feet?:XYZ, reverse?:boolean, oblique?:boolean, issues?:XYZ[]
}

// A survey drawing. World heights, including the grading shoulders, are
// sampled just once per compiled snapshot. Neither view feeds navigation.
type HeightGrid = ReturnType<typeof survey>
const heights=new WeakMap<Compiled,HeightGrid>()
function survey(site:Compiled) {
  // Match the editable part of renderer/landscape.ts terrainAxis (metres,
  // same diagonal). No horizon samples are needed in this drafting view.
  const span=site.world.terrain.span, n=Math.ceil(clamp(span/.42,80,336)), pitch=span/n
  const y=new Float32Array((n+1)**2), water=new Float32Array(y.length)
  // Draw narrow channels as strips instead of clipping them to DEM cells.
  const pools=site.ground.masks.filter(m=>m.patch.mode==='water')
  // Frame and tint against the ungraded input, so comparing routes does not
  // change the camera or make an untouched hillside shift colour.
  let high=-Infinity,low=Infinity
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
    const p:XZ=[span*(i/n-.5),span*(j/n-.5)], k=j*(n+1)+i
    y[k]=site.ground.height(p)
    const pool=pools.find(m=>m.weight(p)>0)
    water[k]=pool?pool.node.position[1]+pool.patch.amount:site.world.terrain.water??-Infinity
    if((i===n||i%5===0)&&(j===n||j%5===0)){
      const top=Math.max(site.ground.sample(p).y,water[k])
      high=Math.max(high,top)
      low=Math.min(low,top)
    }
  }
  return {n,pitch,span,y,water,high,low}
}

type Point={x:number,y:number,d:number,h:number,r:number,g:number,b:number}
type RGB=[number,number,number]
const tone=(a:RGB,b:RGB,t:number):RGB=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t),lerp(a[2],b[2],t)]
const paper:RGB=[23,40,41],sand:RGB=[225,198,143],forest:RGB=[39,84,71],grass:RGB=[123,153,99]
// Light individual pier facets in world space so the reverse view shows
// the same illuminated faces. The joint shades come from the shared deck.
function light(a:XYZ,b:XYZ,c:XYZ) {
  const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2]
  const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u
  return .85+.32*(-.78*nx+.46*ny-.55*nz)/Math.max(1e-10,Math.hypot(nx,ny,nz))
}
function spacing(m:number) {
  const unit=10**Math.floor(Math.log10(m))
  return (m/unit>=5?5:m/unit>=2?2:1)*unit
}

// A small orthographic depth buffer keeps bridges above terrain from either
// side, including where the plan view has several surfaces at one X/Z.
function drawSite(site:Compiled,size:number,{active,oblique,reverse}:ViewOptions){
  if(!heights.has(site))heights.set(site,survey(site))
  const {n,pitch,span,y,water,low,high}=heights.get(site)!
  const layer=document.createElement('canvas')
  layer.width=layer.height=size
  // Resolve a 2 × 2 block per pixel for thin railings and curved kerbs.
  // Limit the transient buffers to 1,800² samples at the editor resolution.
  const samples=size<=900?2:1, pixels=size*samples
  const ctx=layer.getContext('2d')!,image=ctx.createImageData(pixels,pixels)
  const depth=new Float32Array(pixels*pixels).fill(-Infinity)
  const data=image.data
  const angle=oblique?Math.PI/6+(reverse?Math.PI:0):0
  const c=Math.cos(angle),s=Math.sin(angle),sin=oblique?.57:1,cos=Math.sqrt(1-sin*sin)
  const range=Math.max(high-low,span/80),h0=(high+low)/2
  const scale=size/(oblique?Math.max(span*1.46,span*1.42*sin+range*cos*1.12):span)
  const contour=spacing(range/10),grid=spacing(span/6)
  function project([x,z]:XZ,h:number,color:RGB=paper):Point{
    const along=x*s+z*c
    return {x:size/2+scale*(x*c-z*s),y:size/2+scale*(along*sin-(h-h0)*cos),
      d:along*cos+h*sin,h,r:color[0],g:color[1],b:color[2]}
  }
  function triangle(a:Point,b:Point,c:Point,land=false){
    const u=b.x-a.x,v=b.y-a.y,w=c.x-a.x,q=c.y-a.y,det=u*q-v*w
    if(Math.abs(det)<1e-9)return
    const left=Math.max(0,Math.floor(samples*Math.min(a.x,b.x,c.x))),right=Math.min(pixels-1,Math.ceil(samples*Math.max(a.x,b.x,c.x)))
    const top=Math.max(0,Math.floor(samples*Math.min(a.y,b.y,c.y))),bottom=Math.min(pixels-1,Math.ceil(samples*Math.max(a.y,b.y,c.y)))
    const dh1=b.h-a.h,dh2=c.h-a.h
    const derivative=land?Math.hypot(q*dh1-v*dh2,u*dh2-w*dh1)/Math.abs(det):0
    for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
      const dx=(i+.5)/samples-a.x,dy=(j+.5)/samples-a.y,t=(dx*q-dy*w)/det,f=(dy*u-dx*v)/det
      if(t< -1e-7||f< -1e-7||t+f>1.0000001)continue
      const k=j*pixels+i,d=a.d+(b.d-a.d)*t+(c.d-a.d)*f
      if(depth[k]>d)continue
      depth[k]=d
      let luminance=1
      if(land&&derivative>1e-7){
        const h=(a.h+t*dh1+f*dh2)/contour,nearest=Math.round(h)
        const px=Math.abs(h-nearest)*contour/derivative
        // Thin contours fade out when successive levels would fall on the same pixel.
        luminance-=clamp((nearest%5===0?1.55:1)-px)*.34*clamp(contour/derivative-1)
      }
      const out=k*4
      const grain=land?(((Math.imul(k,2654435761)>>>24)/255)-.5)*5:0
      data[out]=(a.r+t*(b.r-a.r)+f*(c.r-a.r))*luminance+grain
      data[out+1]=(a.g+t*(b.g-a.g)+f*(c.g-a.g))*luminance+grain
      data[out+2]=(a.b+t*(b.b-a.b)+f*(c.b-a.b))*luminance+grain
      data[out+3]=255
    }
  }
  function quad(a:Point,b:Point,c:Point,d:Point,land=false){
    triangle(a,b,c,land)
    triangle(a,c,d,land)
  }
  let row:Point[]=[]
  for(let j=0;j<=n;j++){
    const next:Point[]=[]
    for(let i=0;i<=n;i++){
      const k=j*(n+1)+i,h=y[k],wet=water[k]>h
      const dx=(y[i===n?k:k+1]-y[i?k-1:k])/(2*pitch)
      const dz=(y[j===n?k:k+n+1]-y[j?k-n-1:k])/(2*pitch)
      const light=(.78*dx+.55*dz+.46)/Math.hypot(1,dx,dz)
      const t=clamp((h-low)/range)
      let rgb=t<.54?tone(forest,grass,t/.54):tone(grass,sand,(t-.54)/.46)
      if(wet)rgb=tone([64,182,186],[17,93,119],clamp((water[k]-h)/Math.max(.8,span/80)))
      else rgb=tone(paper,rgb,clamp(.78+.58*light,.38,1.34))
      const point=project([pitch*i-span/2,pitch*j-span/2],Math.max(h,water[k]),rgb)
      next.push(point)
      if(i&&j)quad(row[i-1],row[i],point,next[i-1],!wet)
    }
    row=next
  }
  // The side cut of the survey tile makes the footprint legible in elevation.
  if(oblique){
    for(const [di,dj] of [[1,0],[0,1]]){
      const side=di?(c>0?n:0):(s>0?n:0)
      function edge(i:number,base:boolean){
        const x=di?i:side,z=dj?i:side,k=z*(n+1)+x
        const h=base?low-span*.028:Math.max(y[k],water[k])
        return project([pitch*x-span/2,pitch*z-span/2],h,base?[32,43,41]:di?[93,85,65]:[130,117,85])
      }
      for(let i=1;i<=n;i++)quad(edge(i-1,false),edge(i,false),edge(i,true),edge(i-1,true))
    }
  }

  const {ground}=site
  const vertex=([x,y,z]:XYZ,color:RGB)=>project([x,z],y,color)
  for(const road of ground.roads.values()){
    if(!road.node.visible)continue
    const {use}=road.route
    const bridge=use==='bridge',barrier=use==='rail'||use==='fence'||use==='wall'
    const color:RGB=road.node.id===active?[255,186,58]:use==='river'?[57,171,185]:
      bridge?[249,222,183]:barrier?[184,113,76]:[219,212,184]
    if(bridge){
      const {faces}=bridgeStructure(ground,road)
      const palette:Record<typeof faces[number]['role'],RGB>={deck:color,beam:[111,67,40],rail:[249,202,134],
        pier:[183,157,133],post:[129,83,53]}
      for(const {role,points:[a,b,c],shade} of faces){
        const rgb=tone(paper,palette[role],shade*(role==='deck'?1:light(a,b,c)))
        triangle(vertex(a,rgb),vertex(b,rgb),vertex(c,rgb))
      }
      continue
    }
    if(use==='road'){
      // Use the medial-axis cuts, outside fans and exposed kerbs of the SDK,
      // including at folded bends where a constant-width offset self-intersects.
      const {cells,tops}=ground.sections(road)
      const steps=clamp(Math.ceil(road.width/2/.63),1,14)
      const slices=new WeakMap<StreetSlice,Point[]>()
      function sectionPoints(slice:StreetSlice){
        let result=slices.get(slice)
        if(!result){
          result=Array.from({length:steps+1},(_,i)=>{
            const p=mid(slice.center,slice.edge,i/steps)
            return project(p,ground.streetHeight(road,p),color)
          })
          slices.set(slice,result)
        }
        return result
      }
      const kerb=tone(paper,color,.56)
      for(const cell of cells){
        const a=sectionPoints(cell.a),b=sectionPoints(cell.b)
        for(let i=0;i<steps;i++){
          const l=cell.side>0?i:i+1,r=cell.side>0?i+1:i
          quad(a[l],b[l],b[r],a[r])
        }
        const top=tops.get(cell)
        if(!top)continue
        const [a1,b1,c1,d1]=top.map(p=>vertex(p,kerb))
        quad(a1,b1,c1,d1)
        if(oblique){
          const low=top.map(([x,y,z])=>project([x,z],y-kerbDepth,paper))
          for(const i of [0,2])quad(vertex(top[i],kerb),vertex(top[i+1],kerb),low[i+1],low[i])
        }
      }
      continue
    }
    const half=use==='river'?riverHalfWidth(road.width):road.width/2
    const count=Math.ceil(road.curve.length/(use==='river'?.52:use==='stairs'?.39:1.1))
    let prev:Point[]=[]
    for(let i=0;i<=count;i++){
      const t=i/count
      const section=[-1,-.82,0,.82,1].map(f=>{
        const p=road.curve.at(t,f*half).point
        const h=site.ground.roadHeight(road,t,f*half)+(barrier?(use==='wall'?2.35:1.12):0)
        const shade=use==='river'?tone([20,114,146],color,Math.abs(f)):Math.abs(f)===1?tone(paper,color,.26):color
        return project(p,h,shade)
      })
      if(i)for(let j=1;j<section.length;j++)quad(prev[j-1],prev[j],section[j],section[j-1])
      prev=section
    }
  }
  // Draw compiled collision proxies rather than guessing from asset names.
  function block(rim:XZ[],base:number,top:number,color:RGB){
    const upper=rim.map(p=>project(p,top,color))
    for(let i=2;i<rim.length;i++)triangle(upper[0],upper[i-1],upper[i])
    if(!oblique)return
    for(let i=0;i<rim.length;i++){
      const a=rim[i],b=rim[(i+1)%rim.length],side=tone(paper,color,i%2?.52:.72)
      quad(project(a,top,side),project(b,top,side),project(b,base,side),project(a,base,side))
    }
  }
  for(const n of site.objects)if(n.body.kind==='building')for(const slab of entrySlabs(n.body)){
    const rim=rect([0,slab.z],slab.width,slab.depth).map(p=>worldXZ(n,p))
    block(rim,n.position[1],n.position[1]+slab.top*n.scale[1],[169,158,128])
  }
  for(const o of site.obstacles){
    if('bridgePart' in o&&o.bridgePart)continue
    const [u,v]=o.half
    const corners=o.round?Array.from({length:10},(_,i)=>rotate([u,0],i*36)):rect([0,0],u*2,v*2)
    const rim=corners.map((p):XZ=>{
      const [x,z]=rotate(p,o.yaw)
      return [o.center[0]+x,o.center[1]+z]
    })
    block(rim,o.low,o.high,site.byId.get(o.id)?.locked?[222,141,102]:[218,206,179])
  }
  if(samples===1)ctx.putImageData(image,0,0)
  else {
    const resolved=ctx.createImageData(size,size)
    for(let i=0;i<data.length;i+=4)if(!data[i+3]){
      data[i]=19;data[i+1]=39;data[i+2]=42
    }
    for(let j=0;j<size;j++)for(let i=0;i<size;i++){
      const k=(j*size+i)*4,p=(j*pixels+i)*8,q=p+pixels*4
      for(let c=0;c<3;c++)resolved.data[k+c]=(data[p+c]+data[p+4+c]+data[q+c]+data[q+4+c])*.25
      resolved.data[k+3]=255
    }
    ctx.putImageData(resolved,0,0)
  }
  ctx.globalCompositeOperation='destination-over'
  ctx.fillStyle='#13272a'
  ctx.fillRect(0,0,size,size)
  ctx.globalCompositeOperation='source-over'
  if(!oblique){
    ctx.lineWidth=1
    ctx.strokeStyle='#f8ffe922'
    ctx.beginPath()
    for(let i=Math.ceil(-span/(grid*2));i<=span/(grid*2);i++){
      const p=Math.round(size/2+i*grid*scale)+.5
      ctx.moveTo(0,p);ctx.lineTo(size,p)
      ctx.moveTo(p,0);ctx.lineTo(p,size)
    }
    ctx.stroke()
  }
  const bar=spacing(size/(7*scale)),x=size*.04,z=size*.902
  ctx.strokeStyle='#fffde9'
  ctx.fillStyle='#fffde9'
  ctx.shadowColor='#0b1822'
  ctx.shadowBlur=4
  ctx.lineWidth=3
  ctx.beginPath()
  ctx.moveTo(x,z-7);ctx.lineTo(x,z);ctx.lineTo(x+bar*scale,z);ctx.lineTo(x+bar*scale,z-7)
  ctx.stroke()
  ctx.font='bold '+Math.round(size*.019)+'px system-ui'
  ctx.fillText(bar+' m',x,z-14)
  return {layer,project}
}

const cache=new WeakMap<Compiled,Map<string,ReturnType<typeof drawSite>>>()
export function renderView(canvas:HTMLCanvasElement,site:Compiled,options:ViewOptions):void {
  const {stroke,selection,active,feet,issues=[]}=options,size=canvas.width
  const key=[size,options.oblique?options.reverse?'back':'front':'plan',active].join('/')
  if(!cache.has(site))cache.set(site,new Map())
  const views=cache.get(site)!
  if(!views.has(key)){
    if(views.size>=4)views.delete(views.keys().next().value!)
    views.set(key,drawSite(site,size,options))
  }
  const {layer,project}=views.get(key)!,ctx=canvas.getContext('2d')!
  ctx.save()
  ctx.drawImage(layer,0,0)
  const unit=size/900
  ctx.lineJoin=ctx.lineCap='round'
  ctx.shadowColor='#0a212ac0'
  ctx.shadowBlur=4*unit
  const surface=(p:XZ)=>project(p,options.oblique?site.ground.height(p):0)
  function sketch(points:XZ[],color:string,closed:boolean){
    if(!points.length)return
    ctx.beginPath()
    for(const p of points){const {x,y}=surface(p);ctx.lineTo(x,y)}
    if(closed){
      ctx.closePath()
      ctx.fillStyle=color+'15'
      ctx.fill()
    }
    ctx.lineWidth=unit*(closed?3:4)
    ctx.strokeStyle=color
    ctx.setLineDash((closed?[12,7]:active?[5,10]:[]).map(x=>x*unit))
    ctx.stroke()
    ctx.setLineDash([])
  }
  function marker(point:Point,color:string,label:string){
    const {x,y}=point
    ctx.beginPath()
    ctx.arc(x,y,(label?16:10)*unit,0,Math.PI*2)
    ctx.lineWidth=3*unit
    ctx.strokeStyle='#fffef3'
    ctx.fillStyle=color
    ctx.fill()
    ctx.stroke()
    ctx.save()
    ctx.shadowBlur=0
    ctx.fillStyle='#ffffff'
    ctx.font='bold '+Math.round(18*unit)+'px system-ui'
    ctx.textAlign='center';ctx.textBaseline='middle'
    ctx.fillText(label,x,y)
    ctx.restore()
  }
  sketch(selection,'#82ffdc',true)
  sketch(stroke,'#ffffff',false)
  const road=active?site.ground.roads.get(active):undefined
  for(const t of [0,1]){
    const mark=road?project(road.curve.at(t).point,site.ground.roadHeight(road,t)):
      stroke.length>t?surface(stroke[t?stroke.length-1:0]):undefined
    if(mark)marker(mark,t?'#ab5619':'#096963',t?'终':'起')
  }
  for(const p of issues)marker(project(horizontal(p),p[1]),'#ce3b39','!')
  if(feet)marker(project(horizontal(feet),feet[1]),'#1376fa','')
  ctx.restore()
}
