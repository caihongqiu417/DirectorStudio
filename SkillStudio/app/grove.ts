import * as T from 'three'

const tau=Math.PI*2
const {sin,cos}=Math
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const C=(hex:number)=>new T.Color(hex)
const radial=(a:number,r:number,y=0)=>V(sin(a)*r,y,cos(a)*r)

/** Flat shaded batches keep the entire forest to a few draws. Each tree shares
 * one object centre so the camera corridor can hide whole trees on narrow screens. */
class GroveBatch {
  private xyz:number[]=[]
  private colors:number[]=[]
  private bases:number[]=[]
  center=V()
  tri(a:T.Vector3,b:T.Vector3,c:T.Vector3,tint:T.Color){
    this.xyz.push(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z)
    for(let i=0;i<3;i++){
      this.colors.push(tint.r,tint.g,tint.b)
      this.bases.push(this.center.x,this.center.z)
    }
  }
  taper(a:T.Vector3,b:T.Vector3,r:number,s:number,tint:T.Color,n=7){
    const dir=b.clone().sub(a).normalize()
    const side=dir.clone().cross(Math.abs(dir.z)<.88?V(0,0,1):V(1)).normalize()
    const front=dir.clone().cross(side)
    const offset=(i:number)=>side.clone().multiplyScalar(cos(tau*i/n)).addScaledVector(front,sin(tau*i/n))
    let prev=offset(0)
    for(let k=1;k<=n;k++){
      const next=offset(k)
      const p=a.clone().addScaledVector(prev,r),q=a.clone().addScaledVector(next,r)
      const u=b.clone().addScaledVector(prev,s),v=b.clone().addScaledVector(next,s)
      const tone=tint.clone().multiplyScalar(1+.078*sin(13.71*k))
      this.tri(p,q,u,tone)
      if(s>0){this.tri(q,v,u,tone);this.tri(b,u,v,tint)}
      prev=next
    }
  }
  /** Folded leaf with a lighter top ridge. */
  leaf(base:T.Vector3,tip:T.Vector3,w:number,tint:T.Color){
    const axis=tip.clone().sub(base)
    const across=V(axis.z,0,-axis.x).normalize().multiplyScalar(w)
    const mid=base.clone().lerp(tip,.49)
    mid.y+=w*.78
    const l=mid.clone().sub(across),r=mid.clone().add(across)
    mid.y+=w*.42
    this.tri(base,l,mid,tint)
    this.tri(l,tip,mid,tint)
    const lit=tint.clone().multiplyScalar(1.22)
    this.tri(mid,r,base,lit)
    this.tri(mid,tip,r,lit)
  }
  mesh(group:T.Group,shadow:boolean,luminous=false){
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(this.xyz,3))
    geo.setAttribute('color',new T.Float32BufferAttribute(this.colors,3))
    geo.setAttribute('groveBase',new T.Float32BufferAttribute(this.bases,2))
    geo.computeVertexNormals()
    const mat=luminous?new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}):
      new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.94})
    mat.onBeforeCompile=shader=>{
      shader.vertexShader='attribute vec2 groveBase;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        // Keep the near side of the clearing open at wide/back camera heights.
        float radius=max(.01,length(cameraPosition.xz));
        vec2 viewDir=cameraPosition.xz/radius;
        float depth=dot(groveBase,viewDir);
        float lateral=abs(dot(groveBase,vec2(-viewDir.y,viewDir.x)));
        if(radius>8. && depth>6. && lateral<8.5 && depth<radius+3.6)
          gl_Position=vec4(2.,2.,2.,1.);
      `)
    }
    const mesh=new T.Mesh(geo,mat)
    mesh.castShadow=shadow
    mesh.receiveShadow=!luminous
    group.add(mesh)
    this.xyz=[];this.colors=[];this.bases=[]
  }
}

/** Woodland clearing, metres, +Y up. Rebuilding or seeking to a time is deterministic. */
export function grove(scene:T.Scene){
  const group=new T.Group()
  group.name='grove'
  scene.add(group)
  const fog=scene.fog,background=scene.background
  scene.fog=new T.Fog(0x85b5a9,12.6,36)
  scene.background=C(0xcee8c5)
  let seed=716941
  const rnd=()=>((seed=seed*48271%2147483647)/2147483647)
  const pick=(palette:number[])=>C(palette[Math.floor(rnd()*palette.length)])
  const trees=new GroveBatch(),floor=new GroveBatch(),lights=new GroveBatch()
  const fern=[0x498556,0x40734a,0x79a84d,0x8ab85a,0x5b9e64]
  const greens=[0x236450,0x2d7762,0x47854a,0x5d9950,0x34785c]
  const stone=[0x758880,0x536965,0x80908b,0x667570]
  const bark=[0x453738,0x61493d,0x4e4241,0x574134]
  // Level clay and moss. The inner eight metres stay flat, with only
  // fallen leaves and flush decorative inlays above the ground plane.
  const land=new T.PlaneGeometry(76,76,180,180).rotateX(-Math.PI/2)
  const vertices=land.getAttribute('position'),tints=new Float32Array(vertices.count*3)
  for(let i=0;i<vertices.count;i++){
    const x=vertices.getX(i),z=vertices.getZ(i),r=Math.hypot(x,z)
    const patch=sin(x*.93+sin(z*1.2))+cos(z*1.18-x*.43)+.33*sin(3*x+z*2)
    const moss=T.MathUtils.smoothstep(r+.59*patch,3.4,9.25)
    const edge=T.MathUtils.smoothstep(r,7.2,13)
    const col=C(0x928469).lerp(C(0x526e48),moss).lerp(C(0x2f5444),edge)
    const wear=sin(Math.atan2(z,x)*7+r*4.8)*.018
    col.multiplyScalar(.91+patch*.052+rnd()*.093+wear).toArray(tints,3*i)
    vertices.setY(i,r>8.65?(.22+.34*patch)*edge:0)
  }
  land.computeVertexNormals()
  land.setAttribute('color',new T.BufferAttribute(tints,3))
  // Mipmapped clay grain, fixed in world space. Separate seed keeps changes to
  // ground detail independent of all tree, flower and lantern placements.
  let grainSeed=11883
  const grain=()=>((grainSeed=grainSeed*48271%2147483647)/2147483647)
  const field=Float32Array.from({length:256*256},grain)
  function noise(x:number,z:number,n:number){
    const ix=Math.floor(x),iz=Math.floor(z)
    const at=(a:number,b:number)=>field[(a%n)+256*(b%n)]
    const u=T.MathUtils.smoothstep(x-ix,0,1),v=T.MathUtils.smoothstep(z-iz,0,1)
    return T.MathUtils.lerp(
      T.MathUtils.lerp(at(ix,iz),at(ix+1,iz),u),
      T.MathUtils.lerp(at(ix,iz+1),at(ix+1,iz+1),u),v)
  }
  const pixels=new Uint8ClampedArray(256*256*4)
  for(let i=0;i<256*256;i++){
    const x=(i%256)/256,z=Math.floor(i/256)/256
    const coarse=noise(x*9,z*9,9)
    const rough=noise(x*36,z*36,36)
    const edge=noise(x*94,z*94,94)
    const value=149+coarse*32+rough*26+edge*19+grain()*34
    pixels[4*i]=value+rough*6
    pixels[4*i+1]=value+6
    pixels[4*i+2]=value+5
    pixels[4*i+3]=255
  }
  const texture=new T.DataTexture(new Uint8Array(pixels.buffer),256,256)
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.repeat.set(9,9)
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.generateMipmaps=true
  texture.needsUpdate=true
  const ground=new T.Mesh(land,new T.MeshStandardMaterial({vertexColors:true,roughness:1,map:texture}))
  ground.receiveShadow=true
  group.add(ground)

  // Triangulated crowns and broken stone share a small local polyhedron.
  const poly=new T.IcosahedronGeometry(1,0)
  const corners=poly.getAttribute('position')
  function lump(batch:GroveBatch,p:T.Vector3,x:number,y:number,z:number,color:T.Color){
    const spin=tau*rnd(),c=cos(spin),s=sin(spin)
    const corner=(i:number)=>{
      const u=corners.getX(i),v=corners.getY(i),w=corners.getZ(i)
      const k=1+.092*sin(u*12+v*7+w*4+spin)
      return V(p.x+(x*u*c-z*w*s)*k,p.y+v*y*k,p.z+(x*u*s+z*w*c)*k)
    }
    for(let i=0;i<corners.count;i+=3){
      const tone=.92+.21*(corners.getY(i)+corners.getY(i+1)+corners.getY(i+2))/3
      batch.tri(corner(i),corner(i+1),corner(i+2),color.clone().multiplyScalar(tone))
    }
  }
  // Threshold stones, worn inlays and a scattering of fallen petals at the edge.
  for(let i=0;i<96;i++){
    const a=tau*i/96,p=radial(a,8.43+rnd()*.27)
    floor.center=p
    lump(floor,p,.32+rnd()*.26,.085+rnd()*.18,.26+rnd()*.19,pick(stone))
    if(i%12===0)floor.taper(radial(a,8.45),radial(a,8.45,.32),.28,.235,C(0xb69966),6)
  }
  floor.center=V()
  for(let i=0;i<72;i++){
    const a=i*tau/72,b=a+tau/72-.006
    const c=C(i%6===0?0xb6ab76:0x878665)
    const depth=i%6===0?.22:.049
    const r=7.25
    floor.tri(radial(a,r,.003),radial(a,r+depth,.003),radial(b,r,.003),c)
    floor.tri(radial(b,r,.003),radial(a,r+depth,.003),radial(b,r+depth,.003),c)
  }
  for(let i=0;i<460;i++){
    const a=rnd()*tau,p=radial(a,4.6+3.5*Math.sqrt(rnd()),.006)
    const axis=radial(rnd()*tau,.043+rnd()*.083)
    const side=V(-axis.z*.32,.001,axis.x*.32)
    const mid=p.clone().addScaledVector(axis,.55)
    const left=mid.clone().add(side),right=mid.clone().sub(side)
    const col=pick([0xa78e54,0x888250,0x9da256,0xb09769])
    floor.tri(p,left,right,col)
    floor.tri(right,left,p.clone().add(axis),col)
  }
  // Rings are staggered to leave long views between near trunks.
  for(const [n,d] of [[22,10.5],[35,15.4],[48,21.3],[58,28.5]]){
    for(let i=0;i<n;i++){
      const a=(i+rnd()*.68)*tau/n
      const start=radial(a,d+rnd()*2.35,-.45)
      if(d<14&&Math.abs(start.x)<3.8)continue
      trees.center=start
      const r=.215+rnd()*(d<14?.44:.32),h=5.5+rnd()*4.9
      const wood=pick(bark),bend=radial(a+1.3,rnd()*1.16)
      const lower=start.clone().add(V(0,1.38,0))
      const split=start.clone().add(V(0,h*.52,0)).addScaledVector(bend,.5)
      const top=start.clone().add(V(0,h,0)).add(bend)
      trees.taper(start,lower,r*1.7,r,wood)
      trees.taper(lower,split,r,r*.82,wood)
      trees.taper(split,top,r*.82,.12,wood)
      if(d<18)for(let j=0;j<5;j++){
        const root=start.clone().add(radial(a+tau*j/5,1.25+r*.62,.47))
        trees.taper(root,lower,.1,r*.65,wood)
      }
      const depth=d<18?3:2
      for(let j=0;j<depth;j++){
        const dir=a+j*tau/depth+2.7
        const fork=split.clone().lerp(top,j*.16)
        const branch=fork.clone().add(radial(dir,1.6+rnd()*1.72,.68+rnd()*.6))
        const crown=branch.clone().add(radial(dir,1.04,.7+rnd()))
        const reach=Math.hypot(crown.x,crown.z)
        if(reach<9.6){crown.x*=9.6/reach;crown.z*=9.6/reach}
        trees.taper(fork,branch,r*.6,r*.29,wood,6)
        trees.taper(branch,crown,r*.29,.07,wood,5)
        const tint=pick(greens)
        lump(trees,crown,2.32,1.45,2.36,tint)
        if(d<18)for(let k=0;k<5;k++){
          const pos=crown.clone().add(radial(k*tau/5,1.69,-.56+rnd()*.94))
          lump(trees,pos,1.18,.77,1.1,pick(greens))
          if(k%3===0){
            const end=pos.clone().add(V(.12,-.81-rnd()*1.3,.13))
            trees.taper(pos,end,.025,.012,C(0x355f45),4)
            for(let q=0;q<7;q++){
              const o=pos.clone().lerp(end,q/7)
              trees.leaf(o,o.clone().add(radial(q*2.93,.17,-.24)),.088,pick(fern))
            }
          }
        }
      }
      lump(trees,top,3.3,2.05,2.84,pick(greens))
    }
  }
  // Low branches frame the far edge at an actor's eye level. The near side is
  // always outside the camera corridor, and the leaves cast real sun shadows.
  for(const d of [1,-1])for(const sign of [1,-1]){
    const stump=V(sign*6.5,-.25,d*9.15)
    trees.center=stump
    const fork=V(sign*6.4,2.18,d*9.31)
    const tip=V(sign*2.51,3.22,d*9.88)
    const middle=V(sign*4.89,2.81,d*9.81)
    const wood=C(0x51423a)
    trees.taper(stump,fork,.54,.32,wood,9)
    trees.taper(fork,middle,.24,.13,wood,7)
    trees.taper(middle,tip,.13,.018,wood,6)
    trees.taper(fork,V(sign*6.55,6.13,d*9.32),.32,.15,wood)
    for(let i=0;i<22;i++){
      const p=middle.clone().lerp(tip,grain()*1.36-.19).add(V(0,.36+grain()*.76,grain()-.5))
      const tint=greens[Math.floor(grain()*greens.length)]
      lump(trees,p,.64+grain()*.65,.62+grain()*.29,.64+grain()*.36,C(tint))
      for(let j=0;j<6;j++){
        const origin=p.clone().add(radial(tau*grain(),.77,-.46))
        trees.leaf(origin,origin.clone().add(radial(tau*grain(),.48,-.16-grain()*.12)),.12,C(tint))
      }
      if(i%8===0){
        const hanging=p.clone().add(V(0,-1.02-grain()*1.25,-d*.45))
        trees.taper(p,hanging,.016,.01,C(0x57784a),4)
        for(let j=0;j<10;j++){
          const o=p.clone().lerp(hanging,.1*j)
          trees.leaf(o,o.clone().add(radial(j*3.28,.155,-.21)),.076,C(0x91aa54))
        }
      }
    }
  }

  // Understory. Individual leaves bend away from the stems, with small groups
  // of blossoms in the gaps between the stone lights.
  for(let i=0;i<210;i++){
    const a=rnd()*tau,r=9.44+Math.pow(rnd(),1.6)*5.54
    const p=radial(a,r)
    floor.center=p
    if(i%2===0){
      const k=.42+rnd()*.86
      lump(floor,p,k,k*.8,k*.91,pick(stone))
      lump(floor,p.clone().add(V(0,k*.51,0)),k*.86,.38*k,.83*k,pick(greens))
    }
    for(let j=0;j<3;j++){
      const tuft=p.clone().add(radial(a+j*2.1,.47,-.06))
      const height=.28+rnd()*.56
      for(let k=0;k<8;k++){
        const end=tuft.clone().add(radial(a+tau*k/8,height*(.18+.54*rnd()),height*(.45+.58*rnd())))
        floor.leaf(tuft,end,height*(.08+.105*rnd()),pick(fern))
      }
      if(i%4===0){
        const bud=tuft.clone().add(radial(j,.065,height*.94))
        floor.taper(tuft,bud,.011,.011,C(0x599253),4)
        const hue=pick([0xffcb61,0xf4d29b,0xd38aaa])
        for(let m=0;m<5;m++)floor.leaf(bud,bud.clone().add(radial(m*tau/5,.091,.032)),.039,hue)
      }
    }
  }
  for(const a of [.54,1.14,2.12,2.64,3.68,4.2,5.07,5.8]){
    const p=radial(a,9.28)
    trees.center=lights.center=p
    const at=(y:number)=>p.clone().setY(y)
    for(const [y0,y1,r0,r1,color] of [
      [0,.18,.49,.41,0x606e65],[.18,.31,.37,.25,0x899182],[.31,.91,.21,.15,0x59665f],
      [.91,1,.19,.35,0x899483],[1,1.08,.36,.32,0x59665f],[1.49,1.56,.46,.46,0x5f6d61],
      [1.56,1.81,.47,.12,0x497258],[1.81,1.93,.09,.026,0xcd9f56]
    ])trees.taper(at(y0),at(y1),r0,r1,C(color),6)
    for(let i=0;i<6;i++){
      const v=radial(i*tau/6,.232)
      trees.taper(at(1.08).add(v),at(1.5).add(v),.03,.03,C(0x653d26),4)
    }
    lights.taper(at(1.08),at(1.49),.21,.21,new T.Color(1.78,.91,.21),6)
  }
  poly.dispose()
  trees.mesh(group,true)
  floor.mesh(group,false)
  lights.mesh(group,false,true)

  const sky=new T.HemisphereLight(0xdaeeff,0x91a48a,1.68)
  const sun=new T.DirectionalLight(0xffe1a7,2.08)
  sun.position.set(-5.4,14.7,-5.65)
  sun.castShadow=true
  sun.shadow.mapSize.set(1536,1536)
  Object.assign(sun.shadow.camera,{near:.15,far:39,left:-11,right:11,top:11,bottom:-11})
  sun.shadow.normalBias=.019
  sun.shadow.bias=-.00024
  const fill=new T.DirectionalLight(0xbde2ff,1.12)
  fill.position.set(3,4,5)
  group.add(sky,sun,fill)

  const pollenGeo=new T.BufferGeometry().setFromPoints(Array.from({length:320},()=>{
    return radial(tau*rnd(),5.4+rnd()*10,.3+3.9*rnd())
  }))
  const pollenMat=new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{time:{value:0}},
    vertexShader:`
      uniform float time;
      varying float alpha;
      void main(){
        float phase=dot(position,vec3(5.79,12.7,3.18));
        vec3 p=position+vec3(.22*sin(.71*time+phase),.18*cos(.86*time+phase),.11*sin(time+phase));
        vec4 mv=modelViewMatrix*vec4(p,1.);
        alpha=(.38+.29*sin(time*1.6+phase))*smoothstep(3.,8.,-mv.z);
        gl_PointSize=clamp(72./max(-mv.z,1.),1.,8.);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      varying float alpha;
      void main(){
        float d=length(gl_PointCoord-.5)*2.;
        gl_FragColor=vec4(1.,.84,.37,alpha*(1.-smoothstep(.04,1.,d)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  group.add(new T.Points(pollenGeo,pollenMat))
  return {
    sample(t:number){pollenMat.uniforms.time.value=t},
    dispose(){
      scene.remove(group)
      scene.background=background
      scene.fog=fog
      texture.dispose()
      group.traverse(o=>{
        if(o instanceof T.Mesh||o instanceof T.Points){o.geometry.dispose();o.material.dispose()}
      })
      sun.dispose()
    }
  }
}
