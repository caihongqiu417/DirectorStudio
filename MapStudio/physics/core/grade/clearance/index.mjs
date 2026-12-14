import {signature} from '../portguard/index.mjs'
import {fitBed} from '../live/index.mjs'
import {projectFloor} from '../recheck/fit/case.mjs'
import {extendToe} from './sole.mjs'
export {signature}

const check=(value,msg)=>{if(!value)throw Error(msg)}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const volume=tiles=>tiles.reduce((s,p)=>s+p.size[0]*p.size[1]*p.size[2],0)

// Re-fit the entire original patch against its source triangles. This is
// a collision-only approximation. Authored surfaces and props do not move.
function refit(project,cell){
  check(Number.isFinite(cell)&&cell>0,'请给出正的地面采样间距，单位米')
  const grade=project.metadata.grade
  const {bedId,fit,sourceFloor:floor}=grade
  const {rigid,scene:host}=project.systems
  const body=rigid.bodies.find(b=>b.id===bedId),mesh=host.scene.bodies.find(b=>b.id===bedId)
  const prev=body?.shapes
  check(body?.mode==='static'&&mesh?.collision==='floor'&&!mesh.track&&
    [body,mesh].every(b=>same(b.position,[0,0,0])&&same(b.rotation,[0,0,0,1]))&&same(mesh.scale,[1,1,1]),
    '仅支持世界坐标静态地面')
  check(prev?.length===fit?.nx*fit?.nz&&prev.length===mesh.proxies?.length&&
    prev.every((p,i)=>p.type==='box'&&p.ground&&mesh.proxies[i].origin==='sampled-slope'&&
      same(p.offset,mesh.proxies[i].position)&&same(p.size,mesh.proxies[i].size)&&same(p.rotation,mesh.proxies[i].rotation))&&
    !host.layer.edits.some(e=>e.id===bedId&&e.proxies),'请保留已有的自定义地面碰撞，不要覆盖')
  const next=fitBed({body:bedId,bounds:fit.bounds,thickness:fit.thickness,floor,cell,sample:projectFloor(project)})
  const result={before:fit,after:next.fit,oldVolume:volume(prev),newVolume:volume(next.shapes)}
  body.shapes=next.shapes
  mesh.proxies=next.shapes.map(({size,offset,rotation},i)=>({kind:'box',origin:'sampled-slope',
    id:bedId+'/grade/'+i,size,position:offset,rotation,ground:true}))
  host.scene.revision=JSON.stringify([host.scene.revision,bedId,next.fit])
  host.layer.base=host.scene.revision
  grade.fit=next.fit
  return result
}

export async function clearance(source,{signature:expected,id,footRate,cell,toeMM}){
  const project=structuredClone(source)
  check(expected&&await signature(project)===expected,'输入摘要不符')
  check(project.format==='cine/take@1'&&id&&project.metadata?.grade?.id===id&&!project.metadata.clearance,
    '需要单人贴坡的原始工程')
  const diagnostic={source:expected,id}
  check(footRate!==undefined||cell!==undefined||toeMM!==undefined,'缺少试算参数')
  if(footRate!==undefined||toeMM!==undefined){
    const shoes=project.systems.rigid.proxies.filter(p=>p.actor===id&&/^(Left|Right)Foot$/.test(p.joint))
    check(shoes.length===2&&new Set(shoes.map(p=>p.joint)).size===2&&shoes.every(p=>
      !p.end&&p.shapes?.length>=2&&p.shapes.every(s=>s.type==='sphere'&&s.radius>0)),'须先完成双脚复合球绑定')
    diagnostic.before=shoes.map(p=>p.recoveryRate??9)
    if(footRate!==undefined){
      check(Number.isFinite(footRate)&&footRate>0&&footRate<=2000,'请检查恢复率，单位每秒')
      diagnostic.footRate=footRate
      for(const p of shoes)p.recoveryRate=footRate
    }
    if(toeMM!==undefined)diagnostic.shoes=shoes.map(p=>extendToe(p,toeMM))
  }
  if(cell!==undefined)diagnostic.bed=refit(project,cell)
  project.metadata.clearance=diagnostic
  check(expected===await signature(source),'输入已改动')
  return {project,diagnostic,previewOnly:true}
}
