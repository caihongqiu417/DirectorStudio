import * as T from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import type { Ground, Road } from '../sdk/land.js'
import type { XYZ, XZ, Shape } from '../sdk/model.js'
import { clamp, dist, mid, rng, v3 } from '../sdk/geometry.js'
import { kerbDepth, type StreetSlice } from '../sdk/streets.js'
import { Batch, Palette, V } from './kit.js'

const ripple = {
  name:'WaterSurface',
  uniforms:{
    color:{value:new T.Color()},textureMatrix:{value:new T.Matrix4()},tDiffuse:{value:null},
    uTime:{value:0},uWeather:{value:0},daylight:{value:1},sunDir:{value:V()},haze:{value:new T.Color('#bdd2d9')},
  },
  vertexShader:`
    uniform mat4 textureMatrix;
    varying vec4 vScreen;
    varying vec3 vWorld;
    void main() {
      vWorld=(modelMatrix*vec4(position,1.)).xyz;
      vScreen=textureMatrix*vec4(position,1.);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
  fragmentShader:`
    uniform vec3 color, sunDir, haze;
    uniform sampler2D tDiffuse;
    uniform float uTime, uWeather, daylight;
    varying vec3 vWorld;
    varying vec4 vScreen;
    float h(vec2 p) {
      vec3 a=fract(p.xyx*vec3(.133,.109,.097));
      a+=dot(a,a.yzx+19.19);
      return fract((a.x+a.y)*a.z);
    }
    float n(vec2 p) {
      vec2 i=floor(p),f=fract(p);
      f=f*f*(3.-2.*f);
      return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);
    }
    void main() {
      float t=uTime*(.27+.58*uWeather);
      vec2 p=vWorld.xz;
      vec2 a=p*vec2(2.1,9.1);
      float noise=n(.22*a+vec2(t,0.))*.5+n(1.8*a+vec2(.8*t,-t))*.35+n(a*5.+vec2(t,t))*.15;
      vec2 d=vec2(n(p*4.7+t*.31)-.5,noise-.5);
      vec3 normal=normalize(vec3(d.x*.16,1.,d.y*.3));
      vec3 ray=cameraPosition-vWorld;
      float fresnel=.14+.83*pow(1.-max(0.,dot(normal,normalize(ray))),3.);
      vec3 reflection=texture2D(tDiffuse,vScreen.xy/vScreen.w+d*vec2(.016,.048)*(.42+uWeather)).rgb;
      float glitter=pow(max(0.,dot(reflect(-normalize(ray),normal),sunDir)),225.);
      vec3 base=color*(.81+.35*noise)*mix(vec3(.18,.29,.48),vec3(1.),daylight);
      vec3 highlight=mix(vec3(.17,.26,.42),vec3(1.,.86,.61),daylight);
      vec3 light=mix(base,reflection,fresnel)+highlight*glitter*2.3;
      gl_FragColor=vec4(mix(light,haze,smoothstep(20.,260.,length(ray))*.81),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}

/** All waves on a sheet share a single horizontal reflection. Skip secondary
 * reflections and map view: a water mesh cannot recursively reflect another. */
export function water(geometry:T.BufferGeometry,level:number) {
  geometry.translate(0,-level,0).rotateX(Math.PI/2)
  const mesh=new Reflector(geometry,{shader:ripple,clipBias:.002,color:0x20494b,
    textureWidth:960,textureHeight:600,multisample:0})
  mesh.position.y=level
  mesh.rotation.x=-Math.PI/2
  mesh.name='水面'
  mesh.userData.water=true
  const update=mesh.onBeforeRender
  mesh.onBeforeRender=function(renderer,scene,camera,geo,material,group){
    if(mesh.userData.muted||!(camera instanceof T.PerspectiveCamera)||camera.userData.reflected||scene.overrideMaterial)return
    mesh.camera.userData.reflected=true
    update.call(mesh,renderer,scene,camera,geo,material,group)
  }
  return mesh
}

/** Project in world metres across junctions. Collapsed inside sections and
 * circular outer joins use a single triangle at the tip of each wedge. */
function street(land:Ground,road:Road,pal:Palette){
  const batch=new Batch(),material=pal.finish(road.route.surface),rim=pal.finish('ashlar','#a1a19a')
  const widthSteps=clamp(Math.ceil(road.width/2/.63),1,14)
  const rnd=rng('edging')
  // Endpoints are part of a road. World metres are rounded to Float32 in
  // the mesh and may round again after conversion to host units. Bound the
  // rounding at the two open cuts so the route's own anchors stay covered.
  // The route, arc length, cross sections and sampled heights stay authored.
  const points=road.curve.points,ends=new Map<XZ,XZ>()
  if(dist(points[0],points.at(-1)!)>1e-6){
    const cut=(p:XZ,q:XZ)=>{
      const length=dist(p,q)
      if(!length)return
      const [x,,z]=road.node.position
      const size=Math.max(1,Math.abs(p[0]),Math.abs(p[1]),Math.abs(x),Math.abs(z))+road.width
      const fraction=Math.min(.01,size*2**-22/length)
      ends.set(p,[(p[0]-q[0])*fraction,(p[1]-q[1])*fraction])
    }
    cut(points[0],points[1])
    cut(points.at(-1)!,points.at(-2)!)
  }
  const position=(s:StreetSlice,f:number,h=0)=>{
    const p=mid(s.center,s.edge,f),shift=ends.get(s.center)
    const y=land.streetHeight(road,p)+h
    if(shift){
      const half=land.world.terrain.span/2
      for(const i of [0,1])if(Math.abs(p[i])<=half)p[i]=clamp(p[i]+shift[i],-half,half)
    }
    return v3(p,y)
  }
  const {cells,tops}=land.sections(road)
  // The inside of a bend can require extra bisections during offset trimming.
  // Use the union of those stations on the shared centre line. A long edge on
  // one half meeting two shorter edges on the other leaves a vertical crack
  // on a slope, and even flat XZ positions may round apart in Float32.
  const stations=new Set(cells.flatMap(({a,b})=>[a.center.join(),b.center.join()]))
  function join(a:XZ,b:XZ,out:XYZ[]){
    if(dist(a,b)<1e-6)return
    const p=mid(a,b)
    if(!stations.has(p.join()))return
    join(a,p,out)
    out.push(v3(p,land.streetHeight(road,p)))
    join(p,b,out)
  }
  for(const cell of cells){
    const {a,b,side,edge}=cell
    for(let i=0;i<widthSteps;i++){
      const lo=i/widthSteps,hi=(i+1)/widthSteps
      const left=side>0?lo:hi,right=side>0?hi:lo
      const vertices=[position(a,left),position(b,left),position(b,right),position(a,right)]
      if(!i){
        // Rotate the same fan to start at the outer corner opposite the
        // subdivided edge. Keep the original diagonal and all kerb vertices.
        const extra:XYZ[]=[]
        if(side>0)join(a.center,b.center,extra)
        else join(b.center,a.center,extra)
        if(extra.length){
          if(side>0)vertices.push(...vertices.splice(0,2))
          vertices.splice(3,0,...extra)
        }
      }
      const unique=vertices.filter((p,k)=>{
        const q=vertices[(k+vertices.length-1)%vertices.length]
        return Math.hypot(p[0]-q[0],p[2]-q[2])>1e-7
      })
      if(unique.length<3)continue
      const repeat=2.6 // metres per material repeat, as on adjoining stairs
      const grime=unique.map(([x,,z])=>{
        if(!edge||road.route.border||i!==widthSteps-1)return 1
        const gap=road.width/2-road.curve.nearest([x,z],true).distance
        return 1-clamp(1-gap/.45)*(.35+.24*land.noise(x*1.6,z*1.6))
      })
      batch.face(material,unique,unique.flatMap(([x,,z])=>[x/repeat,z/repeat]),grime)
    }
    if(!edge)continue
    const top=tops.get(cell)
    if(top){
      const shade=.65+rnd()*.29
      const low=top.map(([x,y,z]):XYZ=>[x,y-kerbDepth,z])
      batch.quad(rim,...top,1.7,shade)
      batch.quad(rim,low[3],low[2],low[1],low[0],1.7,shade*.65)
      for(let i=0;i<4;i++){
        const j=(i+1)%4
        batch.quad(rim,low[i],low[j],top[j],top[i],1.7,shade*.8,shade)
      }
    }
    const p=side>0?a:b,q=side>0?b:a
    batch.quad(material,position(p,1,-.55),position(q,1,-.55),position(q,1),position(p,1),2,.24,.62)
  }
  return batch.emit(road.node.name)
}

export function ribbon(land:Ground,road:Road,pal:Palette):T.Object3D {
  const {curve,width,route,node}=road
  const {use}=route
  if(use==='road')return street(land,road,pal)
  const beam=use==='bridge', river=use==='river', stairs=use==='stairs', wall=use==='wall',
    bars=use==='fence'||use==='rail'
  const half=width/2, len=curve.length
  const main=pal.finish(route.surface), rim=pal.finish(beam?'board':'ashlar','#a1a19a'),
    wood=pal.finish('wood','#987457'),stone=pal.finish('stone','#aaa18e')
  const b=new Batch()
  const point=(t:number,side:number,h=0):XYZ=>v3(curve.at(t,side).point,land.roadHeight(road,t,side)+h)
  const count=Math.ceil(len/(stairs?.39:beam?.45:bars||wall?1.1:.52))
  const columnCount=beam||river?1:clamp(Math.ceil(width/.63),2,28)
  const channel:XYZ[]=[], indices:number[]=[]
  const rnd=rng('edging')
  for(let i=0;i<count;i++){
    const t=i/count,u=(i+1)/count
    if(river) {
      const k=channel.length
      channel.push(point(t,-half*1.12),point(u,-half*1.12),point(u,half*1.12),point(t,half*1.12))
      indices.push(k,k+1,k+2,k,k+2,k+3)
      continue
    }
    if(wall||bars){
      const height=wall?2.35:1.12
      const p=curve.at(t),q=curve.at(u)
      const a=point(t,0),c=point(u,0)
      const l=dist(p.point,q.point)
      if(wall) {
        const y=Math.min(a[1],c[1])-.32
        b.box(main,[(a[0]+c[0])/2,y+height/2,(a[2]+c[2])/2],[width,height,l+.025],p.yaw)
        b.box(rim,[(a[0]+c[0])/2,y+height,(a[2]+c[2])/2],[width+.22,.18,l+.04],p.yaw)
      } else {
        const bar=Math.min(.24,width)
        b.box(main,point(t,0,.48),[bar,1.23,bar],p.yaw)
        if(i===count-1)b.box(main,point(1,0,.48),[bar,1.23,bar],q.yaw)
        for(const h of [.45,.95])b.beam(main,point(t,0,h),point(u,0,h),bar*.68,bar*.57)
      }
      continue
    }
    for(let j=0;j<columnCount;j++){
      const l=width*(j/columnCount-.5),r=width*((j+1)/columnCount-.5)
      const a=point(t,l),d=point(t,r),e=point(u,l),f=point(u,r)
      if(stairs){
        const next=e[1]
        e[1]=f[1]=d[1]=a[1]=Math.max(a[1],e[1])
        const height=next-land.roadHeight(road,t)
        const p=height<0?e:a,q=height<0?f:d
        b.quad(main,[p[0],p[1]-Math.abs(height)-.1,p[2]],[q[0],q[1]-Math.abs(height)-.1,q[2]],q,p)
      }
      const scale=beam?1.4:2.6
      const v=t*len/scale,w=u*len/scale
      const oa=j===0?.56:1,ob=j===columnCount-1?.55:1
      b.face(main,[a,e,f,d],[l/scale,v,l/scale,w,r/scale,w,r/scale,v],[oa,oa,ob,ob])
    }
    if(beam) {
      b.beam(rim,point(t,-half,.009),point(t,half,.009),.025,.025,.52)
      for(const side of [-half,half])b.beam(wood,point(t,side,-.15),point(u,side,-.15),.36,.18)
    }
    if(route.border&&!beam)for(const s of [-1,1]){
      const at=half*s, high=.035+rnd()*.04, y=point(t,at,high), z=point(u,at,high)
      b.beam(rim,y,z,.15,.21,.65+rnd()*.29)
    }
    if(!beam)for(const s of [-1,1]){
      const p=point(t,s*half),q=point(u,s*half)
      b.quad(main,[p[0],p[1]-.55,p[2]],[q[0],q[1]-.55,q[2]],q,p,2,.24,.62)
    }
  }
  if(river) {
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(channel.flat(),3))
    geo.setIndex(indices);geo.computeVertexNormals()
    return water(geo,land.roadHeight(road,0))
  }
  if(beam) {
    const n=Math.ceil(len/1.85)
    for(let i=0;i<=n;i++)for(const s of [-1,1]){
      const side=s*(half-.105),t=i/n
      if(route.border){
        b.box(wood,point(t,side,.46),[.16,1.29,.16],curve.at(t).yaw)
        b.box(rim,point(t,side,1.12),[.21,.09,.21],curve.at(t).yaw)
        if(i)for(const h of [.34,.97])b.beam(wood,point((i-1)/n,side,h),point(t,side,h),.102,.13)
      }
      if(i===0||i===n||i%3===0) {
        const p=point(t,side)
        const h=Math.max(.32,p[1]-land.height([p[0],p[2]])+.72)
        b.cylinder(stone,[p[0],p[1]-h,p[2]],.32,h,8,.21)
      }
    }
  }
  return b.emit(node.name)
}

export function polygon(points:XZ[],y:number) {
  const geo=new T.ShapeGeometry(new T.Shape(points.map(([x,z])=>new T.Vector2(x,-z))))
  geo.rotateX(-Math.PI/2).translate(0,y,0)
  return geo
}

export function primitive(shape:Shape,pal:Palette) {
  const {width:w,depth:d,height:h}=shape
  const mat=pal.finish(shape.surface)
  let geo:T.BufferGeometry
  switch(shape.shape){
    case 'box':{
      const b=new Batch()
      b.box(mat,[0,h*.5,0],[w,h,d])
      return b.emit('体块')
    }
    case 'extrusion':{
      const contour=new T.Shape(shape.area!.map(([x,z])=>new T.Vector2(x,-z)))
      geo=new T.ExtrudeGeometry(contour,{depth:h,bevelEnabled:false}).rotateX(-Math.PI/2)
      break
    }
    case 'arch':{
      const path=new T.Shape(),r=Math.min(w/2,h),a=Math.max(.02,r*.68)
      path.moveTo(-r,0);path.lineTo(-r,h-r);path.absarc(0,h-r,r,Math.PI,0,true)
      path.lineTo(r,0);path.lineTo(a,0);path.absarc(0,h-r,a,0,Math.PI,false);path.lineTo(-a,0)
      geo=new T.ExtrudeGeometry(path,{depth:d,bevelSize:.03,bevelThickness:.03,bevelSegments:2}).translate(0,0,-d/2)
      break
    }
    case 'cylinder':case 'cone':
      geo=new T.CylinderGeometry(shape.shape==='cone'?0:.5,.5,1,32).scale(w,h,d).translate(0,h*.5,0);break
    case 'ring':geo=new T.TorusGeometry(.4,.1,12,40).scale(w,h,d).translate(0,h*.5,0);break
    case 'sphere':geo=new T.SphereGeometry(.5,36,18).scale(w,h,d).translate(0,h*.5,0);break
  }
  geo.setAttribute('color',new T.BufferAttribute(new Float32Array(geo.attributes.position.count*3).fill(1),3))
  const mesh=new T.Mesh(geo,mat)
  mesh.castShadow=mesh.receiveShadow=true
  return mesh
}
