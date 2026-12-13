import {filmWithLook} from '../../renderer/lookdev/index.js'
import {makeCamera} from '../../renderer/viewport.js'
import type {Viewport} from '../../renderer/viewport.js'
import type {View} from '../../sdk/index.js'
import {measureSky} from '../../renderer/lookdev/sky.js'
import {DataTexture} from 'three'
export function isolate(v:Viewport,view:View,seconds:number){
  const f=filmWithLook()
  const s=v.active!
  const u=f.material.uniforms
  u.depthAir.value=true
  u.softPeak.value=true
  u.cloudCover.value=s.site.world.sky.cloud
  u.keyPower.value=s.site.world.sky.sun
  const camera=makeCamera(view)
  const angle=s.scene.backgroundRotation.y
  if(s.scene.background instanceof DataTexture){
    const {azimuth}=measureSky(s.scene.background)
    if(azimuth!==null)s.scene.backgroundRotation.y=s.site.world.sky.azimuth*Math.PI/180-azimuth
  }
  v.cache.clock.value=seconds
  try{
    function compare(){
      f.render(v.gl,s.scene,camera,s.lighting,true)
      return v.canvas.toDataURL().split(',')[1]
    }
    const fixed=compare()
    const original=f.material.fragmentShader
    f.material.fragmentShader=original.replace('if(depthAir && surfaceDepth','if(false && surfaceDepth')
      .replace('offset=depthAir?', 'offset=false?')
    f.material.needsUpdate=true
    const on=compare()
    f.material.fragmentShader=f.material.fragmentShader.replace('c+=glow*','c+=vec3(0.)*')
    f.material.needsUpdate=true
    const off=compare()
    return {on,off,fixed}
  }finally{s.scene.backgroundRotation.y=angle;f.dispose()}
}
