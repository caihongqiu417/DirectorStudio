// Node host adapter for a read-only Unity capture. The UI bundle contains
// the sampled transforms only, never paths to executable code or user folders.
import {readFile} from 'node:fs/promises'
import {basename} from 'node:path'
import {scene} from '../../index.mjs'
import {readPack} from './pack.mjs'
import {choices} from './model.mjs'

const point=p=>[-p.x,p.y,p.z]
const quaternion=q=>[q.x,-q.y,-q.z,q.w]
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
function decode(series,doc,prop){
  check(series.prop===prop.id&&series.duration===doc.duration&&series.fps===doc.fps&&
    series.forward.length===doc.duration,'工程帧率、目标或时长不匹配')
  return series.forward.map((pose,tick)=>{
    check(pose.tick===tick,'缺帧或重复采样')
    const actors=new Map()
    for(const h of pose.hands){
      if(!actors.has(h.actor))actors.set(h.actor,{id:h.actor,hands:{}})
      actors.get(h.actor).hands[h.hand.toLowerCase()]={palm:point(h.palm),wrist:point(h.wrist),rotation:quaternion(h.rotation)}
    }
    return {actors:[...actors.values()],bodies:[{id:prop.id,position:point(pose.position),rotation:quaternion(pose.rotation)}]}
  })
}

export async function prepare(path,baseline,alternates=[],options={}){
  const bytes=await readFile(path)
  const {doc,signature}=await readPack(bytes)
  const layout=JSON.parse(scene.sceneJSON(await scene.loadScene(path)))
  const id=baseline.prop
  const prop=doc.props.find(p=>p.id===id)
  check(prop?.asset?.startsWith('glb:')&&!prop.physics?.enabled&&!prop.terrainFollow&&!prop.motion?.length&&
    !prop.bake?.poses?.length&&!prop.clothBake?.frames,'需要独立的静态 GLB 道具或手持轨')
  const wear=prop.wear?.[0],cue=doc.handoffs?.find(c=>c.prop===id)
  check(!(cue&&wear)&&!(prop.wear?.length>1)&&!(doc.handoffs?.filter(c=>c.prop===id).length>1),'持有关系不唯一')
  const kind=cue?'handoff':wear?'wear':'free'
  const frames=decode(baseline,doc,prop)
  const samples=alternates.map(candidate=>{
    check(cue&&candidate.miss&&candidate.cue===cue.id&&candidate.frame===cue.frame&&
      candidate.carryEnd===candidate.frame+candidate.retreat+1,'交接采样不对应当前工程')
    const origin=point(baseline.receiverPosition)
    const offset=point(candidate.receiverPosition).map((x,i)=>Math.round((x-origin[i])*1e6)/1e6)
    const retake={offset,origin,start:candidate.carryEnd,retreat:candidate.retreat,frames:decode(candidate,doc,prop)}
    const ease=options.ease
    if(ease?.key.start===candidate.carryEnd){
      const {capture,key}=ease
      check(capture.cue===cue.id&&capture.giver===cue.giver&&capture.release===candidate.carryEnd&&
        capture.giverHand===cue.giverHand,'缓出姿势与交接轨不符')
      const corrected=decode(capture,doc,prop)
      for(const [i,f] of retake.frames.entries()){
        if(i<candidate.carryEnd)check(JSON.stringify(f)===JSON.stringify(corrected[i]),'缓出影响了松手前的姿态')
        else{
          for(const a of f.actors)for(const [side,hand] of Object.entries(a.hands)){
            const sample=corrected[i].actors.find(o=>o.id===a.id)?.hands[side]
            if(a.id===cue.giver&&side===cue.giverHand.toLowerCase()&&i<key.start+key.hold+key.fadeOut)
              a.hands[side]=sample
            else check(JSON.stringify(hand)===JSON.stringify(sample),'缓出影响了其他手或未改动时段')
          }
        }
      }
      retake.pose=key
    }
    return retake
  })
  check(!cue||samples.length,'需提供退手后的实测动作')
  const item=scene.rigidInputs(scene.sampleScene(layout)).bodies.find(o=>o.id===id)
  check(item?.shapes?.length,'缺少道具包围盒')
  const floorY=options.floorY??0,mass=options.mass??prop.physics?.mass??1
  check(Number.isFinite(floorY)&&Number.isFinite(mass)&&mass>0,'请检查地面高度和质量')
  const floor={id:'__studio_floor__',mode:'fixed',position:[0,floorY-.13,0],ground:true,
    shape:{type:'box',size:[62,.26,62]}}
  check(!doc.props.some(p=>p.id===floor.id),'地面编号冲突')
  const body={id,mode:'dynamic',mass,shapes:item.shapes,friction:.58,restitution:.08}
  const native={id,kind,signature,link:cue?.id??wear?.id,wear:wear?{start:wear.start,end:wear.end}:null,
    samples,colliders:[floor,body],file:basename(path),archive:bytes.toString('base64')}
  const source={format:'cine/take@1',title:doc.title,fps:doc.fps,interval:12,frames,native,
    systems:{scene:{scene:layout,liveIds:[id]}},metadata:{
      description:'导演作品 · 播放器实采手掌与道具。落地按 '+mass+' 千克盒体、地面 Y = '+floorY+' 米试算，另存为新作品包。'}}
  check(choices(source).length,'没有可用的调整项')
  return source
}
