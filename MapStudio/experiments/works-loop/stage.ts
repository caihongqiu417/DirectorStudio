import * as T from 'three'
import {buildView,Cache,type SceneView} from '../../renderer/set.js'
import {Film} from '../../renderer/light.js'
import {compile} from '../../sdk/compiler.js'
import type {World,View} from '../../sdk/model.js'
import {shipment,type Route,type Rules} from './flow.js'
import type {Kit} from './kit.js'
import {unit} from './author.js'

export class Stage{
  gl:T.WebGLRenderer
  camera=new T.PerspectiveCamera(40,16/9,.09,1200)
  film=new Film()
  cache=new Cache()
  active?:SceneView
  private moving=new T.Scene()
  private boxes:T.Group[]=[]
  private plane=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    depthTest:false,depthWrite:true,uniforms:{colorFrame:{value:null},depthFrame:{value:null}},
    vertexShader:'varying vec2 at; void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:'varying vec2 at;uniform sampler2D colorFrame; uniform sampler2D depthFrame;void main(){gl_FragColor=texture2D(colorFrame,at);gl_FragDepth=texture2D(depthFrame,at).r;}'
  }))
  private backdrop?:T.FramebufferTexture
  constructor(canvas:HTMLCanvasElement,readonly kit:Kit){
    const gl=this.gl=new T.WebGLRenderer({canvas,preserveDrawingBuffer:true,antialias:true})
    gl.shadowMap.enabled=true;gl.shadowMap.type=T.PCFShadowMap
    gl.toneMapping=T.ACESFilmicToneMapping
    this.plane.frustumCulled=false;this.plane.renderOrder=-1000
    this.plane.material.depthTest=true;this.plane.material.depthFunc=T.AlwaysDepth
  }
  async show(world:World,media:Map<string,Blob>,view:View,width:number,trial=false,clay=false){
    const gl=this.gl
    this.active?.dispose()
    this.active=undefined
    const site=compile(world)
    if(trial)site.objects.splice(0,site.objects.length,...site.objects.filter(n=>n.group!=='在途物料'))
    const frame=this.active=await buildView(site,this.cache,media,!world.nodes.length)
    if(width<1400)frame.lighting.sun.shadow.mapSize.set(1536,1536)
    gl.setSize(width,Math.round(width*9/16),false)
    this.film.target.samples=width<1400?0:4
    frame.setPass(clay?'block':'beauty')
    this.shoot(view,clay)
    if(trial){
      // A fixed shot permits a colour + depth cache. Draw the actual moving
      // GLB instances against this depth buffer. No 2D position interpolation.
      this.backdrop?.dispose()
      this.backdrop=new T.FramebufferTexture(gl.domElement.width,gl.domElement.height)
      gl.copyFramebufferToTexture(this.backdrop)
      this.plane.material.uniforms.colorFrame.value=this.backdrop
      this.plane.material.uniforms.depthFrame.value=this.film.target.depthTexture
      this.moving.clear();this.boxes=[]
      this.moving.environment=frame.scene.environment
      this.moving.environmentIntensity=frame.scene.environmentIntensity
      const sun=frame.lighting.sun.clone()
      sun.castShadow=false
      this.moving.add(sun,frame.lighting.fill.clone(),this.plane)
    }
    return frame
  }
  shoot(view:View,clay=false){
    const camera=this.camera,frame=this.active!
    camera.position.fromArray(view.eye);camera.lookAt(...view.target);camera.fov=view.fov
    camera.updateProjectionMatrix();camera.updateMatrixWorld()
    frame.setPass(clay?'block':'beauty')
    this.film.render(this.gl,frame.scene,camera,frame.lighting,!clay)
  }
  frame(line:Route,rules:Rules,seconds:number,count:number){
    const result=shipment(line,rules,seconds,count)
    for(const b of this.boxes)if(b)b.visible=false
    for(const p of result.items){
      if(!this.boxes[p.index]){
        const b=this.kit.get('parcel')!.mesh.clone()
        this.boxes[p.index]=b;this.moving.add(b)
      }
      const m=this.boxes[p.index]
      m.visible=true
      m.position.fromArray(p.at);m.rotation.set(unit(p.pitch),unit(p.yaw),0,'YXZ')
    }
    this.gl.render(this.moving,this.camera)
    return result
  }
}
