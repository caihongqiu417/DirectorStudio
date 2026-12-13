import * as T from 'three'

/** Keep an immutable linear HDR image and the opaque depth from one camera.
 * A regular draw writes both into the screen framebuffer on each new frame.
 * A browser may discard its backbuffer immediately after presenting it. */
function makeBuffers(){
  const depth=new T.DepthTexture(1,1,T.UnsignedIntType)
  const target=new T.WebGLRenderTarget(1,1,{depthTexture:depth,type:T.HalfFloatType,
    minFilter:T.NearestFilter,magFilter:T.NearestFilter})
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3))
  const material=new T.ShaderMaterial({
    uniforms:{surface:{value:target.texture},depth:{value:depth}},
    depthTest:true,depthWrite:true,depthFunc:T.AlwaysDepth,blending:T.NoBlending,
    vertexShader:`varying vec2 at;
      void main(){at=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`uniform sampler2D surface,depth;varying vec2 at;
      void main(){
        gl_FragDepth=texture2D(depth,at).x;
        gl_FragColor=vec4(texture2D(surface,at).rgb,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const triangle=new T.Mesh(geometry,material),camera=new T.Camera()
  triangle.frustumCulled=false
  const restore=(renderer:T.WebGLRenderer)=>renderer.render(triangle,camera)
  function dispose(){target.dispose();geometry.dispose();material.dispose()}
  return {target,restore,dispose}
}

const opaqueLayer=1,movingLayer=2

/** Keep the normal render pass on layer zero available at all times.
 * Blended surfaces draw together with the character in normal sorted order
 * so glass or a translucent wall can appear both in front and behind it. */
function assignLayers(scene:T.Scene,actor:T.Object3D,contact:T.Mesh){
  let requiresFull=false
  scene.traverse(o=>{
    o.layers.enable(opaqueLayer);o.layers.disable(movingLayer)
    if(o instanceof T.Light)o.layers.enable(movingLayer)
    if(o instanceof T.Mesh||o instanceof T.Line||o instanceof T.Sprite){
      const materials=Array.isArray(o.material)?o.material:[o.material]
      const refracts=materials.some(m=>m instanceof T.MeshPhysicalMaterial&&m.transmission>0)
      if(refracts||materials.some(m=>m.transparent||!m.toneMapped)){
        o.layers.disable(opaqueLayer);o.layers.enable(movingLayer)
        // Refraction reads the scene behind the object. Blended shadow
        // casters also participate in the light camera's render list.
        if(refracts||o.castShadow)requiresFull=true
      }
    }
  })
  actor.traverse(o=>{
    o.layers.disable(opaqueLayer);o.layers.enable(movingLayer)
    if(o instanceof T.Mesh)o.receiveShadow=true
  })
  contact.layers.disable(opaqueLayer);contact.layers.enable(movingLayer)
  return requiresFull
}

export function contactShadow(){
  const m=new T.ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,
    vertexShader:'varying vec2 p;void main(){p=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 p;void main(){float a=max(0.,1.-dot(p,p));gl_FragColor=vec4(0.,0.,0.,.32*a*a);}',
  })
  const mesh=new T.Mesh(new T.PlaneGeometry(.93,1.04),m)
  mesh.rotation.x=-Math.PI/2
  mesh.raycast=()=>{}
  return mesh
}

/** Reflections can need the character in a second camera. Those views use a
 * normal full render. The scene clock also forms part of the capture key. */
export function makeSceneCache(renderer:T.WebGLRenderer,canvas:HTMLCanvasElement,actor:T.Object3D,contact:T.Mesh){
  const buffers=makeBuffers()
  const supported=renderer.extensions.has('EXT_color_buffer_float')
  const comparison=new URLSearchParams(location.search).get('sceneCache')!=='on'
  const cameraMatrix=new T.Matrix4(),frustum=new T.Frustum()
  let previous:T.Scene|undefined,clean=false,rebuilds=0,frames=0,exposure=0,time=0
  let classified:T.Scene|undefined,complexMaterial=false
  let previousWidth=0,previousHeight=0
  function invalidate(){clean=false;classified=undefined}
  function render(scene:T.Scene,camera:T.Camera,projection:T.Matrix4,waters:T.Mesh[],clock:number){
    frustum.setFromProjectionMatrix(projection)
    if(classified!==scene){
      complexMaterial=assignLayers(scene,actor,contact);classified=scene
    }
    const fullReason=comparison?'comparison':complexMaterial?'material':
      waters.some(w=>w.visible&&frustum.intersectsObject(w))?'reflection':!supported?'buffer':''
    if(fullReason){
      renderer.shadowMap.autoUpdate=true
      canvas.dataset.renderPath='full';canvas.dataset.fullReason=fullReason
      renderer.render(scene,camera);clean=false
      return
    }
    renderer.shadowMap.autoUpdate=false
    const mask=camera.layers.mask,background=scene.background
    const width=canvas.width,height=canvas.height
    try{
      if(!clean||previous!==scene||!cameraMatrix.equals(projection)||exposure!==renderer.toneMappingExposure||
        previousWidth!==width||previousHeight!==height||time!==clock){
        const visible=actor.visible
        actor.visible=false
        try{
          camera.layers.set(opaqueLayer)
          renderer.shadowMap.needsUpdate=true
          buffers.target.setSize(width,height)
          renderer.setRenderTarget(buffers.target)
          renderer.render(scene,camera)
        }finally{
          renderer.setRenderTarget(null);actor.visible=visible
        }
        previous=scene;cameraMatrix.copy(projection);exposure=renderer.toneMappingExposure
        previousWidth=width;previousHeight=height;time=clock;clean=true
        canvas.dataset.staticBuilds=String(++rebuilds)
      }
      buffers.restore(renderer)
      scene.background=null;camera.layers.set(movingLayer)
      renderer.autoClear=false
      renderer.render(scene,camera)
      canvas.dataset.renderPath='cached';delete canvas.dataset.fullReason
      canvas.dataset.actorFrames=String(++frames)
    }finally{
      scene.background=background;camera.layers.mask=mask;renderer.autoClear=true
    }
  }
  return {render,invalidate,dispose:buffers.dispose}
}
