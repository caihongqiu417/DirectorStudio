import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'

const tau=2*Math.PI
function surface(w,h){
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  return c.getContext('2d')
}

// A cylindrical matte at 36 m. The eye and the reflected ray sample the same
// buildings, even on a reverse angle or when the camera trucks along the quay.
function waterfront(random){
  const W=4096,H=640,horizon=528,ctx=surface(W,H)
  function rectangle(color,x,y,w,h){ctx.fillStyle=color;ctx.fillRect(x,y,w,h)}
  function pool(x,y,r,color){
    const g=ctx.createRadialGradient(x,y,0,x,y,r)
    g.addColorStop(0,color);g.addColorStop(1,'transparent')
    rectangle(g,x-r,y-r,2*r,2*r)
  }
  function shape(color,points){
    ctx.fillStyle=color;ctx.beginPath()
    for(const p of points)ctx.lineTo(...p)
    ctx.closePath();ctx.fill()
  }
  const grade=ctx.createLinearGradient(0,0,0,horizon)
  for(const [t,c] of [[0,'#071329'],[.48,'#12243b'],[.73,'#28465e'],[.9,'#577585'],[1,'#a5a6a0']])grade.addColorStop(t,c)
  rectangle(grade,0,0,W,H)
  const mx=W/2-21,my=horizon-89
  pool(mx,my,221,'#a6d6ef44')
  pool(mx,my,76,'#cbecff55')
  pool(mx,my,35,'#fff9d499')
  ctx.fillStyle='#fffae3';ctx.beginPath();ctx.arc(mx,my,14,0,tau);ctx.fill()
  for(let i=0;i<950;i++){
    const x=random()*W,y=random()*472,r=random()**4*1.6
    rectangle('#c8def95f',x,y,r,r)
  }
  // Broken, wind-stretched clouds and the two receding mountain ranges.
  ctx.save();ctx.scale(1,.14)
  for(let i=0;i<640;i++)pool(random()*W,(320+random()*192)/.14,random()*100+22,i%3?'#152f431b':'#b3cbe012')
  ctx.restore()
  for(let k=0;k<3;k++){
    let jitter=0
    const pts=[[0,H]]
    for(let i=0;i<=W;i++){
      const a=i*tau/W
      jitter=.93*jitter+3*(random()-.5)
      const r=Math.sin(a*12+k)*14+Math.cos(a*24-k)*8+Math.sin(a*7+k*5)*14+Math.sin(a*62)*4
      const h=62-18*k+r*(.74-.12*k)+jitter
      pts.push([i,horizon-h])
    }
    pts.push([W,H])
    shape(['#435d71','#334f63','#263f54'][k],pts)
    const mist=ctx.createLinearGradient(0,horizon-80,0,horizon)
    mist.addColorStop(0,'transparent');mist.addColorStop(1,'#94acb966')
    rectangle(mist,0,horizon-80,W,80)
  }
  function storey(x,y,w,h,back){
    const roof=back?'#253b4e':'#102739',wall=back?'#334858':'#243648'
    rectangle(wall,x-w/2,y-h,w,h)
    const pw=w/6
    for(let j=-2.5;j<3;j++){
      const px=x+j*pw
      if(random()<(back?.26:.45)){
        const amber=random()<.66?'#d3985f':'#f4c581'
        rectangle(amber,px-.35*pw,y-.8*h,pw*.7,h*.54)
        rectangle(wall,px-.42,y-.8*h,.84,h*.54)
        rectangle(wall,px-.35*pw,y-.56*h,pw*.7,.72)
        pool(px,y-h*.56,pw*1.8,'#ea8b342d')
      }
      rectangle(roof,px+pw*.5-1,y-h,1.2,h)
    }
    rectangle(roof,x-w/2-2,y-2,w+4,2)
    const b=y-h,peak=b-w*.22
    shape(roof,[[x-w*.68,b-5],[x-w*.46,b-4],[x-w*.31,b-6],[x-w*.16,peak],[x+w*.16,peak],
      [x+w*.31,b-6],[x+w*.46,b-4],[x+w*.68,b-5],[x+w*.51,b],[x,b+2],[x-w*.51,b]])
    rectangle(back?'#43586a':'#405467',x-w*.19,peak-1,w*.38,1.6)
    for(const side of [-1,1]){
      shape(roof,[[x+side*w*.68,b-4],[x+side*w*.71,b-8],[x+side*w*.56,b-4]])
      if(!back&&random()<.29){
        const lx=x+side*w*.54
        pool(lx,b+4,13,'#ff7d295c')
        rectangle('#ffb964',lx-1.3,b+2,2.6,3.7)
      }
    }
  }
  function tower(x,y,n){
    for(let i=0;i<n;i++){
      const w=39-i*3
      storey(x,y,w,11,false);y-=15
    }
    shape('#142b3c',[[x-4,y],[x,y-20],[x+4,y]])
    rectangle('#e6b575',x-.8,y-14,1.6,1.8)
  }
  for(let x=-20;x<W+36;){
    const w=35+random()*49,y=horizon-random()*18
    storey(x,y,w,16,true)
    if(random()>.4)storey(x,y-22,w*.8,14,true)
    x+=w*.83
  }
  for(const [x,n] of [[354,6],[792,4],[1344,5],[1810,7],[2370,5],[2798,6],[3494,5],[3902,4]])tower(x,horizon-14,n)
  for(let x=-34;x<W+55;){
    const w=38+random()*38
    if(random()>.18){
      const y=horizon-1-random()*5
      storey(x,y,w,16,false)
      if(random()>.66)storey(x,y-21,w*.88,14,false)
    }
    x+=w*(.78+random()*.63)
  }
  rectangle('#122533',0,horizon-2,W,H-horizon+2)
  for(let x=0;x<W;x+=7+random()*20){
    rectangle('#0e1e29',x,horizon-9,1.3,10)
    if(random()<.39){
      pool(x,horizon-6,13,'#f0823b83')
      rectangle('#ffd58c',x-1,horizon-8,2,2.6)
    }
  }
  const tex=new T.CanvasTexture(ctx.canvas)
  tex.colorSpace=T.SRGBColorSpace;tex.wrapS=T.RepeatWrapping
  return tex
}

function horizon(scene,rnd){
  const shader=new T.ShaderMaterial({
    depthWrite:false,side:T.BackSide,uniforms:{port:{value:waterfront(rnd)},clock:{value:0}},
    vertexShader:`varying vec3 ray;
      void main(){
        ray=position-cameraPosition;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`uniform sampler2D port;
      uniform float clock;
      varying vec3 ray;
      float hash(vec2 p){
        vec3 a=fract(vec3(p.xyx)*.1031);
        a+=dot(a,a.yzx+33.33);
        return fract((a.x+a.y)*a.z);
      }
      float chop(vec2 p){
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main(){
        vec3 d=normalize(ray);
        float q=dot(cameraPosition.xz,d.xz);
        float r=max(.00001,dot(d.xz,d.xz));
        float range=(-q+sqrt(q*q+r*(1296.-dot(cameraPosition.xz,cameraPosition.xz))))/r;
        vec3 p=cameraPosition+d*range;
        vec2 uv=vec2(.5+atan(p.x,-p.z)/6.2831853,.175+(p.y+.9)*.028294);
        vec3 color;
        if(uv.y<.175){
          vec3 hit=cameraPosition+d*(-.9-cameraPosition.y)/d.y;
          vec2 st=hit.xz;
          float a=chop(st*vec2(1.9,6.)+vec2(clock*.5,clock*.78))-.5;
          float b=chop(st*vec2(4.,12.)-vec2(.25,clock*.91))-.5;
          float c=chop(st*vec2(.65,3.)+vec2(.2,-clock*.33))-.5;
          vec2 ripple=vec2(a*.002+b*.002+c*.004,(a+b*.42+c)*.09);
          vec2 mirror=vec2(uv.x,.175+(.175-uv.y)*.14);
          vec3 reflection=textureLod(port,mirror+ripple,2.18).rgb;
          color=vec3(.003,.009,.014)+reflection*vec3(.31,.31,.32);
          color+=vec3(.016,.039,.054)*smoothstep(.21,.7,a+b);
        }else{
          color=textureLod(port,uv,.55).rgb;
        }
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  const sky=new T.Mesh(new T.SphereGeometry(72,32,16),shader)
  sky.renderOrder=5
  scene.add(sky)
  return shader.uniforms.clock
}

// Seamless fractal height/albedo fields. Reuse the same texture for grain,
// microrelief and the varying sheen of damp wood and worn paving.
function patina(rnd,wood){
  const n=256,ctx=surface(n,n),img=ctx.createImageData(n,n)
  const table=Float32Array.from({length:n*n},()=>rnd()-.5)
  function noise(x,y,w,h){
    x*=w;y*=h
    const i=x|0,j=y|0,u=x-i,v=y-j
    const a=(j%h)*n,b=((j+1)%h)*n,p=i%w,q=(i+1)%w
    return (table[a+p]*(1-u)+table[a+q]*u)*(1-v)+(table[b+p]*(1-u)+table[b+q]*u)*v
  }
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const x=i/n,y=j/n,a=noise(x,y,4,5),b=noise(x,y,17,14),c=noise(x,y,61,76)
    const v=wood?166+43*a+55*noise(x,(y+1+a*.032+b*.006)%1,5,133)+29*table[j*n+i]:
      181+46*a+43*b+38*c+45*table[j*n+i]-55*Math.max(0,Math.abs(c)*2-.55)
    const k=(j*n+i)*4
    img.data[k]=img.data[k+1]=img.data[k+2]=v;img.data[k+3]=255
  }
  ctx.putImageData(img,0,0)
  const tex=new T.CanvasTexture(ctx.canvas)
  tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=4
  return tex
}

// One draw per family. All meshes use world metres, Y up.
function batch(scene,shape,material,receiveShadow=false){
  const props=[]
  const add=(x,y,z,w,h,d,color,rz=0,ry=0,rx=0)=>{
    const transform=new T.Matrix4().makeRotationFromEuler(new T.Euler(rx,ry,rz,'YXZ'))
    transform.scale(new T.Vector3(w,h,d)).setPosition(x,y,z)
    props.push([transform,new T.Color(color)])
  }
  add.flush=()=>{
    if(!props.length)return
    const mesh=new T.InstancedMesh(shape,material,props.length)
    props.forEach(([m,c],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,c)})
    mesh.receiveShadow=receiveShadow
    scene.add(mesh)
  }
  return add
}

function sailboats(scene,rnd,beam,lantern,glimmers){
  const cloth=[],shades=[]
  function triangle(a,b,c,tint){
    cloth.push(...a,...b,...c)
    for(const v of [a,b,c])shades.push(tint.r,tint.g,tint.b)
  }
  function ship(x,z,scale,yaw,hue){
    const sin=Math.sin(yaw),cos=Math.cos(yaw)
    const world=(u,v,w)=>[x+(u*cos+w*sin)*scale,-.88+v*scale,z+(-u*sin+w*cos)*scale]
    function timber(u,v,w,l,h,b,color,angle=0){
      beam(...world(u,v,w),l*scale,h*scale,b*scale,color,angle,yaw)
    }
    // Rope and batten are kept in a single batch with the timber hull.
    function line(a,b,c,d,width,color){
      timber((a+c)/2,(b+d)/2,0,Math.hypot(c-a,d-b),width,width,color,Math.atan2(d-b,c-a))
    }
    function sail(u,top,w,h,reflect){
      const mast=0x1d2229
      timber(u,top*.53,0,.092,top*1.06,.092,mast)
      line(u,top+.1,-2.9,.9,.021,mast)
      line(u,top-.18,3.08,.78,.018,mast)
      let prevLeft,prevRight,prevMid
      for(let i=0;i<=7;i++){
        const t=i/7,y=top-h*t,slant=.2+.58*Math.sin(t*2.9)
        const left=u-reflect*w*.19,right=u+reflect*w*(.32+.5*Math.sin(t*2.2))
        const a=world(left,y,0),b=world(right,y-slant,0)
        const m=world((left+right)/2,y-.5*slant,.13*Math.sin(t*2.6+.42))
        if(i){
          const tint=new T.Color(hue).multiplyScalar(.39+.18*rnd())
          triangle(prevLeft,a,m,tint);triangle(prevLeft,m,prevMid,tint)
          tint.multiplyScalar(.68)
          triangle(prevMid,m,b,tint);triangle(prevMid,b,prevRight,tint)
        }
        prevLeft=a;prevRight=b;prevMid=m
        for(const [p,q] of [[a,m],[m,b]]){
          const under=p=>[p[0],p[1]-.032*scale,p[2]+.014]
          const low=new T.Color(0x191b20)
          const high=p=>[p[0],p[1],p[2]+.014]
          triangle(high(p),under(p),under(q),low)
          triangle(high(p),under(q),high(q),low)
        }
      }
      triangle(world(u,top+.25,0),world(u,top+.55,0),world(u-reflect*.93,top+.12,0),new T.Color(0x5b3431))
    }
    timber(0,.19,0,5.4,.63,1.48,0x151a20)
    timber(0,.52,0,6.26,.21,1.64,0x383032)
    for(const s of [-1,1]){
      timber(s*2.93,.51,0,1.35,.43,1.61,0x1f1e26,s*.37)
      timber(0,.58,s*.83,5.73,.041,.07,0x805536)
      for(let j=0;j<4;j++)timber(0,.093*j+.05,s*.747,5.4,.022,.046,0x10161d)
      for(let j=0;j<16;j++)timber(-2.65+j*.34,.755,s*.752,.035,.27,.035,0x301e1b)
      timber(0,.86,s*.752,5.65,.042,.039,0x372524)
      timber(s*3.1,.86,0,1.01,.039,1.44,0x492e25,s*.37)
    }
    sail(.18,5.38,2.46,3.23,1)
    sail(-.97,4.12,1.94,2.25,-1)
    timber(-1.14,.97,0,2,.68,1.36,0x241e1c)
    timber(-1.14,1.36,0,2.29,.11,1.69,0x171c20)
    for(let j=0;j<5;j++)for(const s of [-1,1]){
      const u=-1.88+j*.36
      lantern(...world(u,1.09,s*.694),.256*scale,.325*scale,.035*scale,0xd28a4e,0,yaw)
      timber(u,1.09,s*.72,.026,.34,.024,0x2f1f1b)
      timber(u,1.11,s*.72,.262,.022,.023,0x2f1f1b)
    }
    for(const u of [-2.43,2.48]){
      const p=world(u,1.09,0)
      lantern(...p,.167*scale,.245*scale,.17*scale,0xffbf64)
      glimmers.push(...p)
      timber(u,.9,0,.05,.6,.05,0x20232a)
    }
  }
  ship(7.7,-16.5,.62,-.4,0x846354)
  ship(-9.9,-19,.68,.6,0x75514b)
  ship(-3.7,-25.8,.5,-.08,0x444754)
  ship(-6.7,16,.73,-.52,0x855945)
  ship(9,20,.68,.38,0x645352)
  ship(21,-9.4,.64,.42,0x784b3f)
  ship(-22,-9.6,.69,-.34,0x745750)
  const mesh=new T.BufferGeometry()
  mesh.setAttribute('position',new T.Float32BufferAttribute(cloth,3))
  mesh.setAttribute('color',new T.Float32BufferAttribute(shades,3))
  scene.add(new T.Mesh(mesh,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})))
}

function bridge(scene,rnd,halo,glow){
  const stone=patina(rnd,false),wood=patina(rnd,true)
  const material=(map,bumpScale,roughness)=>new T.MeshStandardMaterial({map,bumpMap:map,bumpScale,roughnessMap:map,roughness})
  const slab=batch(scene,new RoundedBoxGeometry(1,1,1,1,.018),material(stone,.041,.92),true)
  const timber=batch(scene,new T.BoxGeometry(),material(wood,.008,.81))
  const brass=batch(scene,new T.BoxGeometry(),new T.MeshStandardMaterial({metalness:.28,roughness:.42}))
  const paper=new T.SphereGeometry(.5,20,14)
  const dye=[]
  for(let i=0;i<paper.attributes.position.count;i++){
    const t=Math.abs(paper.attributes.position.getY(i))*2
    dye.push(1-.46*t*t,1-.8*t,1-.93*t)
  }
  paper.setAttribute('color',new T.Float32BufferAttribute(dye,3))
  const silk=batch(scene,paper,new T.MeshBasicMaterial({vertexColors:true,toneMapped:false}))
  const hull=batch(scene,new T.BoxGeometry(),new T.MeshBasicMaterial())
  const lamp=batch(scene,new T.BoxGeometry(),new T.MeshBasicMaterial())
  const rib=batch(scene,new T.CylinderGeometry(.5,.5,1,20),new T.MeshStandardMaterial({roughness:.62}))
  const windows=[]
  const basalt=[0x455461,0x49545b,0x535d64,0x485056,0x37434d,0x455059]
  for(let k=-4;k<=4;k++){
    const width=.98+rnd()*.48,offset=rnd()*.9
    for(let i=-10;i<=10;i++){
      slab(i*width+offset,-.153,k*.52,width-.007,.306,.513,basalt[Math.floor(rnd()*basalt.length)])
    }
  }
  // A continuous dark subfloor keeps glints of water out of the grout lines.
  timber(0,-.21,0,19,.35,4.7,0x141b20)
  const redwood=0x452a20,bronze=0x946438,ebony=0x282322
  for(const side of [-1,1]){
    const z=side*2.29
    for(let i=-5;i<=5;i++)slab(i*1.85,.038,z,1.836,.087,.262,0x3c4549)
    for(const s of [-1,1]){
      for(let k=0;k<4;k++){
        const x=s*(2.98+k*1.87)
        slab(x,.167,z,.356,.18,.356,0x454846)
        slab(x,.25,z,.29,.07,.29,0x515454)
        timber(x,.494,z,.214,.497,.214,redwood)
        brass(x,.313,z,.235,.059,.235,bronze)
        brass(x,.68,z,.239,.048,.239,bronze)
        timber(x,.742,z,.306,.062,.306,ebony)
        if(k!==3){
          const cx=x+.94*s
          timber(cx,.654,z,1.843,.09,.145,redwood)
          timber(cx,.286,z,1.843,.052,.112,redwood)
          for(let j=0;j<7;j++)timber(cx+(j-3)*.233,.46,z,.042,.31,.048,redwood)
        }
        // The first pair of posts is deliberately unlit. Both eyelines must
        // stay free of hot spots in an over-the-shoulder dialogue shot.
        if(k!==2)continue
        const y=1.114
        // Slender wood cage, metal trim and warm paper shade.
        silk(x,y,z,.362,.532,.362,0xffc379)
        rib(x,y-.26,z,.267,.076,.267,ebony)
        rib(x,y+.26,z,.259,.07,.259,ebony)
        rib(x,y-.221,z,.234,.014,.234,bronze)
        rib(x,y+.22,z,.229,.014,.229,bronze)
        for(let i=-4;i<=4;i++){
          const d=.367*Math.sqrt(1-(i*.049/.266)**2)
          rib(x,y+i*.049,z,d,.005,d,0xa75124)
        }
        for(const dx of [-1,1])for(const dz of [-1,1])timber(x+dx*.162,y,z+dz*.162,.02,.665,.02,ebony)
        for(const f of [-1,1]){
          timber(x,y+f*.335,z,.409,.043,.409,ebony)
          brass(x,y+f*.314,z,.367,.01,.368,bronze)
        }
        rib(x,y+.394,z,.29,.09,.29,ebony)
        rib(x,y+.459,z,.093,.076,.093,bronze)
        {
          const light=halo(x,y,z,1.89,0xff882e,.31)
          // Move the billboard in view space so its central flare clears the
          // curved shade from either angle. Actors still occlude the light.
          light.material.onBeforeCompile=shader=>{
            shader.vertexShader=shader.vertexShader.replace('mvPosition.xy += rotatedPosition;',
              'mvPosition.xy *= 1.0 + 0.24 / mvPosition.z; mvPosition.xy += rotatedPosition; mvPosition.z += 0.24;')
          }
        }
      }
    }
  }
  sailboats(scene,rnd,hull,lamp,windows)
  for(const add of [slab,timber,brass,silk,rib,hull,lamp])add.flush()
  scene.add(new T.Points(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(windows,3)),
    new T.PointsMaterial({size:1.53,map:glow,color:0xffa454,opacity:.86,blending:T.AdditiveBlending,transparent:true,depthWrite:false,fog:false})))
}

export function atmosphere(scene){
  let seed=54321
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const ctx=surface(128,128),gradient=ctx.createRadialGradient(64,64,0,64,64,64)
  for(const [r,v] of [[0,1],[.12,.67],[.34,.23],[.65,.055],[1,0]])gradient.addColorStop(r,'rgba(255,255,255,'+v+')')
  ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128)
  const glow=new T.CanvasTexture(ctx.canvas)
  function halo(x,y,z,s,color,opacity=1){
    const sprite=new T.Sprite(new T.SpriteMaterial({map:glow,color,transparent:true,opacity,blending:T.AdditiveBlending,depthWrite:false,fog:false}))
    sprite.position.set(x,y,z);sprite.scale.setScalar(s);scene.add(sprite);return sprite
  }
  scene.background=new T.Color(0x172b3a)
  scene.fog=new T.FogExp2(0x365369,.035)
  const time=horizon(scene,rnd)
  bridge(scene,rnd,halo,glow)
  scene.add(new T.HemisphereLight(0xccdefe,0x99725b,1.03))
  const lanternBounce=new T.PointLight(0xffd1a2,1.91,4.8)
  lanternBounce.position.set(0,1.85,1.85)
  scene.add(lanternBounce)
  const key=new T.DirectionalLight(0xffddb2,1.95)
  key.position.set(-2.1,3.9,4.2)
  key.castShadow=true
  key.shadow.mapSize.set(1024,1024)
  Object.assign(key.shadow.camera,{left:-4,right:4,top:3,bottom:-3,near:.25,far:17})
  key.shadow.normalBias=.007;key.shadow.bias=-.00017
  scene.add(key)
  const rim=new T.DirectionalLight(0x99d5ff,3.25)
  rim.position.set(1.31,2.42,-4.9)
  scene.add(rim)
  const lanterns=[-1,1].map(s=>{
    const light=new T.PointLight(0xff9b4f,6,4.6)
    light.position.set(s*6.72,1.114,-2.05)
    scene.add(light)
    return light
  })
  return {glow,halo,update(t){
    time.value=t
    for(let i=0;i<2;i++)lanterns[i].intensity=6+.18*Math.sin(t*4+i*2.4)+.083*Math.sin(t*7.6+i*.8)
  }}
}
