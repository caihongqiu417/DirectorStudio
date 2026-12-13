import * as T from 'three'
import {court} from './court.js'
import {valley} from './valley.js'
import {garden} from './garden.js'
import {balustrade} from './balustrade.js'

/** Host owns the renderer, actors and project. Time is absolute, in seconds. */
export function createStage(scene:T.Scene) {
  const root=new T.Group()
  root.name='栖霞台'
  const saved={fog:scene.fog,background:scene.background}
  const fog=new T.Fog(0x6c929a,32,75),background=new T.Color(0xacc6bf)
  const sun=new T.DirectionalLight(0xffe3b5,3.3)
  sun.position.set(-8,12,6)
  sun.castShadow=true
  sun.shadow.mapSize.set(2048,2048)
  Object.assign(sun.shadow.camera,{left:-10,right:10,bottom:-10,top:10,near:.5,far:34})
  sun.shadow.camera.updateProjectionMatrix()
  Object.assign(sun.shadow,{bias:-.00013,normalBias:.012,radius:2})
  const edge=new T.DirectionalLight(0x94ddff,3.2)
  edge.position.set(3,1,-7)
  const bounce=new T.DirectionalLight(0xffecd8,2.14)
  bounce.position.set(6,1.2,5)
  const ambient=new T.HemisphereLight(0xdaf0ff,0xb3a3be,1.56)
  const foliage=garden()
  root.add(sun,edge,bounce,ambient,court(),valley(),foliage.group,balustrade())
  scene.add(root)
  scene.fog=fog
  scene.background=background
  let disposed=false
  function update(time:number) { if(!disposed)foliage.update(time) }
  function dispose() {
    if(disposed)return
    disposed=true
    root.removeFromParent()
    if(scene.fog===fog)scene.fog=saved.fog
    if(scene.background===background)scene.background=saved.background
    root.traverse(o=>{
      if(o instanceof T.Mesh||o instanceof T.Points) {
        o.geometry.dispose()
        o.material.dispose()
      }
    })
    sun.dispose()
  }
  return {update,sample:update,dispose}
}
