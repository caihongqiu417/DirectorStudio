import * as T from 'three'
import type {Skill,Point} from '../sdk/model.js'

/** The decal and the kernel share the same radius and center in metres. */
export class Windup {
  private mesh=new T.Mesh(new T.CircleGeometry(1,120),new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    uniforms:{tint:{value:new T.Color()},phase:{value:0},fade:{value:0}},
    vertexShader:`varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 p;uniform vec3 tint;uniform float phase;uniform float fade;
      void main(){
        float r=length(p),angle=(atan(p.y,p.x)+3.141593)/6.283186;
        float rim=smoothstep(.965,.986,r);
        float ticks=step(.96,fract(angle*48.))*smoothstep(.916,.96,r);
        float line=1.-smoothstep(.003,.009,abs(r-.935));
        float wave=1.-smoothstep(.002,.09,abs(r-phase*.96));
        float progress=step(angle,phase)*smoothstep(.93,.95,r);
        float a=.105+.28*rim+.58*progress+.25*line+.32*ticks+.15*wave;
        gl_FragColor=vec4(tint*(.84+1.2*progress+rim),a*fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }))
  constructor(scene:T.Scene){this.mesh.rotation.x=-Math.PI/2;scene.add(this.mesh)}
  update(skill?:Skill,t=0,source?:Point){
    this.mesh.visible=!!(source&&skill?.showRange&&t>=0&&t<skill.release+.09)
    if(!skill||!source||!this.mesh.visible)return
    const center=skill.zone??source
    this.mesh.position.set(center.x,center.y+.024,center.z)
    this.mesh.scale.setScalar(skill.area)
    const u=this.mesh.material.uniforms
    u.tint.value.set(skill.color);u.phase.value=Math.min(1,t/skill.release)
    u.fade.value=1-T.MathUtils.smoothstep(t,skill.release,skill.release+.09)
  }
  dispose(){this.mesh.removeFromParent();this.mesh.geometry.dispose();this.mesh.material.dispose()}
}
