import { check, hostPose } from './space.mjs'
import { sampleScene, makeLayer } from './index.mjs'

export function sceneJSON(scene) {
  return JSON.stringify(scene,(_,v)=>ArrayBuffer.isView(v)?Array.from(v):v)
}

export function* replay(scene,{start=0,end=scene.duration??1,layer=makeLayer(scene),host,liveAt}={}) {
  check(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start>=0 && end>start,'Invalid playback range')
  yield {format:'cine/replay@1',source:scene.source,revision:scene.revision,layer,fps:scene.fps,start,end,
    coordinates:scene.coordinates,host:host??null}
  for (let tick=start;tick<end;tick++) {
    const frame=sampleScene(scene,tick,layer,liveAt?.(tick))
    if (host) frame.hostBodies=frame.bodies.map(b=>({id:b.id,...hostPose(host,b,true)}))
    yield frame
  }
}
