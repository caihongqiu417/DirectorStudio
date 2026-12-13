import * as T from 'three'
import {compile,type World} from '../sdk/index.js'
import type {Media} from './library.js'
import {buildView} from './set.js'
import {photograph} from './thumbnail.js'
import type {Viewport} from './viewport.js'

/** Photograph the isolated card in both directions. The source viewport
 * stays live, with its own camera, lights, selection and version intact. */
export async function setPhotos(view:Viewport,world:World,media:Media){
  const shot=await buildView(compile(world),view.cache,media,true)
  const target=new T.WebGLRenderTarget(600,400,{samples:4,colorSpace:T.SRGBColorSpace})
  try{
    const {scene,boxes,land}=shot
    scene.background=null
    land.mesh.visible=false
    shot.lighting.sun.castShadow=false
    const all=new T.Box3()
    for(const box of boxes.values())all.union(box)
    if(all.isEmpty())throw Error('没有能看见的物件。')
    const center=all.getCenter(new T.Vector3())
    const size=all.getSize(new T.Vector3()).length()
    const aspect=target.width/target.height
    return [1,-1].map(sign=>{
      const camera=new T.OrthographicCamera(-1,1,1,-1,.001,4*size)
      camera.position.copy(center).addScaledVector(new T.Vector3(sign*.54,.68,sign).normalize(),2*size)
      camera.lookAt(center)
      camera.updateMatrixWorld()
      const screen=new T.Box3()
      for(const box of boxes.values())screen.union(box.clone().applyMatrix4(camera.matrixWorldInverse))
      const c=screen.getCenter(new T.Vector3()),s=screen.getSize(new T.Vector3())
      const h=Math.max(s.y,s.x/aspect)*.56
      camera.left=c.x-h*aspect;camera.right=c.x+h*aspect
      camera.top=c.y+h;camera.bottom=c.y-h
      camera.updateProjectionMatrix()
      return photograph(view.gl,target,scene,camera).toDataURL('image/webp',.92)
    })
  }finally{target.dispose();shot.dispose()}
}
