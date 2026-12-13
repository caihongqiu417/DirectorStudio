import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

const pi=Math.PI
export function landscape(scene:T.Scene,light:boolean){
  const group=new T.Group(),fog=light?0xaccad0:0x344963
  scene.add(group)
  scene.fog=light?new T.Fog(fog,11.5,40):new T.FogExp2(fog,.044)
  scene.background=new T.Color(fog)
  let seed=35197
  const rnd=()=>((seed=(seed*48271)%2147483647)/2147483647)
  const batches:T.BufferGeometry[]=[]
  function put(geo:T.BufferGeometry,c:number,x:number,y:number,z:number,rot=0){
    const g=geo.index?geo.toNonIndexed():geo
    g.deleteAttribute('uv');g.rotateY(rot);g.translate(x,y,z)
    const values=new Float32Array(g.getAttribute('position').count*3),rgb=new T.Color(c)
    for(let i=0;i<values.length;i+=3)rgb.toArray(values,i)
    g.setAttribute('color',new T.BufferAttribute(values,3))
    batches.push(g)
  }
  const slab=light?0x546c76:0x3b495e
  const trim=light?0xe9c892:0xba9560
  const wall=light?0x99a7a6:0x303d53
  const platform=new T.CylinderGeometry(9.2,9.5,1.14,96)
  put(platform,slab,0,-.573,0)
  // 镶嵌石面以统一的脚底平面作为基准，环带留缝均在平面以内。
  for(const [i,r] of [1.6,3.85,5.85,7.8,9.1].entries()){
    const count=8*(i+1)
    for(let k=0;k<count;k++){
      const radius=[0,1.6,3.85,5.85,7.8][i]
      const seg=new T.RingGeometry(radius+.015,r-.014,16,1,k*2*pi/count+.002,2*pi/count-.004)
      seg.rotateX(-pi/2)
      put(seg,new T.Color(slab).multiplyScalar(.92+rnd()*.21).getHex(),0,0,0)
    }
  }
  const line=(r:number,w:number,c:number,angle=0,length=2*pi)=>{
    put(new T.RingGeometry(r,r+w,Math.ceil(144*length/(pi*2)),1,angle,length).rotateX(-pi/2),c,0,.003,0)
  }
  for(const r of [1.5,1.56,5.72,5.83,7.82,8.28,8.33,9.02])line(r,r===8.28?.043:.023,trim)
  for(let i=0;i<80;i++){
    const a=i*pi/40
    line(i%5===0?7.87:8.05,i%5===0?.35:.12,trim,a,.003)
    if(i%5===0)put(new T.OctahedronGeometry(.12).scale(.9,.08,2.4),trim,Math.sin(a)*5.82,.005,Math.cos(a)*5.82,a)
  }
  for(let i=0;i<12;i++){
    const a=i*pi/6
    put(new T.OctahedronGeometry(1).scale(i%3===0?.16:.08,.003,i%3===0?.72:.5),new T.Color(trim).multiplyScalar(.63).getHex(),Math.sin(a)*.74,.006,Math.cos(a)*.74,a)
  }
  const lamps:T.Vector3[]=[]
  for(let i=0;i<28;i++){
    const a=(i+.5)*pi/14,x=Math.sin(a)*8.84,z=Math.cos(a)*8.84
    if(z>3&&Math.abs(x)<7)continue
    if(i%4===0||i%4===3){
      const h=1.3+rnd()*2.6
      for(const [r,y,height,c] of [[.42,.14,.28,wall],[.34,.34,.12,trim],[.27,.38+h/2,h,wall],[.36,.36+h,.09,trim],[.43,h+.45,.13,wall]]){
        put(new T.CylinderGeometry(r,r*1.08,height,8),c,x,y,z,a)
      }
      lamps.push(new T.Vector3(x,h+.84,z))
    }else{
      put(new T.BoxGeometry(1.93,.23,.5),wall,x,.11,z,a)
      put(new T.BoxGeometry(1.96,.047,.49),trim,x,.23,z,a)
      if(i%2)lamps.push(new T.Vector3(x,.64,z))
    }
  }
  // 远景山脊与浮岛使用固定种子，相机旋转时保持遮挡关系。
  for(let i=0;i<150;i++){
    const a=rnd()*2*pi,d=14+rnd()*33,s=1+rnd()*5
    const h=s*(1+rnd()*1.8)
    put(new T.DodecahedronGeometry(1,0).scale(s,h,.72*s),light?0x628589:0x25324d,Math.cos(a)*d,-5-rnd()*6,Math.sin(a)*d,a)
  }
  for(let i=0;i<24;i++){
    const a=i*.74,d=12+rnd()*18,x=Math.cos(a)*d,z=Math.sin(a)*d
    const h=rnd()*3+.6
    if(Math.abs(z)<4)continue
    put(new T.CylinderGeometry(.24,.5,8+h,6),wall,x,h-5,z)
    put(new T.ConeGeometry(.7,1.3,5),trim,x,h-.4,z)
  }
  const building=new T.Mesh(mergeGeometries(batches),new T.MeshStandardMaterial({vertexColors:true,metalness:.17,roughness:.74}))
  building.receiveShadow=true;group.add(building)
  batches.forEach(g=>g.dispose())
  const lamp=new T.InstancedMesh(new T.OctahedronGeometry(.18).scale(.74,1.8,.74),new T.MeshBasicMaterial({color:new T.Color(3.2,1.9,.73)}),lamps.length)
  lamps.forEach((p,i)=>lamp.setMatrixAt(i,new T.Matrix4().makeTranslation(p)))
  group.add(lamp)
  const sky=new T.Mesh(new T.SphereGeometry(95,32,24),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    uniforms:{zenith:{value:new T.Color(light?0x477ba7:0x11152e)},horizon:{value:new T.Color(light?0xffe5bb:0x8f7794)},fog:{value:new T.Color(fog)}},
    vertexShader:'varying vec3 p; void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec3 p; uniform vec3 zenith,horizon,fog;void main(){
      vec3 d=normalize(p);float h=d.y;
      vec3 c=mix(fog,horizon,smoothstep(-.14,.045,h));c=mix(c,zenith,smoothstep(.01,.47,h));
      float m=distance(d,normalize(vec3(.55,.18,-1.)));
      c+=vec3(1.,.78,.45)*(.14*exp(-m*5.)+.7*(1.-smoothstep(.048,.049,m)));
      gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  }));group.add(sky)
  const points=new T.BufferGeometry().setFromPoints(Array.from({length:350},()=>new T.Vector3(rnd()*36-18,rnd()*13-.55,rnd()*24-18)))
  const flecks=new T.Points(points,new T.PointsMaterial({size:.029,color:0xffdfaa,transparent:true,opacity:.69,depthWrite:false}));group.add(flecks)
  const dome=new T.HemisphereLight(light?0xfff7eb:0xcee1ff,light?0xb9a594:0xb8a0b6,light?1.78:1.13)
  const sun=new T.DirectionalLight(0xffe6ca,light?2.05:1.62)
  sun.position.set(-5,8,3)
  sun.castShadow=true;sun.shadow.mapSize.set(1536,1536)
  Object.assign(sun.shadow.camera,{near:.2,far:26,left:-10,right:10,top:10,bottom:-10})
  sun.shadow.normalBias=.018;sun.shadow.bias=-.0002
  const rim=new T.DirectionalLight(light?0xa7e2ff:0x8bdfff,light?1.3:2.4);rim.position.set(1,3,-4)
  group.add(dome,sun,rim)
  return {sample(t:number){flecks.position.y=Math.sin(t*.6)*.12;flecks.rotation.y=t*.009;lamp.position.y=.05*Math.sin(3*t)},
    dispose(){scene.remove(group);group.traverse(o=>{if(o instanceof T.Mesh||o instanceof T.Points){o.geometry.dispose();o.material.dispose()}});lamp.dispose();sun.dispose()}}
}
