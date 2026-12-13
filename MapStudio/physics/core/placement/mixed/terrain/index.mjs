import {sampleScene,surfaceQuery} from '../../../../scene/index.mjs'

// Freeze one read-only scene sample. On a moving floor pass the updated
// sample to a new sampler. Never substitute an anonymous Y plane for a miss.
export function createFloorSampler(scene,{frame=sampleScene(scene),ids,up=.35,down=.65,query=surfaceQuery}={}){
  if(scene.coordinates!=='RH_Y_UP_METRES_XYZW'||![up,down].every(n=>Number.isFinite(n)&&n>0))
    throw Error('需要 Y 向上的右手系米制场景和正的查询距离')
  const candidates=frame.bodies.filter(b=>b.collision==='floor'&&(!ids||ids.includes(b.id)))
  const unknown=frame.channels?.scene?.revision!==scene.revision||
    ids?.some(id=>!candidates.some(b=>b.id===id))||
    candidates.some(b=>!b.geometry||scene.meshes?.[b.geometry]?.hash!==b.geometry||
      !scene.bodies.some(s=>s.id===b.id&&s.geometry===b.geometry))
  const miss=reason=>({valid:false,reason})
  return function sample(point){
    if(!Array.isArray(point)||point.length!==3||!point.every(Number.isFinite))return miss('missing-point')
    if(unknown)return miss('unknown-identity')
    const [x,y,z]=point
    const ray={point:[x,y+up,z],direction:[0,-1,0],maxDistance:up+down}
    const hits=[]
    for(const body of candidates){
      const hit=query(scene,body,ray)
      if(!hit)continue
      const surface=body.surfaces[hit.primitive]
      if(!surface?.id||surface.role!=='floor'||surface.primitive!==hit.primitive)return miss('unknown-identity')
      hits.push({...hit,surface:surface.id})
    }
    hits.sort((a,b)=>a.distance-b.distance)
    const nearest=hits[0]
    if(!nearest)return miss('no-floor')
    if(hits[1]&&hits[1].distance-nearest.distance<1e-5)return miss('ambiguous-floor')
    if(!(nearest.normal[1]>0))return miss('non-upward')
    return {valid:true,unit:'m',...nearest,gapY:y-nearest.point[1]}
  }
}
