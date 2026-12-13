import { readFile } from 'node:fs/promises'
import { check } from './space.mjs'
import { sceneJSON } from './replay.mjs'

// One portable offline page, no model fetch, renderer service or GPU context.
export async function previewHTML(scene,bodyId,frames,layer) {
  const body=scene.bodies.find(b=>b.id===bodyId)
  const mesh=scene.meshes[body?.geometry]
  check(mesh && body.anchors.length && frames.length,'Choose a mesh with anchors and sampled frames')
  const poses=frames.map(frame=>{
    const b=frame.bodies.find(b=>b.id===bodyId)
    return {tick:frame.tick,position:b.position,rotation:b.rotation,scale:b.scale,source:b.poseSource}
  })
  const data={title:scene.title,fps:scene.fps,body:bodyId,hash:body.geometry,poses,anchors:body.anchors,
    mesh,layer,interactions:scene.interactions.filter(c=>c.body===bodyId)}
  const html=await readFile(new URL('preview.html',import.meta.url),'utf8')
  return html.replace('/*PAYLOAD*/',()=>sceneJSON(data).replaceAll('<','\\u003c'))
}
