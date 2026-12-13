import * as T from 'three'

// River below the terrace. Long bands follow the current. Cross ripples
// move separately so a locked-off shot still shows the wind on the water.
export function river(scene,uniforms){
  const mesh=new T.Mesh(new T.PlaneGeometry(152,152),new T.ShaderMaterial({
    uniforms,
    vertexShader:`
      varying vec3 p;
      void main(){
        p=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader:`
      varying vec3 p;
      uniform sampler2D noiseMap;
      uniform float clock;
      void main(){
        vec2 st=(p.xz-vec2(.53,.08)*clock)*vec2(.057,.31);
        float wake=texture2D(noiseMap,st).r;
        float crest=texture2D(noiseMap,st*2.64+vec2(.028*clock,.13*wake)).r;
        float swell=.67*wake+.33*crest;
        vec3 d=normalize(p-cameraPosition);
        float gap=pow(max(0.,dot(d,normalize(vec3(-.22,-.08,-1.)))),16.);
        vec3 sky=vec3(.19,.31,.36)+gap*vec3(.31,.23,.15);
        vec3 water=mix(vec3(.018,.059,.074),sky,smoothstep(.16,.92,swell));
        water+=sky*smoothstep(.64,.89,swell)*.67;
        float mist=smoothstep(12.,48.,length(p-cameraPosition));
        gl_FragColor=vec4(mix(water,sky,mist),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  }))
  mesh.rotation.x=-Math.PI/2
  mesh.position.y=-.83
  scene.add(mesh)
  return mesh
}

// A shower in world space, y up. Each seed fixes the point where a drop
// lands. Derive the streak from height and fall speed (m/s), so cuts, seeks
// and reverse playback never need a particle history.
export function drizzle(scene,rnd,uniforms){
  const plane=new T.PlaneGeometry(1,1)
  const geometry=new T.InstancedBufferGeometry()
  geometry.setIndex(plane.index)
  geometry.setAttribute('position',plane.attributes.position)
  const seeds=[]
  for(let i=0;i<4608;i++)seeds.push(24*rnd()-12,24*rnd()-12,rnd(),rnd())
  geometry.setAttribute('seed',new T.InstancedBufferAttribute(new Float32Array(seeds),4))
  geometry.instanceCount=seeds.length/4
  const drops=new T.Mesh(geometry,new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,
    vertexShader:`
      attribute vec4 seed;
      uniform float clock;
      varying vec2 st;
      varying float alpha;
      void main(){
        st=position.xy*2.;
        float speed=3.7+seed.w*2.4;
        float height=6.*fract(seed.z-speed*clock/6.);
        float floorY=-.83*smoothstep(6.,7.,length(seed.xy));
        vec3 wind=vec3(-.16-.035*sin(clock*1.45+seed.y*.36),1.,.036);
        vec3 p=vec3(seed.x,floorY,seed.y)+wind*height;
        vec3 eye=(viewMatrix*vec4(p,1.)).xyz;
        float depth=-eye.z;
        // Keep near-lens drops out of the portrait. Across the stage, let
        // backlit streaks read behind the cast and reduce the near curtain.
        float farSide=smoothstep(-1.,2.,depth-length(cameraPosition.xz));
        float clearFace=smoothstep(.45,1.2,p.y)*(1.-smoothstep(1.95,2.8,p.y));
        alpha=(.085+.21*seed.w)*smoothstep(1.8,3.7,depth)*(1.-smoothstep(11.,19.,depth));
        alpha*=mix(.38-.31*clearFace,1.,farSide)*smoothstep(.03,.25,height)*(1.-smoothstep(5.,6.,height));
        eye+=mat3(viewMatrix)*wind*(position.y*speed*.025);
        eye.x+=position.x*max(.005,depth*.008/projectionMatrix[1][1]);
        gl_Position=projectionMatrix*vec4(eye,1.);
      }
    `,
    fragmentShader:`
      varying vec2 st;
      varying float alpha;
      void main(){
        float a=(1.-smoothstep(.0,1.,abs(st.x)))*(1.-smoothstep(.18,1.,abs(st.y)));
        gl_FragColor=vec4(.66,.91,1.,a*alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  }))
  drops.frustumCulled=false
  drops.visible=false
  drops.renderOrder=2
  scene.add(drops)
  return drops
}

// Use the actual stone fragments, including tile gaps and bevels. Dark
// soaked pores scatter less light. A shallow film fills depressions, softens
// the scan normals and picks up the sky at grazing angles.
export function wetStone(material,uniforms){
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms)
    shader.vertexShader='varying vec3 stonePos;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      stonePos=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
    `)
    shader.fragmentShader=`
      varying vec3 stonePos;
      uniform sampler2D noiseMap;
      uniform float wetness,clock;
      float ripples(vec2 coord){
        vec2 st=coord*3.4;
        vec3 h=fract(floor(st).xyx*vec3(.1031,.11369,.13787));
        h+=dot(h,h.yzx+19.19);
        vec3 seed=fract((h.xxy+h.yzz)*h.zyx);
        float age=fract(clock*(.65+.46*seed.x)+seed.z);
        float dist=length(fract(st)-.32-.36*seed.xy);
        float width=.017+.46*length(fwidth(st));
        float ring=1.-smoothstep(.0,width,abs(dist-age*.49));
        return ring*(1.-smoothstep(.10,.56,age))*min(1.,.043/width);
      }
    `+shader.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      float pool=0.;
      if(wetness>.5){
        vec2 st=stonePos.xz;
        float field=texture2D(noiseMap,st*.115).r*.74+texture2D(noiseMap,st*.64).r*.26;
        float up=inverseTransformDirection(nonPerturbedNormal,viewMatrix).y;
        pool=smoothstep(.38,.63,field)*smoothstep(.8,.99,up);
        diffuseColor.rgb*=mix(.68,.43,pool);
        roughnessFactor=mix(.57,.30,pool);
        normal=normalize(mix(normal,nonPerturbedNormal,pool*.78));
      }
    `).replace('#include <opaque_fragment>',`
      if(wetness>.5){
        vec3 view=normalize(cameraPosition-stonePos);
        vec3 n=inverseTransformDirection(normal,viewMatrix);
        float edge=pow(1.-clamp(dot(view,n),0.,1.),4.);
        vec3 ray=reflect(-view,n);
        float gap=pow(max(0.,dot(ray,normalize(vec3(-.22,.23,-1.)))),17.);
        vec3 sky=vec3(.23,.35,.42)+vec3(.42,.32,.20)*gap;
        float ring=ripples(stonePos.xz);
        outgoingLight+=sky*pool*(.045+edge*.63+.36*ring);
      }
      #include <opaque_fragment>
    `)
  }
}
