import {readPack,patchDocument,exportCopy,bytesOf,sha} from './pack.mjs'
import {choices,choose,track} from './model.mjs'
import {decodeMesh} from '../../scene/mesh.mjs'
import {director} from '../../scene/director.mjs'
import {recoverOffset} from './contact/model.mjs'
import {selectedLayer,verifiedTrack,verifyArmCache} from './performance/overlay.mjs'
import {embedTrack,splitTrack} from './bundle/archive.mjs'
import {measured,verifyCache as verifyAngle} from './angle/preview.mjs'
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
function encode(bytes){
  let binary=''
  for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384))
  return btoa(binary)
}

export const landingReceipt=(project,frames)=>sha(bytesOf([project,frames]))
export async function savePackage(project,cache){
  const plan=project.native.active??project.native
  const frames=track(project,cache)
  if((plan.landing||cache?.nativeReceipt!=null)&&cache.nativeReceipt!==await landingReceipt(project,frames))
    throw Error('试拍缓存与作品或运动轨道不符，请重新计算')
  const bytes=await exportCopy(decode(project.native.archive),plan,frames)
  if(plan.angle){
    const {evidence,...record}=measured(project.native)
    if(await sha(bytes)!==record.copy||await sha(bytesOf(record))!==evidence)
      throw Error('持物角度或实采记录已改变')
    verifyAngle(project,cache)
  }
  if(plan.performance){
    verifyArmCache(project,cache)
    await verifiedTrack(project,await sha(bytes))
  }
  return bytes
}

export async function saveArmTrack(project,cache){
  return verifiedTrack(project,await sha(await savePackage(project,cache)))
}

export async function saveLinkedPackage(project,cache){
  const copy=await savePackage(project,cache)
  return embedTrack(copy,await verifiedTrack(project,await sha(copy)))
}

// A plain, free-standing GLB can be sampled without an engine. Do not infer
// hand or body poses from the stored prop placement under a live constraint.
async function freeObject(pack,name){
  const {doc,signature,parts}=pack
  const prop=doc.props[0]
  if(doc.props.length!==1||!prop.asset?.startsWith('glb:')||prop.wear?.length||doc.handoffs?.length||
     prop.terrainFollow||prop.physics?.enabled||prop.clothBake?.frames||prop.bake?.poses?.length||
     doc.contacts?.length||doc.actors.length||parts['Credits/ZaojingStage.txt']||doc.duration<2||doc.duration>3000)
    throw Error('这份作品需要对应版本的演员或场景采样。原作品和当前镜头均未改变。')
  const recorded=!!prop.motion?.length
  const {id}=prop
  const layout={format:'cine/scene@1',coordinates:'RH_Y_UP_METRES_XYZW',title:doc.title,
    revision:signature,cast:[],bodies:[],meshes:{},markers:[],events:[],interactions:[],warnings:[]}
  await director(layout,doc,null,async hash=>{
    const file=parts['Models/'+hash+'.glb']
    if(!file||file.length>16*1024**2)throw Error('请检查道具模型及大小')
    const mesh=decodeMesh(file,hash)
    if(mesh.triangles>120000)throw Error('模型超过离线预览的三角面预算')
    for(const p of mesh.primitives){
      p.indices=Array.from(p.indices)
      p.positions=Array.from(p.positions)
    }
    return layout.meshes[hash]=mesh
  })
  const b=layout.bodies[0],shape=b.proxies[0]
  b.material={friction:null,restitution:null,origin:'unspecified'}
  b.surfaces=layout.meshes[b.geometry].primitives.map((p,i)=>({id:id+'/surface/'+i,primitive:i,role:'solid',material:p.material}))
  shape.id=id+'/proxy/0'
  const size=shape.size.map((x,i)=>x*b.scale[i]),offset=shape.local.map((x,i)=>x*b.scale[i])
  if(size.some(v=>!(v>0))||!recorded&&(b.position[1]<=0||Math.max(...b.position.map(Math.abs))>29))
    throw Error('请先把独立道具放到摄影棚地面上方，检查模型尺寸。')
  const mass=prop.physics?.mass>0?prop.physics.mass:1
  const colliders=[{id:'__free_floor__',ground:true,mode:'fixed',position:[0,-.13,0],shape:{type:'box',size:[62,.26,62]}},
    {id,mode:'dynamic',mass,shapes:[{type:'box',size,offset}],friction:.58,restitution:.08}]
  const native={signature,id,kind:'free',samples:[],file:name,archive:encode(pack.bytes),colliders,recorded}
  return {format:'cine/take@1',fps:doc.fps,title:doc.title,frames:Array.from({length:doc.duration},()=>({actors:[]})),
    metadata:{description:recorded?'作品内已有道具运动，按作者关键帧只读回放。':'独立道具 · 地面 Y = 0 米，盒形碰撞，质量 '+mass+' 千克。'},
    native,systems:{scene:{scene:layout}}}
}

export async function fromPackage(bytes,name,library,{landing=false}={}){
  const pkg=await readPack(bytes)
  if(Object.hasOwn(pkg.doc,'cineArm')){
    const {copy,trackHash}=await splitTrack(pkg)
    const base=await fromPackage(copy,name,library,{landing:true})
    const control=choices(base.source).find(c=>c.action==='performance')
    if(!control||selectedLayer(base.source.native).track!==trackHash)
      throw Error('没有与这份手臂轨道一致的实采记录，请保留当前镜头并重新采样。')
    const source=choose(base.source,control)
    await verifiedTrack(source,await sha(copy))
    return {source,validate(cache){
      base.validate(cache)
      verifyArmCache(source,cache)
    }}
  }
  const supported=library.filter(o=>o.native?.signature&&!o.native.active)
  const original=supported.find(o=>o.native.signature===pkg.signature)
  if(original){
    if(await sha(decode(original.native.archive))!==pkg.signature)
      throw Error('镜头库的原作附件不符，请重新采样')
    return {source:original}
  }
  // Only recognize an exported copy after matching every resource, every
  // untouched author field and the trajectory recomputed by the current SDK.
  for(const template of supported){
    const n=template.native
    const obj=pkg.doc.props.find(p=>p.id===n.id||n.fitted&&p.id===n.fitted.outputId)
    if(!obj?.motion?.length)continue
    const base=await readPack(decode(n.archive))
    if(base.signature!==n.signature)throw Error('镜头库的原作附件不符，请重新采样')
    if(base.hashes.size!==pkg.hashes.size||[...base.hashes].some(([path,sum])=>
      path!=='project.director'&&pkg.hashes.get(path)!==sum))continue
    const start=obj.motion[0].frame+1
    const hasKey=e=>pkg.doc.actors.some(a=>a.id===e.actor&&a.poses?.some(p=>p.id===e.key.id))
    const matching=choices(template).filter(c=>c.action==='place'?!!c.fitted===(obj.id!==n.id):
      c.action!=='retake'||n.samples[c.index]?.start===start)
    const corrections=c=>{
      const sample=n.samples?.[c.index]
      return [...sample?.approach??[],...sample?.withdraw??[],...sample?.crossing??[]]
    }
    const control=matching.filter(c=>corrections(c).every(hasKey))
      .sort((a,b)=>corrections(b).length-corrections(a).length)[0]
    if(!control)continue
    const selected=choose(template,{...control,value:n.kind==='contact'?recoverOffset(n,obj):start})
    const alt=choices(selected).find(c=>c.action==='landing')
    const known=alt&&n.landingReviews?.some(r=>r.base===selected.native.review?.copy&&r.sweep.copy===pkg.signature)
    const create=source=>({source,validate(cache){
      if(!same(pkg.doc,patchDocument(base.doc,source.native.active,track(source,cache))))
        throw Error('已另行修改的作品需要重新采样，本次没有替换当前镜头。')
    }})
    if(alt&&(n.angle?.copy===pkg.signature||n.retreat?.copy===pkg.signature)){
      const held=choose(selected,alt)
      const angle=choose(held,{action:'angle',id:n.id})
      const source=n.retreat?.copy===pkg.signature?choose(angle,{action:'retreat',id:n.id}):angle
      const base=create(source)
      return {source,validate(cache){base.validate(cache);verifyAngle(source,cache)}}
    }
    if(alt&&(known||landing))return create(choose(selected,alt))
    const opened=create(selected)
    if(alt)opened.alternate=()=>create(choose(selected,alt))
    return opened
  }
  return {source:await freeObject(pkg,name)}
}
