import * as T from 'three'

export function atmosphere(scene){
  let seed=735
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const box=new T.BoxGeometry(), orb=new T.SphereGeometry(1,20,16)
  const unlit=color=>new T.MeshBasicMaterial({color})
  function prop(g,m,x,y,z,w,h,d){
    const p=new T.Mesh(g,m.isMaterial?m:new T.MeshStandardMaterial({color:m}))
    scene.add(p); p.position.set(x,y,z); p.scale.set(w,h,d)
    return p
  }
  const cube=(...a)=>prop(box,...a)
  const c=document.createElement('canvas')
  c.width=c.height=128
  const ctx=c.getContext('2d'),gradient=ctx.createRadialGradient(64,64,0,64,64,64)
  for (const [r,v] of [[0,1],[.12,.67],[.34,.23],[.65,.055],[1,0]])
    gradient.addColorStop(r,'rgba(255,255,255,'+v+')')
  ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128)
  const glow=new T.CanvasTexture(c)
  function halo(x,y,z,s,color,opacity=1){
    const sprite=new T.Sprite(new T.SpriteMaterial({map:glow,color,transparent:true,opacity,blending:T.AdditiveBlending,depthWrite:false}))
    sprite.position.set(x,y,z);sprite.scale.setScalar(s);scene.add(sprite);return sprite
  }
  scene.fog=new T.FogExp2(0x536294,.036)
  scene.background=new T.Color(0x1a2342)
  const sky=new T.Mesh(new T.SphereGeometry(78,48,32),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    vertexShader:'varying vec3 v; void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec3 v;
    float hash(vec2 p){return fract(sin(dot(p,vec2(91.15,37.17)))*12345.67);}
    float haze(vec2 p){
      vec2 i=floor(p),s=smoothstep(0.,1.,fract(p));
      return mix(mix(hash(i),hash(i+vec2(1,0)),s.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),s.x),s.y);
    }
    void main(){
      vec3 dir=normalize(v);
      float y=smoothstep(-.095,.35,dir.y);
      vec3 col=mix(vec3(.42,.20,.255),vec3(.009,.024,.105),pow(y,.58));
      vec2 p=vec2(dir.x*8.,dir.y*34.);
      float cloud=.5*haze(p)+.3*haze(p*2.1)+.2*haze(p*4.2);
      col+=vec3(.165,.057,.038)*smoothstep(.44,.83,cloud);
      float d=distance(normalize(vec3(.02,.158,-1.)),dir);
      col+=vec3(.32,.57,.87)*exp(-8.*d)+vec3(2.5,2.1,1.65)*(1.-smoothstep(.054,.056,d));
      gl_FragColor=vec4(col,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  }))
  scene.add(sky)
  scene.add(new T.HemisphereLight(0xc2d9ff,0xc495ad,1.32))
  const sun=new T.DirectionalLight(0xffdcac,2.25)
  sun.position.set(-4,6,4)
  sun.castShadow=true
  sun.shadow.mapSize.set(1024,1024)
  Object.assign(sun.shadow.camera,{left:-5,right:5,top:4,bottom:-4,near:.3,far:22})
  sun.shadow.normalBias=.008
  scene.add(sun)
  const back=new T.DirectionalLight(0x99dfff,3.9)
  back.position.set(1,3,-4)
  scene.add(back)
  const shore=prop(new T.PlaneGeometry(100,100),0x324669,0,-1.25,0,1,1,1)
  shore.rotation.x=-Math.PI/2
  const peaks=new T.ConeGeometry(1,1,7)
  for(const s of [-1,1]){
    for(let i=0;i<52;i++){
      const x=rnd()*60-30, z=s*(14+rnd()*18), h=2+rnd()*3.8+Math.abs(x)*.26
      const m=prop(peaks,unlit(i%2?0x263359:0x252d51),x,h*.5-3,z,3+rnd()*5,h,4)
      m.rotation.z=(rnd()-.5)*.8
    }
    for(let i=0;i<60;i++){
      const x=rnd()*45-22,z=s*(9+rnd()*7),h=.55+rnd()*1.55
      if(Math.abs(x)<3)continue
      prop(peaks,unlit(0x243956),x,-1+h/2,z,.5,h,.5)
      prop(peaks,unlit(0x293a56),x,-.52+h/2,z,.4,h,.4)
    }
  }
  // 石桥每排使用不同的横向接缝，中央留出完整表演面。
  const stone=[0x495169,0x555972,0x50566b,0x424b64]
  for(let i=-4;i<=4;i++)for(let k=-7;k<=7;k++){
    const slab=cube(stone[Math.floor(rnd()*4)],k*1.23+(i%2)*.46,-.15,i*.57,1.22,.3,.558)
    slab.receiveShadow=true
  }
  for(const side of [-1,1]){
    const z=side*2.36
    cube(0x20223a,0,.06,z,18,.13,.3)
    cube(0xa68552,0,.135,z,18,.015,.21)
    for(const x of [-7,-4.6,-2.65,2.65,4.6,7]){
      const y=.89
      cube(0x28304b,x,.33,z,.28,.65,.28)
      cube(0xb87945,x,.65,z,.37,.075,.37)
      cube(0x1a2035,x,y+.28,z,.45,.076,.45)
      const light=prop(orb,unlit(0xffc573),x,y,z,.145,.225,.145)
      light.material.toneMapped=false
      halo(x,y,z,1.7,0xff7122,.95)
      if(Math.abs(x)<3 && side<0){
        const point=new T.PointLight(0xff9340,5,4)
        point.position.set(x,y,z+.25);scene.add(point)
      }
      for(const d of [-1,1])cube(0x24192b,x+d*.145,y,z,.033,.48,.033)
    }
  }
  // 合并远景的灯和水纹，减少每帧的绘制次数。
  const lights=[]
  for(let i=0;i<370;i++)lights.push(rnd()*60-30,rnd()*12+1,-10-rnd()*28)
  const stars=new T.Points(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(lights,3)),
    new T.PointsMaterial({size:.043,color:0xffcf9d,fog:false}))
  scene.add(stars)
  const sparks=[]
  for(let i=0;i<125;i++)sparks.push(rnd()*13-6.5,rnd()*4,rnd()*10-6)
  const dust=new T.Points(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(sparks,3)),
    new T.PointsMaterial({size:.09,map:glow,color:0xffb653,transparent:true,depthWrite:false,blending:T.AdditiveBlending}))
  scene.add(dust)
  const water=new T.InstancedMesh(box,unlit(0x8195bc),180)
  const m=new T.Matrix4()
  for(let i=0;i<180;i++)water.setMatrixAt(i,m.makeScale(.08+rnd()*.55,.01,.032).setPosition((rnd()-.5)*15,-1.23,-2.5-rnd()*14))
  scene.add(water)
  return {glow,halo,update(t){
    dust.rotation.y=t*.046
    dust.position.y=.19*Math.sin(t*1.3)
    water.position.x=Math.sin(t*.43)*.17
    stars.rotation.z=.004*Math.sin(t*.33)
  }}
}
