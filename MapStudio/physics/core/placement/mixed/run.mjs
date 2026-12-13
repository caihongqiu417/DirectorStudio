// Detached dock fixture. Positions are in metres relative to the field centre.
// All responses are measured from systems. No frame-index triggers or motor.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {createTake,createSession} from '../../../index.mjs'
import {reblock} from '../index.mjs'

const where=join(process.env.ZAOJING_REVIEW??join(homedir(),'Documents/ZaojingReview'),'CinePhysics-1213/core/placement')
const root=join(where,'mixed')
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'run-'))
console.log(out)
const input=process.argv[2]??join(where,'run-f9wx11/dock-original.take.json')
const load=async path=>JSON.parse(await readFile(path,'utf8'))
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const save=(name,obj)=>writeFile(join(out,name+'.json'),JSON.stringify(obj))
const project=await load(input)
const initial=hash(project)
const actor=project.frames[0].actors[0].id,crate=project.dynamicIds[0]
const {scene:host,environment,rigid,actors}=project.systems
const water=environment.surfaces.find(s=>s.kind==='water')
const [x0,z0,x1,z1]=water.bounds
const pos=(x,y,z)=>[(x0+x1)/2+x,y,(z0+z1)/2+z]
const floor=actors.floor
const defaults={leafX:-.24,postZ:-.67,width:.71,low:.55,height:.56,mass:2.4,damping:1.6,
  clothX:.19,clothZ:.14,clothWidth:.22,top:1.62,drop:1.06,farPostZ:1.76,move:[0,0,.75]}
const options=process.argv[3]?await load(process.argv[3]):defaults
const config={...defaults,...options}
await save('layout',config)
const {leafX,postZ,width,low,height,mass,damping,clothX,clothZ,clothWidth,top,drop,farPostZ}=config
const I=[0,0,0,1]
const labels={post:'铰柱',gate:'活动挡板',hinge:'挡板转角',mast:'布架立柱',rail:'横梁',strip:'挂布',
  [crate]:'周转箱',[actor]:'演员'}
const ids=new Set(host.scene.bodies.map(b=>b.id))
function box(id,position,size,mode='static',extra={}){
  assert.ok(!ids.has(id))
  ids.add(id)
  const shape={type:'box',size}
  const b={id,position,rotation:I,shape,mode,...extra}
  rigid.bodies.push(b)
  if(mode==='dynamic')project.dynamicIds.push(id)
  host.scene.bodies.push({id,kind:'prop',position,rotation:I,scale:[1,1,1],geometry:null,collision:'solid',
    material:{friction:.45,restitution:0},mass:extra.mass??null,anchors:[],surfaces:[],
    proxies:[{id:id+'/box',kind:'box',size,local:[0,0,0]}]})
}
box('post',pos(leafX,(floor+low+height)/2,postZ-.04),[.08,low+height-floor,.08])
box('gate',pos(leafX,low+height/2,postZ+width/2),[.045,height,width],'dynamic',
  {mass,angularDamping:damping,friction:.28,restitution:0})
const hinge={id:'hinge',type:'hinge',parent:'post',child:'gate',axis:[0,1,0],
  pivot:pos(leafX,low+height/2,postZ),limits:[0,Math.PI*.51]}
rigid.joints=[...rigid.joints??[],hinge]
const start=clothZ-clothWidth/2
box('mast',pos(clothX,(floor+top)/2,farPostZ),[.06,top-floor,.06])
box('rail',pos(clothX,top+.03,(start+farPostZ)/2),[.06,.06,farPostZ-start+.06])

const vertices=[],pins=[],triangles=[],cols=4,segments=19
for(let j=0;j<=segments;j++)for(let i=0;i<=cols;i++){
  const k=vertices.length
  vertices.push(pos(clothX,top-drop*j/segments,start+clothWidth*i/cols))
  if(j===0)pins.push({index:k})
  if(i&&j){
    const a=k-cols-2
    triangles.push([a,a+1,k],[a,k,k-1])
  }
}
const colliders=[['Chest','Pelvis',.115],['Neck','Chest',.09],['Head','Head',.104]]
for(const side of ['Left','Right'])colliders.push([side+'UpperArm',side+'Forearm',.047],
  [side+'Forearm',side+'Hand',.034],[side+'Hand',side+'Hand',.035])
project.systems.cloth={hz:240,iterations:5,items:[{id:'strip',kind:'cloth',vertices,pins,triangles,damping:3.1}],
  colliders:colliders.map(([jointA,jointB,radius])=>({id:jointA,actor,jointA,jointB,radius}))}
const base=host.scene.revision
host.scene.revision=hash([base,host.scene.bodies,hinge])
host.layer.base=host.scene.revision
project.metadata={...project.metadata,sceneBase:base,labels:{...project.metadata?.labels,...labels}}
environment.fields=true
assert.ok(!project.frames.some(f=>f.events?.length))
const report={initial,config,actor,crate,results:{},failures:[]}

async function play(name,candidate){
  await save(name+'.take',candidate)
  const take=await load(join(out,name+'.take.json'))
  assert.equal(hash(take),hash(candidate))
  const timeline=createTake(take),rows=[],digests=[]
  try{
    for(let i=0;i<timeline.length;i++){
      const f=timeline.at(i)
      const {rigid:r,cloth:c,environment:e}=f.channels
      const joint=r.joints.find(j=>j.id===hinge.id),m=c.items[0].metrics
      const proxies=new Set(r.proxies.map(p=>p.id))
      const touching=id=>r.contacts.filter(k=>[k.a,k.b].includes(id)&&
        [k.a,k.b].some(w=>proxies.has(w))&&k.impulse>1e-7).map(k=>({
          part:k.a===id?k.b:k.a,impulse:k.impulse,atEnd:k.atEnd}))
      assert.equal(joint.target,null)
      const h=e.surfaces.find(s=>s.id===water.id)
      assert.equal(h.height.length,h.nx*h.nz)
      const box=f.bodies.find(b=>b.id===crate)
      assert.equal(box.geometry,host.scene.bodies.find(b=>b.id===crate).geometry)
      rows.push({tick:i,gate:touching('gate'),crate:touching(crate),angle:joint.value,
        drift:joint.drift,hits:m.hits,touching:m.touching,penetration:m.penetration,
        limited:c.limited,pin:m.pinError,stretch:m.maxStretch,
        tip:Math.max(...c.items[0].vertices.slice(-cols-1).map((p,k)=>
          Math.hypot(...p.map((x,i)=>x-vertices[segments*(cols+1)+k][i])))),
        wave:h.peak,water:f.events.filter(v=>v.type==='environment.water.enter').map(v=>v.joint??v.body),
        actorInWater:e.contacts.some(v=>v.actor===actor),boxInWater:e.contacts.some(v=>v.body===crate),
        center:box.proxies[0].position})
      digests.push(hash(f))
    }
    const checks=[Math.floor(timeline.length/2),0,timeline.length-1]
    for(const tick of checks)assert.equal(hash(timeline.at(tick)),digests[tick])
    const select=fn=>rows.filter(fn).map(r=>r.tick)
    const max=key=>Math.max(...rows.map(r=>r[key]))
    const data={digest:hash(digests),checks,gate:select(r=>r.gate.length),box:select(r=>r.crate.length),
      cloth:select(r=>r.hits.length),clothEnd:select(r=>r.touching.length),
      gateDeg:max('angle')*180/Math.PI,driftMM:1000*max('drift'),stretch:max('stretch'),
      penetrationMM:1000*max('penetration'),pinMM:1000*max('pin'),limited:select(r=>r.limited),
      peakTipMM:1000*max('tip'),lastTipMM:1000*rows.at(-1).tip,peakWaveMM:1000*max('wave'),
      entered:rows.filter(r=>r.water.length).map(r=>[r.tick,r.water]),
      actorWet:select(r=>r.actorInWater).length,boxWet:select(r=>r.boxInWater).length,
      boxEnd:rows.at(-1).center}
    report.results[name]=data
    await save(name+'.trace',rows)
    console.log(name,JSON.stringify(data))
    return data
  }finally{timeline.dispose()}
}
const session=createSession(project)
const a=await play('original',session.project)
const edit=reblock(session.project,{id:actor,offset:config.move})
const candidate=session.propose(edit.project)
const b=await play('moved',candidate.project)
assert.equal(hash(session.project),hash(project))
session.approve(candidate.id)
const back=session.undo()
const c=await play('undo',back.project)
session.approve(back.id)
assert.equal(hash(session.project),hash(project))
assert.equal(hash(await load(input)),initial)
const requireResult=(ok,detail)=>{if(!ok)report.failures.push(detail)}
requireResult(a.digest===c.digest,'撤销后逐帧数据不同')
requireResult(a.gate.length&&a.gateDeg>5,'挡板无有效接触或转角过小')
requireResult(a.cloth.length&&a.peakTipMM>10,'布带没有碰到演员或位移过小')
requireResult(!b.gate.length&&b.gateDeg<.1&&!b.cloth.length,'换位后仍然碰到挡板或挂布')
requireResult(b.box.length,'换位后未碰到箱子')
requireResult([a,b].every(s=>s.boxWet&&s.actorWet&&s.peakWaveMM>0),'未同时求解箱体与演员入水')
requireResult([a,b].every(s=>!s.limited.length&&s.driftMM<2&&s.penetrationMM<2),'存在步数受限、铰轴漂移或挂布穿透超过 2 毫米')
await save('report',report)
assert.deepEqual(report.failures,[])
