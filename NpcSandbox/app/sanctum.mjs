import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {drizzle,river,wetStone} from './rain.mjs'

const {PI,sin,cos,pow}=Math,tau=PI*2
const V=(...v)=>new T.Vector3(...v)
const finish=`
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
`
function canvas(n){
  const c=document.createElement('canvas')
  c.width=c.height=n
  return c.getContext('2d')
}

// Periodic multiscale relief. The same field drives the weather, stone pores
// and moving whitewater. No network, simulation cache or wall clock.
function relief(random){
  const n=512,ctx=canvas(n),data=ctx.createImageData(n,n)
  const table=Float32Array.from({length:n*n},()=>random()-.5)
  function octave(x,y,f){
    const i=x*f|0,j=y*f|0
    let u=x*f-i,v=y*f-j
    u*=u*(3-2*u);v*=v*(3-2*v)
    const r=j*n,b=(j+1)%f*n,k=(i+1)%f
    return (table[r+i]*(1-u)+table[r+k]*u)*(1-v)+(table[b+i]*(1-u)+table[b+k]*u)*v
  }
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    let h=0
    for(let i=4,w=.57;i<=n;i*=2,w*=.62)h+=w*octave(x/n,y/n,i)
    const o=(y*n+x)*4
    data.data[o]=data.data[o+1]=data.data[o+2]=126+204*h+51*table[y*n+x]
    data.data[o+3]=255
  }
  ctx.putImageData(data,0,0)
  const map=new T.CanvasTexture(ctx.canvas)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.anisotropy=4
  return map
}

function batch(scene,shape,material,receive=false){
  const list=[]
  const add=(x,y,z,w,h,d,c,rz=0,ry=0,rx=0)=>{
    const m=new T.Matrix4().makeRotationFromEuler(new T.Euler(rx,ry,rz,'YXZ'))
    list.push([m.scale(V(w,h,d)).setPosition(x,y,z),new T.Color(c)])
  }
  add.count=()=>list.length
  add.flush=()=>{
    const mesh=new T.InstancedMesh(shape,material,list.length)
    list.forEach(([m,c],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,c)})
    mesh.receiveShadow=receive
    scene.add(mesh)
    return mesh
  }
  return add
}

function firmament(scene,uniforms){
  const sky=new T.Mesh(new T.SphereGeometry(93,36,24),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms,
    vertexShader:`
      varying vec3 ray;
      void main(){ray=position-cameraPosition;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      uniform sampler2D noiseMap;
      uniform float clock,wetness,astral;
      varying vec3 ray;
      float field(vec2 p){return texture2D(noiseMap,p).r;}
      void main(){
        vec3 d=normalize(ray),sun=normalize(vec3(-.085,.073,-1.));
        float y=d.y,dist=length(d-sun),warm=exp(-dist*2.1);
        vec3 color=mix(vec3(.75,.39,.27),vec3(.041,.09,.20),smoothstep(-.04,.46,y));
        color=mix(color,vec3(.30,.34,.51),smoothstep(.23,1.,y)*.35);
        color+=vec3(1.1,.42,.095)*warm;
        vec2 uv=d.xz/max(.12,.18+y)*.089+vec2(clock*.0015,0.);
        float clouds=field(uv)+field(uv*3.3)*.31+field(uv*9.)*.084;
        float mask=smoothstep(.48,.85,clouds)*smoothstep(-.01,.19,y);
        vec3 storm=mix(vec3(.45,.24,.21),vec3(.034,.049,.105),smoothstep(.46,.91,clouds));
        color=mix(color,storm+vec3(.38,.14,.042)*warm,mask);
        float rayAngle=atan(d.x-sun.x,d.y-sun.y);
        float shaft=field(vec2(rayAngle*.24,clock*.005))+.22*field(vec2(rayAngle*.82,.2));
        color+=vec3(.46,.22,.082)*warm*warm*(.25+shaft)*smoothstep(.56,.95,shaft);
        color+=vec3(1.5,.77,.21)*(exp(-dist*21.)+5.*(1.-smoothstep(.017,.019,dist)));
        color=mix(color,vec3(.35,.40,.55),1.-smoothstep(-.18,.02,y));
        if(wetness>.5){
          // A break in the heavy cloud cover. Keep the horizon soft and
          // luminous behind dark silhouettes, including in the reverse.
          float gap=exp(-dist*3.2);
          float mass=smoothstep(.37,.93,clouds)*smoothstep(-.065,.22,y);
          vec3 cloud=mix(vec3(.30,.45,.51),vec3(.051,.097,.15),smoothstep(-.02,.33,y));
          color=mix(cloud,vec3(.046,.075,.105),mass*.83);
          color+=vec3(.75,.54,.32)*gap*(1.-.76*mass);
          color=mix(vec3(.21,.32,.36),color,smoothstep(-.10,.04,y));
        }
        if(astral>.5){
          // A dark moon against a luminous corona. The cloud layers stay
          // fixed to the world as the camera circles the platform.
          vec3 sky=mix(vec3(.41,.14,.09),vec3(.012,.023,.09),smoothstep(-.035,.29,y));
          float q=length(d-normalize(vec3(-.084,.158,-1.)));
          float a=atan(d.y-.158,d.x+.084);
          float curl=field(vec2(.62*a+.12*clock,.1+q*2.8))*.46+field(vec2(2.2*a,.4+clock*.037))*.26;
          float dark=smoothstep(.38,.91,clouds);
          sky=mix(sky,vec3(.015,.012,.048),dark*.85);
          sky+=vec3(.26,.08,.029)*warm+vec3(.14,.058,.098)*smoothstep(.1,.7,clouds);
          float ring=abs(q-.084);
          float corona=exp(-ring*(26.+35.*curl))*(.3+curl)+.18*exp(-q*3.);
          sky+=vec3(2.36,.81,.22)*(corona+exp(-ring*618.)*3.8);
          sky+=vec3(.71,.29,.145)*exp(-q*4.)*shaft;
          sky=mix(sky,vec3(.025,.004,.023)+vec3(.21,.032,.012)*exp(-ring*55.),1.-smoothstep(.079,.084,q));
          color=mix(vec3(.12,.10,.21),sky,smoothstep(-.14,.01,y));
        }
        gl_FragColor=vec4(color,1.);
        ${finish}
      }`
  }))
  sky.renderOrder=5
  scene.add(sky)
  // Integrate lit haze along the view ray from the edge of the playable
  // volume to the outer ruin. World-space samples stay fixed in a reverse shot.
  const veil=new T.Mesh(new T.SphereGeometry(15,32,16),new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.BackSide,uniforms,
    vertexShader:`varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
    fragmentShader:`
      varying vec3 p;
      uniform float clock,wetness;
      uniform sampler2D noiseMap;
      void main(){
        vec3 d=normalize(p-cameraPosition);
        float light=0.;
        for(int i=0;i<8;i++){
          vec3 q=p-d*(float(i)+.5)*.68;
          vec2 sunUV=vec2(q.x+.56*q.y,q.z+1.71*q.y)*.04;
          float density=texture2D(noiseMap,sunUV+vec2(-.0015*clock,.1)).r;
          light+=smoothstep(.53,.72,density)*(.41+.59*smoothstep(-4.,5.,q.y));
        }
        float glow=pow(max(0.,dot(d,normalize(vec3(-.18,.15,-1.)))),6.);
        gl_FragColor=vec4(mix(vec3(.42,.47,.69),vec3(1.3,.64,.26),glow),(.05+.062*glow)*light);
        if(wetness>.5){
          vec2 bank=vec2(p.x+.68*p.z-clock*.24,p.y*2.7)*.047;
          float wisps=texture2D(noiseMap,bank).r+.38*texture2D(noiseMap,bank*2.71).r;
          float low=(1.-smoothstep(.0,5.,p.y))*smoothstep(.38,.98,wisps);
          gl_FragColor=vec4(vec3(.25,.38,.45)+glow*vec3(.21,.14,.065),.06+.025*light+.43*low);
        }
        ${finish}
      }`
  }))
  scene.add(veil)
}

// Irregular ridges, talus, vertical fractures and floating bedrock. The cliffs
// are solid geometry, so camera translation changes their overlaps.
function crags(scene,rnd,uniforms){
  const vertices=[],shades=[],indices=[]
  function peak(x,y,z,w,h,air=false){
    const N=31,K=16,base=vertices.length/3,phase=rnd()*tau
    const flutes=Array.from({length:N},()=>rnd()*.42)
    for(let j=0;j<=K;j++)for(let i=0;i<N;i++){
      const t=j/K,a=tau*i/N
      const r=w*(.59+flutes[i]+.19*sin(3*a+phase)+.126*cos(6*a+3*t)+rnd()*.109)*
        (air?1.03-.91*pow(t,1.1):.09+1.47*pow(t,.79))
      const px=x+r*cos(a)+sin(t*4+phase)*w*.125,pz=z+r*.87*sin(a)
      vertices.push(px,y-t*h+(rnd()-.39)*.11*h*(air?t:.6)+.084*h*sin(a*3+phase)*t,pz)
      const c=new T.Color(air?0x57566a:0x444d64).multiplyScalar(.71+.40*rnd())
      shades.push(c.r,c.g,c.b)
      if(j<K){
        const a=base+j*N+i,b=base+j*N+(i+1)%N
        indices.push(a,b,a+N,b,b+N,a+N)
      }
    }
    for(let k=1;k<N-1;k++)indices.push(base,base+k+1,base+k)
  }
  for(let j=0;j<3;j++)for(let i=0;i<32;i++){
    const a=tau*(i+.51*j+rnd()*.32)/32,r=35+j*19+9*rnd()
    const height=-4+2*j+pow(rnd(),2)*(12+j*5)+sin(3*a)*2
    peak(sin(a)*r,height,-cos(a)*r,4+rnd()*6,height+21)
  }
  const falls=[]
  for(const [x,y,z,w,h] of [[-9,3,-23,3.1,9],[12,5,-27,4,10],[2,-1,-27,1.7,4],
    [23,5,4,4.2,8],[-20,2.3,-4,3.3,7],[-6,4.4,24,4,8],[10,2.3,19,2.4,7]]){
    peak(x,y,z,w,h,true)
    const a=Math.atan2(-z,-x)
    falls.push([x+w*cos(a),y,z+w*sin(a),w*.38,h*1.82,a])
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  g.setAttribute('color',new T.Float32BufferAttribute(shades,3))
  g.setIndex(indices);g.computeVertexNormals()
  const rock=new T.ShaderMaterial({vertexColors:true,uniforms,side:T.DoubleSide,
    vertexShader:`
      varying vec3 p,n,c;
      void main(){p=position;n=normal;c=color;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}
    `,
    fragmentShader:`
      uniform sampler2D noiseMap;
      varying vec3 p,n,c;
      uniform float wetness;
      void main(){
        vec2 st=vec2(p.x+p.z*.51,p.y*.31)*.19;
        float k=texture2D(noiseMap,st).r;
        vec3 geo=normalize(cross(dFdx(p),dFdy(p)));
        float light=.29+3.84*max(0.,dot(normalize(n+.73*geo),normalize(vec3(-.68,.55,-.8))));
        float flake=texture2D(noiseMap,st*6.1+k*.21).r;
        vec3 col=c*(.14+1.9*k*flake)*light;
        col+=vec3(.25,.19,.13)*smoothstep(.18,.92,geo.y+flake-.53)*smoothstep(1.,18.,p.y);
        vec3 delta=p-cameraPosition;
        float warm=pow(max(0.,dot(normalize(delta),normalize(vec3(-.12,.18,-1.)))),15.);
        float haze=1.-exp(-.009*max(0.,length(delta)-14.)-.28*max(0.,2.*k-p.y));
        vec3 air=vec3(.19,.245,.39)+warm*vec3(.54,.20,.045);
        if(wetness>.5){
          col*=vec3(.45,.65,.70);
          air=vec3(.24,.36,.41)+warm*vec3(.24,.17,.10);
          haze=1.-exp(-.025*max(0.,length(delta)-13.)-.27*max(0.,1.+2.7*k-p.y));
        }
        gl_FragColor=vec4(mix(col,air,haze),1.);
        ${finish}
      }`
  })
  scene.add(new T.Mesh(g,rock))
  const water=new T.ShaderMaterial({uniforms,transparent:true,side:T.DoubleSide,depthWrite:false,
    vertexShader:`
      varying vec2 st;
      void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      uniform sampler2D noiseMap;
      uniform float clock;
      varying vec2 st;
      void main(){
        vec2 p=vec2(st.x*1.7,st.y*.87+clock*.42);
        float w=texture2D(noiseMap,p).r*.65+texture2D(noiseMap,p*vec2(3.5,2.)+clock*vec2(0.,.2)).r*.35;
        float fade=smoothstep(.14,.87,st.y)*smoothstep(0.,.25,min(st.x,1.-st.x));
        gl_FragColor=vec4(vec3(.41,.62,.77)+w*.45,fade*smoothstep(.29,.8,w));
        ${finish}
      }`
  })
  for(const [x,y,z,w,h,a] of falls){
    const curtain=new T.Mesh(new T.PlaneGeometry(w,h),water)
    curtain.position.set(x,y-h*.5,z);curtain.rotation.y=PI/2-a
    scene.add(curtain)
  }
}

// Rock 04 by Rob Tuytel, Poly Haven, CC0. 1.5 m scan, OpenGL normals.
// https://polyhaven.com/a/rock_04
async function weather(material){
  const loader=new T.TextureLoader()
  try{
    const [diffuse,normal]=await Promise.all(['diff','nor_gl'].map(type=>
      loader.loadAsync(new URL('./sanctum/rock_04_'+type+'_1k.jpg',import.meta.url).href)))
    for(const tex of [diffuse,normal]){
      tex.wrapS=tex.wrapT=T.RepeatWrapping
      tex.anisotropy=4
    }
    diffuse.colorSpace=T.SRGBColorSpace
    material.map=diffuse
    material.color.setRGB(1.58,1.86,2.32)
    material.normalMap=normal
    material.normalScale.set(.49,.49)
    material.bumpMap=null
    material.needsUpdate=true
    return true
  }catch{
    // The procedural material remains available on textureless hosts.
    return false
  }
}

// The piers continue down into the water. A pair of snapped beams and a
// submerged cap mark the missing span, leaving the middle of the frame open.
function brokenBridge(scene,rock){
  const part=batch(scene,new T.BoxGeometry(),rock)
  const pier=0x606572,cap=0x72727a,timber=0x573e37
  for(const side of [-1,1]){
    const end=side<0?4.2:5.1
    const z=-17+side*.63
    for(let j=0;j<4;j++){
      const x=side*(end+3.42*j),y=.26+.06*j
      part(x,y-1.5,z,1,2.76,2.14,pier)
      part(x,y-.19,z,1.36,.23,2.42,cap)
      for(const offset of [-.87,.87]){
        part(x,y+.47,z+offset,.19,.94,.19,pier)
        part(x,y+.97,z+offset,.26,.12,.26,cap)
        if(j<3){
          part(x+side*1.71,y+.82,z+offset,3.43,.12,.12,timber,side*.018)
          part(x+side*1.71,y-.21,z+offset,3.46,.34,.22,timber,side*.018)
        }
      }
      if(j<3)part(x+side*1.71,y+.045,z,3.42,.17,2.18,cap,side*.018)
    }
    for(const offset of [-.87,.87]){
      const length=1.65+side*offset*.49
      part(side*(end-length*.44),-.32,z+offset,length,.21,.18,timber,side*.45)
      part(side*(end-.42),.79,z+offset,.96,.11,.13,timber,side*.52)
    }
    for(let i=0;i<(side<0?5:3);i++){
      part(side*(end-.17-i*.29),.19-i*.14,z,.28,.15,2.03,cap,side*.44,i*.02)
    }
  }
  part(-.52,-.67,-17,1.3,.48,2.13,pier,-.17,.13)
  return part.flush()
}

function precinct(scene,rnd,uniforms){
  const map=uniforms.noiseMap.value
  const rock=new T.MeshStandardMaterial({map,bumpMap:map,bumpScale:.094,roughness:.77})
  wetStone(rock,uniforms)
  const brass=new T.MeshStandardMaterial({map,metalness:.38,roughness:.41})
  const inlays=[]
  const stone=batch(scene,new RoundedBoxGeometry(1,1,1,1,.028),rock,true)
  const block=batch(scene,new T.BoxGeometry(),rock)
  const gold=batch(scene,new T.BoxGeometry(),brass)
  const debris=batch(scene,new T.DodecahedronGeometry(.5,0),rock)
  const light=batch(scene,new T.BoxGeometry(),new T.MeshBasicMaterial())
  const colors=[0x667286,0x706876,0x666674,0x575767,0x777681,0x64626e]
  const pick=()=>colors[Math.floor(rnd()*colors.length)]
  const bronze=0xc08947
  const edgeTiles=[],anchors=[]
  for(let row=-7;row<=7;row++){
    let x=-8.6+rnd()
    while(x<7.9){
      const w=.88+rnd()*.86,z=row*.74,r=Math.hypot(x+w*.5,z)
      if(r<6.3+rnd()*.6){
        const edge=Math.max(0,r-4.8)
        const y=-rnd()*.08*edge,tilt=edge*(rnd()-.5)*.07
        stone(x+w*.5,y-.166,z,w-.014,.332,.726,pick(),tilt,edge*(rnd()-.5)*.06)
        if(r>4.73)edgeTiles.push([x,w,y,z,tilt])
      }
      x+=w
    }
  }
  const foundation=new T.Mesh(new T.CylinderGeometry(5.68,4.96,1.3,32),new T.MeshStandardMaterial({map,color:0x29232e}))
  foundation.position.y=-.694;scene.add(foundation)
  for(const r of [2.44,2.53,3.63,3.74,4.88]){
    const dial=new T.Mesh(new T.RingGeometry(r,r+.022,192),new T.MeshStandardMaterial({color:bronze,roughness:.55,metalness:.48}))
    inlays.push(dial.material)
    dial.rotation.x=-PI/2;dial.position.y=.001;scene.add(dial)
  }
  for(let i=0;i<96;i++){
    const a=i*tau/96
    gold(sin(a)*3.49,.001,cos(a)*3.49,.022,.002,i%8?.094:.265,bronze,0,a)
  }
  for(let i=0;i<610;i++){
    const [x,w,y,z,tilt]=edgeTiles[Math.floor(rnd()*edgeTiles.length)]
    const dx=(rnd()-.5)*(w-.3),s=.026+pow(rnd(),4)*.245
    const at=x+w*.5+dx
    if(Math.abs(at)<4.35&&Math.abs(z)<1.8)continue
    debris(at,y+dx*tilt+s*.12,z+(rnd()-.5)*.51,s,s*.54,s*.83,pick(),rnd(),rnd()*tau)
  }
  function column(x,z,h,w){
    block(x,-5.8,z,w*1.05,9.6,w*1.05,0x373645)
    for(let j=0;j<8;j++){
      const a=j*2.4
      debris(x+w*.53*cos(a),-4-rnd(),z+w*.53*sin(a),w*1.4,7+rnd()*2,w*1.45,0x4d4958,(rnd()-.5)*.18,a)
    }
    let y=-1.2
    for(let i=0;i<8&&y<h;i++){
      const dy=Math.min(h-y,w*(.82+rnd()*1.41))
      stone(x,y+dy*.5,z,w,dy-.028,w,pick(),.034*rnd(),.077*rnd())
      y+=dy
      if(i%2===0){
        block(x,y-.082,z,w*1.14,.135,w*1.14,0x46414d)
        gold(x,y-.013,z,w*1.156,.023,w*1.156,bronze)
      }
    }
    for(const side of [-1,1]){
      gold(x,y*.5,z+side*w*.52,.087,y,.036,bronze)
      light(x,y*.51,z+side*w*.548,.023,y*.61,.022,0xfbb35d)
      for(const end of [-1,1]){
        block(x+side*w*.46,y*.47,z+end*w*.46,.19*w,y*.95,.19*w,0x53505a,0,PI*.25)
        gold(x+side*w*.46,y-.19,z+end*w*.46,.21*w,.32,.21*w,bronze,0,PI*.25)
      }
    }
    block(x,y-.23,z,w*1.19,.21,w*1.19,0x484857)
    gold(x,y-.33,z,w*1.21,.042,w*1.21,bronze)
    anchors.push([x,y-.48,z,w])
    for(let i=0;i<8;i++)debris(x+w*(rnd()-.5),y+.04,z+w*(rnd()-.5),w*.43,w*.57,w*.46,pick(),rnd(),rnd())
  }
  for(let i=0;i<17;i++){
    const a=i*tau/17+.12
    if(Math.abs(sin(a*2))<.47)continue
    const r=11.4+rnd()*2.4
    column(r*sin(a),-r*cos(a),1.4+rnd()*4.5,.71+.41*rnd())
  }
  function pagoda(x,y,z,scale,n){
    for(let i=0;i<n;i++){
      const w=scale*(2.14-i*.19),h=w*.73
      block(x,y+h*.49,z,w,h,w,0x382f39)
      for(let j=0;j<4;j++){
        const a=j*PI*.5
        for(let k=-2;k<=2;k++){
          if(rnd()<.27)continue
          const px=x+w*(.51*sin(a)+k*.18*cos(a)),pz=z+w*(.51*cos(a)-k*.18*sin(a))
          light(px,y+.51*h,pz,w*.078,h*.38,.026,0xc56c32,0,a)
          block(px+.019*sin(a),y+.51*h,pz+.019*cos(a),w*.016,h*.46,.036,0x372837,0,a)
        }
        for(let k=0;k<4;k++){
          const d=(.34+.084*k)*w
          block(x+d*sin(a),y+h*(1.29-k*.085),z+d*cos(a),2*d+.1,.127*w,.19*w,0x373341,0,a)
        }
        gold(x+w*.65*sin(a),y+h,z+w*.65*cos(a),w*1.45,.04,w*.14,bronze,0,a)
        for(const side of [-1,1]){
          block(x+w*(.65*sin(a)+side*.7*cos(a)),y+h*1.083,z+w*(.65*cos(a)-side*.7*sin(a)),w*.27,w*.106,w*.094,0x4c3442,side*.59,a)
          block(x+w*(.47*sin(a)+side*.47*cos(a)),y+.5*h,z+w*(.47*cos(a)-side*.47*sin(a)),w*.103,h,w*.103,0x5c3136)
        }
      }
      y+=h*1.36
    }
    gold(x,y+.59*scale,z,.132*scale,1.51*scale,.132*scale,bronze)
  }
  for(const args of [[-9,3,-23,1.22,3],[12,5,-27,1.13,4],[23,5,4,1.3,4],[-20,2.3,-4,1.2,2],[-6,4.4,24,1.2,3],[10,2.3,19,1,2]])pagoda(...args)
  // Keep the celestial instrument last in each batch. The river setting
  // draws just the shared masonry, with the ruined crossing in its place.
  const batches=[stone,block,gold,debris,light]
  const shared=batches.map(b=>b.count())
  for(const [x,y,z,r] of [[-.4,.32,-15,5.24],[5,1,15,4.48]]){
    for(let i=0;i<64;i++){
      const a=i*tau/64
      if(i>=10&&i<=13||i>=21&&i<=29||i>=39&&i<=57)continue
      const above=cos(a)*r+y
      if(above<-.5)continue
      const part=(b,rad,w,h,d,c)=>b(x+rad*sin(a),y+rad*cos(a),z,w,h,d,c,-a)
      part(stone,r,r*.097,.51,.83,pick())
      part(gold,r-.299,r*.097,.069,.89,bronze)
      part(gold,r+.31,r*.097,.078,.89,bronze)
      part(light,r,r*.053,.023,.858,0xffbc69)
      if(i%4===0)part(gold,r+.54,.125,.52,.42,bronze)
    }
  }
  const meshes=batches.map(b=>b.flush())
  const full=meshes.map(m=>m.count)
  let bridge
  // Keep distant windows warm. Subdue the polished trim so it does not
  // compete with faces and the cool highlights on the wet tiles.
  function dress(rain){
    bridge??=brokenBridge(scene,rock)
    bridge.visible=rain
    meshes.forEach((mesh,i)=>mesh.count=rain?shared[i]:full[i])
    brass.color.setScalar(rain ? .56 : 1)
    for(const m of inlays)m.color.set(bronze).multiplyScalar(rain ? .38 : 1)
  }
  return {anchors,ready:weather(rock),dress}
}

function wind(scene,rnd,uniforms,anchors){
  const mist=new T.Mesh(new T.PlaneGeometry(148,148),new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,
    vertexShader:`varying vec3 p;
      void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
    fragmentShader:`
      varying vec3 p;
      uniform sampler2D noiseMap;
      uniform float clock,wetness;
      void main(){
        vec2 st=p.xz*.016+vec2(-clock*.003,.18);
        float n=texture2D(noiseMap,st).r;
        n+=.62*texture2D(noiseMap,st*2.2+n*.082).r+.23*texture2D(noiseMap,st*5.5).r;
        float edge=1.-smoothstep(48.,70.,length(p.xz));
        vec3 warm=mix(vec3(.29,.36,.56),vec3(.95,.59,.32),smoothstep(.14,1.,-normalize(p.xz).y));
        gl_FragColor=vec4(warm*(n*.9+.4),edge*smoothstep(.35,1.35,n));
        if(wetness>.5)gl_FragColor=vec4(vec3(.33,.48,.53),edge*.67*smoothstep(.54,1.22,n));
        ${finish}
      }`
  }))
  mist.rotation.x=-PI/2;mist.position.y=-2.5;scene.add(mist)
  const ribbon=new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,
    vertexShader:`
      uniform float clock,wetness;
      varying vec2 st;
      void main(){
        st=uv;
        float u=uv.x,phase=7.*u-clock*2.8+instanceMatrix[3].x;
        vec3 p=position;
        p.y=p.y*(1.-.32*u)-u*(1.35+.74*sin(phase)+.54*sin(phase*.63))+.17*u*sin(phase*3.1);
        p.z=u*(.23*sin(phase*.8)+.11*cos(phase*1.8))+.48*p.y*sin(phase);
        if(wetness>.5){
          p.x=.09*u+.012*sin(phase)*u+.048*p.y;
          p.y=.51*position.y-6.4*u;
          p.z=.12*position.y+u*.09*sin(phase);
        }
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec2 st;
      uniform sampler2D noiseMap;
      uniform float wetness;
      void main(){
        float f=texture2D(noiseMap,st*vec2(3.,.39)).r;
        if(st.x>.94-.16*abs(st.y-.5)-.082*f)discard;
        float edge=min(st.y,1.-st.y);
        vec3 red=mix(vec3(.125,.015,.023),vec3(.36,.132,.046),1.-smoothstep(.014,.04,abs(edge-.074)));
        if(wetness>.5)red=mix(red,vec3(.058,.077,.095),.57);
        gl_FragColor=vec4(red*(.18+f),1.);
        ${finish}
      }`
  })
  const shape=new T.PlaneGeometry(1,1,33,4).translate(.5,0,0)
  const flags=batch(scene,shape,ribbon)
  for(const [i,[x,y,z,w]] of anchors.entries()){
    for(let k=0;k<2;k++)flags(x+w*.4,y-.18*k,z,(1.72+rnd()*2.8)*(k?.68:1),k?.11:.28,1,0,.013,(i%2?.19:-.21))
  }
  flags.flush().frustumCulled=false
  const leaf=new T.OctahedronGeometry(1)
  const leaves=batch(scene,leaf,new T.MeshStandardMaterial({roughness:.73,metalness:.17}))
  const seeds=Array.from({length:148},(_,i)=>{
    leaves(0,0,0,1,1,1,i%3?0xe27931:0xa8341c)
    return [rnd()*20,rnd()*6,(i%2?1:-1)*(2.4+rnd()*5),.011+rnd()*.032,rnd()*tau]
  })
  const mesh=leaves.flush(),dummy=new T.Object3D()
  mesh.frustumCulled=false
  return t=>{
    mesh.visible=uniforms.wetness.value===0
    mist.position.y=mesh.visible?-2.5:-.29
    if(!mesh.visible)return
    seeds.forEach(([x,y,z,s,phase],i)=>{
      const p=t*(2.5+s*23)+phase
      dummy.position.set((x+t*(.86+s*18))%20-10,T.MathUtils.euclideanModulo(y-t*.45+sin(p)*.18,6),z+cos(p*.7)*.56)
      dummy.rotation.set(p*.93,phase+p*.72,p*.36)
      dummy.scale.set(s,s*.078,s*.41)
      dummy.updateMatrix()
      mesh.setMatrixAt(i,dummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate=true
  }
}

export function sanctum(scene){
  let seed=3841926
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const ctx=canvas(128),g=ctx.createRadialGradient(64,64,0,64,64,64)
  for(const [r,a] of [[0,1],[.12,.71],[.34,.24],[.66,.052],[1,0]])g.addColorStop(r,'rgba(255,255,255,'+a+')')
  ctx.fillStyle=g;ctx.fillRect(0,0,128,128)
  const glow=new T.CanvasTexture(ctx.canvas)
  function halo(x,y,z,size,color,opacity=1){
    const s=new T.Sprite(new T.SpriteMaterial({map:glow,color,opacity,transparent:true,blending:T.AdditiveBlending,depthWrite:false,fog:false}))
    s.position.set(x,y,z);s.scale.setScalar(size);scene.add(s);return s
  }
  scene.fog=new T.FogExp2(0x9d8194,.023)
  scene.background=new T.Color(0x8492a1)
  const map=relief(random)
  const uniforms={noiseMap:{value:map},clock:{value:0},wetness:{value:0},astral:{value:0}}
  firmament(scene,uniforms)
  crags(scene,random,uniforms)
  const {anchors,ready,dress}=precinct(scene,random,uniforms)
  const breeze=wind(scene,random,uniforms,anchors)
  const ambient=new T.HemisphereLight(0xd1deff,0xd6a084,1.05)
  scene.add(ambient)
  const key=new T.DirectionalLight(0xffbb78,3.94)
  key.position.set(-3.4,4.5,-7.5);key.castShadow=true
  key.shadow.mapSize.set(1024,1024)
  Object.assign(key.shadow.camera,{left:-6,right:6,top:5,bottom:-5,near:.25,far:22})
  key.shadow.normalBias=.007;key.shadow.bias=-.00018
  const fill=new T.DirectionalLight(0xd9e8ff,1.84)
  fill.position.set(3,3,5)
  scene.add(key,fill)
  let shower,water
  function setWeather(weather,fantasy=false){
    const rain=weather==='rain'
    if(uniforms.wetness.value===Number(rain)&&uniforms.astral.value===Number(fantasy))return
    uniforms.astral.value=Number(fantasy)
    uniforms.wetness.value=Number(rain)
    shower??=drizzle(scene,random,uniforms)
    water??=river(scene,uniforms)
    shower.visible=water.visible=rain
    dress(rain)
    scene.fog.color.set(rain?0x809da6:0x9d8194)
    scene.fog.density=rain ? .035 : .023
    ambient.color.set(rain?0xc5e3f2:0xd1deff)
    ambient.groundColor.set(rain?0xbba99b:0xd6a084)
    ambient.intensity=rain?1.22:1.05
    key.color.set(rain?0xd1edff:0xffbb78)
    key.intensity=rain?3.15:3.94
    fill.color.set(rain?0xffe6ce:0xd9e8ff)
    fill.intensity=rain?1.69:1.84
    if(fantasy){
      scene.fog.color.set(0x675371);scene.fog.density=.031
      ambient.color.set(0x9eb5ff);ambient.groundColor.set(0x997a94)
      ambient.intensity=.88
      key.color.set(0xffb864);key.intensity=4.22
      fill.color.set(0xb9d0ff);fill.intensity=1.47
    }
    breeze(uniforms.clock.value)
  }
  breeze(0)
  return {glow,halo,ready,setWeather,update(t){uniforms.clock.value=t;breeze(t)}}
}
