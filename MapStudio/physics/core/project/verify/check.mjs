import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join,resolve,relative,dirname,basename,isAbsolute} from 'node:path'
import {homedir} from 'node:os'
import {build,hash,repo,json} from './cpu.mjs'
import {delta,maxima,checkDocument} from './compare.mjs'
import {loadScene,sampleScene} from '../../../scene/index.mjs'

if(!process.argv[2])throw Error('node check.mjs <副本目录> [新报告目录名]')
const dir=resolve(process.argv[2]),root=resolve(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project/verify')
await mkdir(root,{recursive:true})
const out=process.argv[3]?resolve(root,process.argv[3]):await mkdtemp(join(root,'read-'))
const child=relative(root,out)
assert(child&&!child.startsWith('..')&&!isAbsolute(child))
if(process.argv[3])await mkdir(out)
console.log(out)
const originals=['Verification/PropRecast/罗盘·双人交接.directorpack','Verification/PropRecast/青釉杯·双人交接.directorpack',
  'Guide/练习作品/自选握点·青釉杯.directorpack']
const cases=existsSync(join(dir,'inputs.json'))?await json(join(dir,'inputs.json')):
  originals.map((f,index)=>({index,original:join(repo,'Tools',f),actorOffset:[0,0,.2]}))
const cpu=await build(out)
const save=(name,d)=>writeFile(join(out,name+'.json'),JSON.stringify(d,null,2))
const report={input:dir,out,sdk:cpu.sdk,runtimeSha256:cpu.files,items:[],limits:{mm:.001,degrees:.0001,scale:.000001},
  scope:'用实际解包和运动采样代码检查工程。交接或穿戴控制期间仅比较基础轨与有效区间。未执行播放器、角色骨架、IK、最终蒙皮和材质渲染。'}
async function open(path,name){
  const sha256=hash(await readFile(path))
  const decoded=await cpu.read(path,name)
  const doc=await json(decoded.file),base=dirname(decoded.file)
  const manifest=(await readFile(join(base,'package.sha256'),'utf8')).trimEnd().split(/\r?\n/)
  const attached={}
  for(const line of manifest){
    const key=line.slice(66)
    if(key==='project.director')continue
    const digest=hash(await readFile(join(base,key)))
    assert.equal(digest,line.slice(0,64))
    if(/^(Models|Motions|FaceCapture|Environments)\//.test(key))assert.equal(basename(key).split('.')[0],digest)
    attached[key]=digest
  }
  for(const p of doc.props)if(p.asset?.startsWith('glb:'))assert(attached['Models/'+p.asset.slice(4)+'.glb'])
  for(const m of doc.importedMotions??[])if(m.asset?.startsWith('bvh:'))assert(attached['Motions/'+m.asset.slice(4)+'.bvh'])
  const scene=await loadScene(path)
  assert.equal(scene.duration,decoded.duration)
  assert.equal(scene.fps,decoded.fps)
  assert.equal(scene.bodies.length,doc.props.length)
  const frames=Array.from({length:scene.duration},(_,i)=>sampleScene(scene,i))
  assert.equal(decoded.rows.length,frames.length*scene.bodies.length)
  const rows=decoded.rows.map(c=>{
    const b=frames[c.tick].bodies.find(p=>p.id===c.id)
    assert(b)
    const {position,rotation,scale}=b
    return {id:c.id,tick:c.tick,cpu:c,scene:{position,rotation,scale},...delta(c,b)}
  })
  for(let t=frames.length-1;t>=0;t--)assert.deepEqual(sampleScene(scene,t),frames[t])
  assert.equal(sha256,hash(await readFile(path)))
  return {path,sha256,doc,scene,attached,rows}
}
for(const {index,original,actorOffset} of cases){
  assert(Number.isInteger(index))
  const item={index}
  try{
    const a=await open(resolve(dir,original),index+'-original')
    const b=await open(join(dir,index+'.directorpack'),index+'-modified')
    assert.deepEqual(b.attached,a.attached)
    assert.deepEqual(b.scene.meshes,a.scene.meshes)
    const expected=await json(join(dir,index+'.frames.json'))
    const poseFile=join(dir,index+'.pose.json')
    const poseKey=existsSync(poseFile)?await json(poseFile):undefined
    if(poseKey!==undefined)item.poseSha=hash(await readFile(poseFile))
    const plan=checkDocument(a.doc,b.doc,expected,actorOffset,poseKey)
    for(const init of a.scene.cast){
      const now=b.scene.cast.find(x=>x.id===init.id)
      const shift=plan.receiver===init.id?actorOffset:[0,0,0]
      assert(now&&now.initial.every((x,i)=>Math.abs(x-init.initial[i]-shift[i])<1e-7))
    }
    const {id,start,control}=plan
    const measured=[],base=[],other=[]
    for(const [n,row] of b.rows.entries()){
      const orig=a.rows[n]
      assert(orig.id===row.id&&orig.tick===row.tick)
      if(row.id===id&&row.tick>=start){
        const c=row.cpu
        assert(!c.baked&&!c.terrainFollow&&!c.wear&&!c.transfers?.length,'松手后仍有姿态覆盖 F'+row.tick)
        const ref=expected[row.tick-start]
        measured.push({...row,expected:ref,cpuError:delta(c,ref),sceneError:delta(row.scene,ref)})
      }else{
        assert.deepEqual(row.scene,orig.scene)
        assert.deepEqual(row.cpu,orig.cpu)
        if(row.id===id)base.push(row);else other.push(row)
      }
    }
    assert.equal(measured.length,expected.length)
    if(start>0&&control!=='free'){
      const prev=base.at(-1).cpu
      assert(control==='wear'?prev.wear:prev.transfers?.length,'保护键前的持物区间异常')
    }
    const peaks=field=>maxima(measured.map(row=>({...row,...row[field]})))
    const peakCpu=peaks('cpuError'),peakScene=peaks('sceneError'),cross=maxima([...a.rows,...b.rows])
    Object.assign(item,plan,{original:a.path,copy:b.path,originalSha:a.sha256,copySha:b.sha256,
      frameSha:hash(await readFile(join(dir,index+'.frames.json'))),totalFrames:b.scene.duration,fps:b.scene.fps,
      props:b.scene.bodies.map(p=>p.id),cast:b.scene.cast,models:Object.values(b.scene.meshes).map(m=>({sha:m.hash,triangles:m.triangles})),
      attachments:b.attached,baseFrames:base.length,otherSamples:other.length,peakCpu,peakScene,cross,warnings:b.scene.warnings})
    await save(String(index)+'.measurements',{measured,base,other})
    for(const peak of [peakCpu,peakScene,cross])for(const [k,v] of Object.entries(peak))
      assert(v.value<=report.limits[k],k+' 超限 '+v.value+' F'+v.tick)
    item.passed=true
  }catch(e){item.passed=false;item.error=e.stack.slice(0,1400);process.exitCode=1}
  report.items.push(item)
  console.log(index,item.passed,item.error??JSON.stringify(item.peakCpu))
  await save('summary',report)
}
