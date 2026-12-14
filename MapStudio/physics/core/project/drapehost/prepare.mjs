import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join,basename} from 'node:path'
import assert from 'node:assert/strict'
import {createTake} from '../../../index.mjs'
import {forViewport} from '../../studio/bake.mjs'
import {bytesOf,sha} from '../pack.mjs'
import {exportScene} from '../terrain/scene.mjs'
import {loadStudy} from '../../grade/drape/load.mjs'
import {digest} from '../../grade/drape/index.mjs'
const [home,...args]=process.argv.slice(2)
assert(args.pop()==='--simulate-confirm'&&args.length>=2&&args.length%2===0,'仅供独立播放器模拟确认')
const area=join(home,'project/drapehost')
await mkdir(area,{recursive:true})
const out=await mkdtemp(join(area,'build-'))
const copies=await mkdtemp(join(home,'grade/drape/rehearsal-'))
console.log(out,copies)
const manifest=[]
for(let i=0;args.length;i++){
  const {session,source,file,bundle,study,audit}=await loadStudy(home,...args.splice(0,2))
  const change=async()=>session.confirm(session.project,{...session.preview(),confirm:true})
  const edited=await change()
  const copy='grade/drape/'+basename(copies)+'/'+i+'.take.json'
  await writeFile(join(home,copy),JSON.stringify(edited),{flag:'wx'})
  assert.deepEqual(await change(),source)
  assert.deepEqual(await change(),edited)
  const {geometry,extras}=source.metadata.port
  const {actor,crate,gate}=extras
  const props=[...geometry.map(p=>p.id),...extras.trial.filter(id=>source.systems.scene.scene.bodies.some(b=>b.id===id))]
  const centre=source.frames[Math.floor(source.frames.length/2)].actors.find(a=>a.id===actor).joints.Pelvis
  for(const [mode,part,expected] of [['before',file,bundle.stamp],['after',copy,bundle.version.token]]){
    const label=i+'-'+mode,bytes=await readFile(join(home,part))
    const project=JSON.parse(bytes)
    assert.equal(await digest(project),expected)
    assert.equal(await sha(bytes),expected)
    const {plan,archive,panels}=await exportScene(project,{actor,props,centre,labels:project.metadata.labels,
      shoeProxies:source.systems.rigid.proxies,version:'独立试拍 · '+(mode==='before'?'挂布原位':'移动挂点并校准'),
      colors:{[crate]:[.84,.42,.09],[gate]:[.22,.48,.41]}},take=>createTake(forViewport(take)))
    const input=bytesOf(plan)
    const data=Buffer.concat(panels.map(p=>Buffer.from(new Float32Array(p.frames.flat()).buffer)))
    for(const [ext,b] of [['.plan.json',input],['.surface.bin',data],['.directorpack',archive]])
      await writeFile(join(out,label+ext),b,{flag:'wx'})
    const item=bundle.request.item
    assert(plan.panels.some(p=>p.kind==='cloth'&&p.id===item))
    manifest.push({study,audit,label,file:part,item,digest:expected,binary:bundle.binary,delta:bundle.version.delta,
      proof:(mode==='after'?bundle.version.proof:undefined),plan:await sha(input),
      surface:await sha(data),pack:await sha(archive)})
    console.log(label,plan.duration,plan.panels.length,archive.length,data.length)
  }
}
await writeFile(join(out,'report.json'),JSON.stringify(manifest,null,2),{flag:'wx'})
