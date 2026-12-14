// This path solves unapproved trials. It does not create a Director document.
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {createTake} from '../../../index.mjs'
import {forViewport} from '../../studio/bake.mjs'
import {loadGuardPair} from '../../grade/pushcapture/index.mjs'
import {mannequin,block,check} from '../terrain/geometry.mjs'
import {bytesOf,sha} from '../pack.mjs'

const root=resolve(process.argv[2]),inputs=resolve(process.argv[3])
const dir=join(root,'project/terrainpreview')
await mkdir(dir,{recursive:true})
const out=await mkdtemp(join(dir,'check-'))
console.log(out)
const pair=await loadGuardPair(root)
const manifest=JSON.parse(await readFile(join(inputs,'manifest.json')))
const report=[]
async function measure(take,digest,mm){
  const {actor,crate}=take.metadata.port.extras
  const source=take.systems.rigid
  const feet=Object.fromEntries(source.proxies.filter(p=>p.actor===actor&&p.joint?.endsWith('Foot')).map(p=>[p.joint,p.shapes]))
  const timeline=createTake(forViewport(take))
  const poses=[],frames=[]
  let dims
  try{
    for(let t=0;t<take.frames.length;t++){
      const row=timeline.at(t)
      check(row.tick===t,'帧序不符')
      frames.push(row.actors.find(a=>a.id===actor).joints)
      const props=row.bodies.find(b=>b.id===crate).proxies
      check(props.length===1&&props[0].kind==='box','需要独立的箱形道具')
      const {size,position,rotation}=props[0]
      dims??=size
      check(JSON.stringify(size)===JSON.stringify(dims),'碰撞尺寸发生变化')
      poses.push({position,rotation})
    }
  }finally{timeline.dispose()}
  const rig=mannequin(frames,take.fps,feet)
  const box=block('Box',dims,[.84,.42,.09])
  const i=report.length
  for(const [name,data] of [['actor',rig.bytes],['box',box]])await writeFile(join(out,i+'-'+name+'.glb'),data,{flag:'wx'})
  const names=rig.names
  report.push({i,actor,crate,mm,digest,names,poses,dims,fps:take.fps,hz:source.hz,duration:frames.length,
    rig:await sha(rig.bytes),box:await sha(box),joints:frames.flatMap(f=>names.flatMap(k=>f[k]))})
}
await measure(pair.after.take,pair.after.digest,pair.proof.offset[0]*1000)
for(const entry of manifest){
  check(entry.signature===pair.before.digest&&Number.isFinite(entry.mm)&&entry.mm>0&&
    entry.file===String(entry.mm)+'/preview.take.json','原件或来源不符')
  const data=await readFile(join(inputs,entry.file))
  const take=JSON.parse(data)
  check(entry.status==='preview'&&take.metadata.sidestep.status==='preview'&&await sha(data)===entry.candidate,'候选发生变化')
  check(take.fps===pair.before.take.fps&&take.frames.length===pair.before.take.frames.length&&
    take.systems.rigid.hz===pair.before.take.systems.rigid.hz,'时间基准改变')
  for(const [t,frame] of take.frames.entries()){
    const pelvis=r=>r.actors.find(a=>a.id===pair.proof.id).joints.Pelvis
    const before=pelvis(pair.before.take.frames[t]),after=pelvis(frame)
    check(Math.abs((after[0]-before[0])*1000-entry.mm)<1e-5&&Math.abs(after[2]-before[2])<1e-7,'实际位移不符')
  }
  await measure(take,entry.candidate,entry.mm)
}
await writeFile(join(out,'poses.json'),bytesOf(report),{flag:'wx'})
