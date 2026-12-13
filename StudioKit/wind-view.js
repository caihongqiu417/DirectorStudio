// A view owns only its Three.js meshes. The fixed-step host advances options.wind.
const limit=(v,a=0,b=1)=>Math.max(a,Math.min(b,v))
function weatherMix(weather={}){
  const kind=typeof weather==='string'?weather:weather?.kind??weather?.type??weather?.mode
  const intensity=limit(weather?.intensity??1)
  const rain=limit(weather?.rain??(['rain','storm','雨','雨天'].includes(kind)?intensity:0))
  const snow=limit(weather?.snow??(['snow','雪','雪天'].includes(kind)?intensity:0))
  const dry=(1-rain)*(1-snow)
  return {rain,snow,leaves:limit(weather?.leaves??(kind==='wind'?1:.53)*(.23+.77*dry)),
    dust:limit(weather?.dust??(kind==='wind'?.63:.23)*dry)}
}
function leaf(T){
  // Bent blade, lifted tips and a raised central fold. No camera-facing quad.
  const positions=[],indices=[],colors=[]
  for(let i=0;i<=5;i++){
    const u=i/5,span=.245*Math.sin(Math.PI*u)**.74
    for(const sign of [-1,0,1]){
      positions.push(sign*span+.052*Math.sin(u*3.9),.12*u*u+span*(sign===0?.32:sign*.09),u-.5)
      const tint=sign===0?1:sign===1?.87:.68
      colors.push(tint,tint,.94*tint)
    }
    if(i===0)continue
    const k=i*3
    for(let n=0;n<2;n++)indices.push(k+n-3,k+n,k+n+1,k+n+1,k+n-2,k+n-3)
  }
  const g=new T.BufferGeometry()
  g.setIndex(indices)
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.computeVertexNormals()
  return g
}
function radial(T){
  const n=32,data=new Uint8Array(n*n*4)
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const d=Math.hypot((i+.5)/n*2-1,(j+.5)/n*2-1)
    const k=(n*j+i)*4
    data[k]=data[k+1]=data[k+2]=255
    data[k+3]=Math.round(255*limit(1-d*d)**2.4)
  }
  const tex=new T.DataTexture(data,n,n)
  tex.magFilter=T.LinearFilter
  tex.needsUpdate=true
  return tex
}

// Short, double-sided silk stream with a fixed root and constrained segment lengths.
function streamer(T,group,wind){
  const count=11,step=.062,points=[],previous=[]
  let previousDt=0
  const geometry=new T.BufferGeometry(),positions=new T.BufferAttribute(new Float32Array(count*6),3)
  positions.setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position',positions)
  const colors=[],indices=[]
  for(let i=0;i<count;i++){
    const t=i/(count-1)
    colors.push(.89-.58*t,.64+.09*t,.22+.62*t,.95-.53*t,.82-.14*t,.45+.35*t)
    if(i>0){const n=i*2;indices.push(n-2,n-1,n,n,n-1,n+1)}
    points.push(new T.Vector3())
    previous.push(new T.Vector3())
  }
  geometry.setIndex(indices)
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const mat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,opacity:.84,depthWrite:false})
  const mesh=new T.Mesh(geometry,mat)
  mesh.frustumCulled=false
  mesh.visible=false
  group.add(mesh)
  const velocity=new T.Vector3(),side=new T.Vector3(),up=new T.Vector3(0,1,0),tangent=new T.Vector3()
  function draw(dt,anchor){
    if(!anchor){mesh.visible=false;return}
    if(!mesh.visible||points[0].distanceToSquared(anchor)>1){
      previousDt=0
      for(let i=0;i<count;i++)previous[i].copy(points[i].set(anchor.x,anchor.y-i*step,anchor.z))
    }
    mesh.visible=true
    const times=Math.max(1,Math.ceil(dt*90)),h=dt/times
    points[0].copy(anchor)
    for(let sub=0;sub<times&&h>0;sub++){
      const damping=Math.exp(-6*h)*(previousDt?h/previousDt:1)
      previousDt=h
      for(let i=1;i<count;i++){
        const p=points[i],a=wind.sample(p.x,p.y,p.z)
        velocity.subVectors(p,previous[i]).multiplyScalar(damping)
        previous[i].copy(p)
        p.add(velocity)
        p.x+=a.x*7*h*h;p.z+=a.z*7*h*h;p.y+=(a.y*7-5.6)*h*h
      }
      for(let k=0;k<4;k++)for(let i=1;i<count;i++){
        const p=points[i],a=points[i-1]
        velocity.subVectors(p,a)
        const ratio=1-step/(velocity.length()||step)
        if(i>1)a.addScaledVector(velocity,ratio*.5)
        p.addScaledVector(velocity,-ratio*(i>1?.5:1))
      }
    }
    side.set(1,0,0)
    for(let i=0;i<count;i++){
      const p=points[i]
      tangent.subVectors(points[Math.min(count-1,i+1)],points[Math.max(0,i-1)]).normalize()
      velocity.crossVectors(tangent,up)
      if(velocity.lengthSq()>.01)side.copy(velocity).normalize()
      side.applyAxisAngle(tangent,.68+.42*Math.sin(i*.6+(wind.time??0)*3))
      const width=.044*(1-.57*i/(count-1))
      for(const edge of [-1,1])positions.setXYZ(2*i+(edge===1?1:0),p.x+edge*width*side.x,p.y+edge*width*side.y,p.z+edge*width*side.z)
    }
    positions.needsUpdate=true
  }
  return {draw,reset(){mesh.visible=false}}
}

export function createWindView(stage,options={}){
  const {THREE:T,scene,camera}=stage,wind=options.wind
  if(!wind?.sample||!scene||!T)throw TypeError('Wind view needs a wind field and Three.js scene')
  const group=new T.Group()
  group.name='airborne'
  scene.add(group)
  const start=(options.seed??347)>>>0
  let randomState=start,elapsed=0,disposed=false
  const random=()=>{randomState=(Math.imul(randomState,1664525)+1013904223)>>>0;return randomState/4294967296}
  const object=new T.Object3D(),up=new T.Vector3(0,1,0),velocity=new T.Vector3(),texture=radial(T)
  const scale=limit(options.density??1,0,3)
  const sets=[]
  function layer(kind,count,geometry,material,range,palette){
    const capacity=Math.ceil(count*scale)
    const mesh=new T.InstancedMesh(geometry,material,capacity)
    mesh.name='wind.'+kind
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.frustumCulled=false
    mesh.count=0
    group.add(mesh)
    sets.push({kind,mesh,range,particles:Array.from({length:capacity},()=>({life:-1})),palette:palette?.map(c=>new T.Color(c))})
  }
  layer('leaves',90,leaf(T),new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true}),8,
    [0xdca15a,0xb05a2b,0xe6b958,0x889541,0xc7a242])
  layer('dust',84,new T.PlaneGeometry(1,1),
    new T.MeshBasicMaterial({map:texture,color:0xf1d2a0,transparent:true,opacity:.14,depthWrite:false}),5)
  layer('snow',280,new T.PlaneGeometry(1,1),
    new T.MeshBasicMaterial({map:texture,color:0xf3fbff,transparent:true,opacity:.87,depthWrite:false}),8)
  layer('rain',420,new T.CylinderGeometry(.25,.6,1,3,1,true),
    new T.MeshBasicMaterial({color:0xc1e1f7,transparent:true,opacity:.55,depthWrite:false}),8)
  const silk=streamer(T,group,wind)
  const floor=(x,z,cover=false)=>wind.floor?.(x,z,cover)??stage.ground?.(x,z)??0
  function spawn(p,set,focus,first,actors){
    const {kind,range}=set,angle=random()*Math.PI*2
    const foot=kind==='dust'&&actors.length&&random()<.7?actors[Math.floor(random()*actors.length)]:null
    const r=foot ? .16+random()*.52 : Math.sqrt(random())*range
    p.x=(foot??focus).x+Math.cos(angle)*r
    p.z=(foot??focus).z+Math.sin(angle)*r
    const air=kind==='snow'||kind==='rain'
    const ground=floor(p.x,p.z,air)
    p.y=ground+(kind==='dust'?.025+random()*.16:air?6.4*(first?random():.9+random()*.1):
      first?.08+random()*3.5:.32+random()*4)
    p.phase=random()*Math.PI*2
    p.size=kind==='snow'?.032+random()*.052:kind==='rain'?.005+random()*.003:
      kind==='dust'?.19+random()*.33:.055+random()*.076
    p.life=kind==='dust'?.8+random()*1.15:kind==='rain'?1:kind==='leaves'?5+random()*4:14
    p.maxLife=p.life
    p.target=kind==='rain'?-9-random()*3:kind==='snow'?-.6-random()*.43:kind==='dust'?.085:-.48-random()*.24
    const windAt=wind.sample(p.x,p.y,p.z)
    p.vx=windAt.x*.72;p.vy=p.target;p.vz=windAt.z*.72
    p.ground=ground;p.testIn=random()*.12
    // Dust should not rise from the surface of a pond.
    if(kind==='dust')p.dry=1-(wind.waterCover?.(p.x,p.z)??0)
    p.tint=set.palette&&set.palette[Math.floor(random()*set.palette.length)]
    p.settled=false
  }
  function draw(dt,input={}){
    if(disposed)return
    dt=limit(Number.isFinite(dt)?dt:0,0,.1)
    const focus=input.player??camera?.position??{x:0,y:0,z:0}
    const actors=[focus,...(input.actors??[])].filter(p=>Number.isFinite(p?.x)&&Number.isFinite(p?.z))
    elapsed+=dt
    const counts={},mix=weatherMix(input.weather),moving=[]
    // Nearby walking stirs loose dust even in still air. Rain suppresses the dry effect.
    if(mix.dust>0){
      let peak=0
      for(const actor of actors){
        const p=wind.sample(actor.x,(actor.y??0)+.25,actor.z)
        peak=Math.max(peak,p.stir??0)
        if(p.stir>.12)moving.push(actor)
      }
      mix.dust=limit(mix.dust*(1+1.8*limit(peak)))
    }
    for(const set of sets){
      const {kind,mesh,range,particles}=set
      const n=Math.round(mix[kind]*particles.length),rain=kind==='rain',leaflet=kind==='leaves'
      const dust=kind==='dust'
      const blend=1-Math.exp(-dt*(rain?3.4:dust?8:leaflet?3.1:4.7))
      for(let i=0;i<n;i++){
        const p=particles[i],first=p.life<0||i>=mesh.count
        if(first||p.life<=0||Math.abs(p.x-focus.x)>range||Math.abs(p.z-focus.z)>range)spawn(p,set,focus,first,moving)
        p.life=Math.max(0,p.life-dt)
        const air=wind.sample(p.x,p.y,p.z)
        const flutter=Math.sin(p.phase+elapsed*2.45+p.z*.6)
        if(!p.settled){
          const gain=rain?.42:dust?.78:1
          p.vx+=(air.x*gain+(rain?0:.28*flutter)-p.vx)*blend
          p.vz+=(air.z*gain+(rain?0:.18*Math.cos(p.phase+elapsed*3))-p.vz)*blend
          p.vy+=(p.target+air.y*(rain?.16:1)+(leaflet?.26*flutter:0)-p.vy)*blend
          p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt
          p.testIn-=dt
          if(p.testIn<=0){
            p.ground=floor(p.x,p.z,rain||kind==='snow')
            p.testIn=.09
          }
          if(p.y<=p.ground+.018){
            p.y=p.ground+.018
            if(leaflet){p.settled=true;p.life=Math.min(p.life,.8)}
            else p.life=0
          }
        }else if((air.stir??0)>.35){
          p.settled=false;p.vy=.58
        }
        object.position.set(p.x,p.y,p.z)
        if(leaflet){
          object.rotation.set(p.settled?0:.45*flutter,elapsed*1.06+p.phase,
            p.settled?0:Math.sin(p.phase+elapsed*3.6)*1.08)
          object.scale.setScalar(p.size*limit(p.life*3))
          mesh.setColorAt(i,p.tint)
        }else if(rain){
          velocity.set(p.vx,p.vy,p.vz)
          const length=Math.min(.22,velocity.length()*.014)
          object.quaternion.setFromUnitVectors(up,velocity.normalize())
          object.scale.set(p.size,p.life>0?length:0,p.size)
        }else{
          if(camera)object.quaternion.copy(camera.quaternion)
          const alpha=dust?p.dry*Math.sin(Math.PI*p.life/p.maxLife):limit(p.life*5)
          object.scale.setScalar(p.size*alpha*(dust?1+Math.min(air.stir??0,1):1))
        }
        if(camera){
          const d=object.position.distanceToSquared(camera.position)
          if(d<1.44)object.scale.multiplyScalar(limit((d-.12)/1.32))
        }
        object.updateMatrix()
        mesh.setMatrixAt(i,object.matrix)
      }
      mesh.count=n
      mesh.visible=n>0
      mesh.instanceMatrix.needsUpdate=true
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
      counts[kind]=n
    }
    silk.draw(dt,input.ribbonAnchor??options.ribbonAnchor)
    return counts
  }
  function reset(){
    elapsed=0;randomState=start
    for(const {mesh,particles} of sets){
      mesh.count=0
      for(const p of particles)p.life=-1
    }
    silk.reset()
  }
  function dispose(){
    if(disposed)return
    disposed=true
    scene.remove(group)
    for(const mesh of group.children){
      mesh.geometry.dispose()
      mesh.material.dispose()
      if(mesh.isInstancedMesh)mesh.dispose()
    }
    texture.dispose()
  }
  return {draw,reset,dispose}
}
