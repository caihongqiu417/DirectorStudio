import * as T from 'three'
import {V,random,cos,sin,floor} from './paint.js'

/** Paint a tile of broken-ended gouache strokes at several scales. Red is
 * pigment, green controls weathering, blue is dry dabs at the edges. */
function pigment(){
  const rand=random(66711),n=512
  const data=new Uint8Array(n*n*4).fill(128)
  for(const [count,r,h,channel,angle] of [
    [216,85,34,1,.7],[1200,54,11,0,-.37],[3600,26,4,0,.62],[13900,11,2.7,2,.57],
    [26000,3.1,1.1,2,.16]
  ]){
    for(let i=0;i<count;i++){
      const x=floor(rand()*n),y=floor(rand()*n),L=r*(.26+rand()),W=h*(.31+rand())
      const value=rand()*245,a=angle+rand()*.38,dx=cos(a),dy=sin(a)
      for(let v=-W;v<=W;v++){
        const len=L*(1-.76*(v/W)**2)
        const mix=(.25+rand()*.45)*(1-.4*(v/W)**2)
        for(let u=-len*(.84+rand()*.18);u<len;u++){
          const X=floor(x+u*dx-v*dy)&511,Y=floor(y+u*dy+v*dx)&511
          const k=(Y*n+X)*4+channel
          data[k]+=mix*(value-data[k])
        }
      }
    }
  }
  const map=new T.DataTexture(data,n,n)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.minFilter=T.LinearMipMapLinearFilter;map.magFilter=T.LinearFilter
  map.generateMipmaps=true;map.needsUpdate=true
  return map
}

// Shade on the deck itself, without adding a coplanar quad. Joint matrices
// are read after View has sampled all poses for the current frame.
export function contactField(){
  const n=384,data=new Uint8Array(n*n)
  const map=new T.DataTexture(data,n,n,T.RedFormat)
  map.minFilter=map.magFilter=T.LinearFilter
  const bones=new WeakMap<T.Object3D,T.Bone[]>()
  const p=new V()
  function stamp(x:number,z:number,r:number,density:number){
    const u=n*(.5+x/20)-.5,v=n*(.5+z/20)-.5,d=n*r/20
    for(let j=Math.max(0,Math.ceil(v-d));j<=Math.min(n-1,v+d);j++){
      for(let i=Math.max(0,Math.ceil(u-d));i<=Math.min(n-1,u+d);i++){
        const a=1-((i-u)**2+(j-v)**2)/(d*d)
        if(a>0)data[j*n+i]=Math.min(232,data[j*n+i]+density*a*a)
      }
    }
  }
  function update(scene:T.Scene){
    data.fill(0)
    for(const actor of scene.children){
      if(!actor.visible||actor.userData.entity==null)continue
      let joints=bones.get(actor)
      if(!joints){
        const matches:T.Bone[]=[]
        actor.traverse(o=>{
          if(o instanceof T.Bone&&/^(foot|ball)_[lr]$/i.test(o.name))matches.push(o)
        })
        joints=matches; bones.set(actor,matches)
      }
      for(const joint of joints){
        p.setFromMatrixPosition(joint.matrixWorld)
        const falloff=1-T.MathUtils.smoothstep(p.y,.1,.43)
        if(falloff<=0)continue
        stamp(p.x,p.z,.18,150*falloff)
        stamp(p.x,p.z,.51,39*falloff)
      }
    }
    map.needsUpdate=true
  }
  return {map,update}
}

export function finish(deck:T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>){
  const field=contactField(),brush=pigment()
  deck.onBeforeRender=(_r,scene)=>field.update(scene)
  const mat=deck.material
  mat.addEventListener('dispose',()=>{brush.dispose();field.map.dispose()})
  mat.onBeforeCompile=shader=>{
    shader.uniforms.strokes={value:brush}
    shader.uniforms.soles={value:field.map}
    shader.vertexShader='varying vec2 surface;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n surface=position.xz;')
    shader.fragmentShader=`
    uniform sampler2D strokes, soles;
    varying vec2 surface;
    float inlay(float d, float width, float aa){
      return 1.-smoothstep(width-aa,width+aa,abs(d));
    }
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec2 st=surface;
      float radius=length(st);
      vec3 paint=texture2D(strokes,st*.18).rgb-.5;
      vec3 grain=texture2D(strokes,st*.55+.14).rgb-.5;
      float marks=dot(paint,vec3(.33,.33,.36))+dot(grain,vec3(.14,.16,.13));
      // A broad band of late sun picking out the centre, interrupted by
      // the tree line in the outer metre of stone.
      float oblique=st.x*.51+st.y*.74;
      float sun=1.-smoothstep(.8,5.,abs(oblique+paint.g*.63));
      float margin=smoothstep(2.7,8.6,radius+.93*paint.g+grain.r*.63);
      float shade=clamp(margin*(.89+paint.g*.61+paint.r*.44),0.,1.);
      vec3 base=diffuseColor.rgb*mix(vec3(.49,.66,.83),vec3(1.09,1.,.93),sun);
      base=mix(base,base*vec3(.28,.4,.55),shade);
      base+=vec3(.002,.012,.008)*paint.g;
      // Fold one sector of lotus filigree about each spoke. Evaluated in
      // world metres and bandlimited to a pixel, even at grazing angles.
      float angle=atan(st.y,st.x+.00001);
      float a=abs(fract(angle*1.273239545+.33)-.5)*.785398163;
      vec2 q=radius*vec2(cos(a),sin(a));
      float aa=clamp(.58*length(fwidth(st)),.003,.055);
      float leaf=sin(clamp((q.x-.14)/.95,0.,1.)*3.14159)*.225;
      float petal=inlay(q.y-leaf,.013,aa)*step(.14,q.x)*step(q.x,1.08);
      petal+=inlay(q.y+abs(q.x-.67)*.21,.062,aa);
      float rim=inlay(radius-1.18,.014,aa)+inlay(radius-.18,.016,aa);
      float cord=inlay(radius-5.47,.019,aa)+inlay(radius-4.36,.013,aa);
      float spear=inlay(abs(q.x-5.68)*.32+q.y-.16,.025,aa);
      float branch=inlay(abs(q.x-5.35)*.72+abs(q.y-.28)-.21,.019,aa);
      float metal=clamp(.6*petal+.72*rim+.72*cord+spear+branch,0.,1.);
      metal*=smoothstep(-.49,-.07,grain.r+paint.b*.35);
      base=mix(base,vec3(.226,.184,.105)*(.43+.33*sun),metal);
      diffuseColor.rgb=max(vec3(.001),base*(1.+marks*.83));
      float pillar=abs(fract((atan(st.x,st.y+.00001)-.092)*1.9098593+.5)-.5)*4.84;
      float occlusion=1.-smoothstep(.31,1.02,length(vec2(pillar,radius-9.24)));
      occlusion=max(occlusion,smoothstep(8.12,9.24,radius+.29*paint.r));
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor=clamp(roughnessFactor-.07*metal+.12*grain.g,.58,.99);
    `).replace('#include <opaque_fragment>',`
      outgoingLight*=1.-texture2D(soles,st*.05+.5).r*.83;
      outgoingLight*=(1.-.64*occlusion)*(1.-.17*shade);
      #include <opaque_fragment>
    `)
  }
}
