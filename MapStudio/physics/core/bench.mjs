// Detached shot, the only file that knows this staging and motion source.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {createTake,createSession} from './take.mjs'
import {readAcclaim,analyzeTrack} from '../actors/index.mjs'
import {phases} from './index.mjs'

const load=p=>JSON.parse(readFileSync(p,'utf8'))
const hash=x=>createHash('sha256').update(typeof x==='string'?x:JSON.stringify(x)).digest('hex')
const [where,source,height='0.48',curtain='-0.463']=process.argv.slice(2)
if(!where||!source)throw Error('node bench.mjs <new output directory> <actor data directory> [height m] [curtain Z m]')
const dest=resolve(where)
if(dest.toLowerCase().startsWith(resolve(fileURLToPath(new URL('../../../',import.meta.url))).toLowerCase()))
  throw Error('Write outputs outside the checkout')
const factories=Object.fromEntries(await Promise.all(phases.map(async k=>[k,(await import('../'+k+'/index.mjs')).createSystem])))
mkdirSync(dest)
const write=(name,v)=>writeFileSync(join(dest,name),JSON.stringify(v),{flag:'wx'})
const sourceInfo=load(join(source,'take.json')), clip=sourceInfo.clips[0]
const read=(name,sha)=>{
  const data=readFileSync(join(source,name),'utf8')
  assert.equal(hash(data),sha)
  return data
}
const fps=sourceInfo.fps
const input=readAcclaim(read(clip.asf,clip.asfSha),read(clip.amc,clip.amcSha),fps,clip.hz)
const reference=sourceInfo.surfaces,track=analyzeTrack(input.samples,{surfaces:reference,fps})
const frames=input.samples.map(joints=>({actors:[{id:'lead',joints}]}))
const identity=[0,0,0,1]
function box(id,position,size){
  return {id,position,rotation:identity,shape:{type:'box',size},mode:'fixed',mass:0}
}
function panel(z){
  const vertices=[],pins=[],triangles=[],cols=6,rows=10
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const k=vertices.length
    vertices.push([.145+.84*(i/cols-.5),1.86-1.26*j/rows,z])
    if(!j)pins.push({index:k})
    if(i&&j){
      const a=k-cols-2
      triangles.push([a,a+1,k],[a,k,k-1])
    }
  }
  const colliders=[['Chest','Pelvis',.123],['Neck','Chest',.1],['Head','Head',.106]]
  for(const side of ['Left','Right']){
    colliders.push([side+'UpperArm',side+'Forearm',.054],[side+'Forearm',side+'Hand',.043],
                   [side+'Hand',side+'Hand',.048])
  }
  return {hz:240,iterations:4,items:[{id:'linen',kind:'cloth',vertices,pins,triangles,damping:2.8}],
    colliders:colliders.map(([jointA,jointB,radius])=>({id:jointA,actor:'lead',jointA,jointB,radius}))}
}
function compose(y,z){
  if(!Number.isFinite(y)||y<.12||!Number.isFinite(z))throw Error('Invalid dimensions')
  const support=reference[0]
  const [cx,,cz]=support.position,[hx,hy,hz]=support.halfExtents
  const bodies=[box(support.id,[cx,y-hy,cz],[2*hx,2*hy,2*hz]),box('floor',[0,-.05,0],[12,.10,12]),
    {id:'sphere',mode:'dynamic',mass:.26,position:[-.15,.081,.285],rotation:identity,
      shape:{type:'sphere',radius:.08},angularDamping:1.45,restitution:.16}]
  for(const dx of [-1,1])for(const dz of [-1,1]){
    const leg=y-hy*2
    bodies.push(box('leg'+dx+'/'+dz,[cx+dx*(hx-.045),leg/2,cz+dz*(hz-.045)],[.054,leg,.054]))
  }
  const scene={fps,duration:frames.length,revision:hash(bodies),events:[],interactions:[],markers:[],
    bodies:bodies.map(b=>({...b,anchors:[],proxies:[{id:b.id+'/shape',kind:b.shape.type,local:[0,0,0],
      size:b.shape.size??Array(3).fill(2*b.shape.radius)}],surfaces:[],collision:'solid',
      material:{friction:.6,restitution:b.restitution??0}}))}
  const probes=['Left','Right'].map(s=>({id:s,actor:'lead',joint:s+'Foot',toe:s+'Toes',radius:.067,load:340}))
  const proxies=probes.flatMap(p=>[p.joint,p.toe].map((joint,i)=>({
    id:joint,actor:p.actor,joint,radius:i?.036:.055,mass:1.5})))
  return {format:'cine/take@1',fps,frames,bodies,dynamicIds:['sphere'],interval:30,
    metadata:{source:clip,sourceFrames:input.sourceFrames,origin:'CMU 14_31',seatHeightM:y,curtainZM:z,
      controls:[{id:support.id,label:'凳面高度',key:'seatHeightM',legs:bodies.slice(3).map(b=>b.id)}],
      labels:{sphere:'脚边的球',linen:'帘布'},clothZ:{linen:'curtainZM'}},
    systems:{scene:{scene},actors:{tracks:{lead:track},surfaces:reference},grasp:{},
      rigid:{bodies,proxies,hz:120},cloth:panel(z),
      environment:{fields:true,probes,surfaces:[
        {id:'trail',kind:'soil',bounds:[-1,-.55,1.1,.18],y:0,cell:.05},
        {id:'grass',kind:'grass',bounds:[-1,.18,1.1,.6],y:0,cell:.05}
      ]}}}
}
function summarize(rows){
  const hits=rows.filter(f=>f.channels.cloth.items[0].metrics.hits.length)
  const tally={},peak=vs=>Math.max(...vs)
  for(const f of rows)for(const e of f.events) (tally[e.type]??=[]).push(f.tick)
  const errors={}
  for(const kind of ['hand','seat','foot']){
    const active=rows.flatMap(f=>f.channels.actors[0].contacts.filter(c=>c.kind===kind&&c.weight===1))
    errors[kind]={samples:active.length,miss:active.filter(c=>!c.touching).length,
      maxGapMM:active.length?peak(active.map(c=>Math.abs(c.gap)))*1000:null}
  }
  const ball=rows.map(f=>f.bodies.find(b=>b.id==='sphere').position)
  const metric=k=>peak(rows.map(f=>f.channels.cloth.items[0].metrics[k]))
  return {tally,errors,ballStart:ball[0],ballEnd:ball.at(-1),
    ballHit:rows.find(f=>f.channels.rigid.contacts.some(c=>[c.a,c.b].includes('sphere')&&![c.a,c.b].includes('floor')))?.tick??null,
    cloth:{frames:hits.length,first:hits[0]?.tick,last:hits.at(-1)?.tick,peakStretch:metric('maxStretch'),
      penetrationMM:metric('penetration')*1000,pinMM:metric('pinError')*1000,
      limited:rows.filter(f=>f.channels.cloth.limited).length},
    fields:rows[0].channels.environment.surfaces.map((s,i)=>({id:s.id,
      peak:peak(rows.map(f=>f.channels.environment.surfaces[i].peak))}))}
}

const log=[],reports={}
function shoot(name,take){
  const start=performance.now(),timeline=createTake(take,factories),rows=[]
  try{
    for(let tick=0;tick<timeline.length;tick++)rows.push(timeline.at(tick))
    const seconds=(performance.now()-start)/1000
    const summary=summarize(rows),digest=hash(rows)
    const comparisons=[332,345,348,219,70,71,0,1]
    for(const tick of comparisons)assert.deepEqual(timeline.at(tick),rows[tick],'rewind '+tick)
    reports[name]={fps:take.fps,count:rows.length,digest,seconds,comparisons,...summary}
    console.log(name,JSON.stringify({...summary,tally:undefined}),seconds)
    write(name+'.json',{fps,project:take.metadata,frames:rows})
    write(name+'.take.json',take)
  }finally{timeline.dispose()}
}

const empty={format:'cine/take@1',fps,frames:[],systems:{}}
const session=createSession(empty)
write('empty.take.json',session.project)
function review(name,candidate){
  const before=hash(session.project)
  shoot(name,candidate.project)
  assert.equal(before,hash(session.project))
  session.approve(candidate.id)
  log.push({name,mode:candidate.mode,base:candidate.base,revision:session.revision,
            before,after:hash(session.project)})
}
review('original',session.propose(compose(.38,Number(curtain))))
review('edited',session.propose(compose(Number(height),Number(curtain))))
const reopened=load(join(dest,'edited.take.json'))
assert.equal(hash(reopened),hash(session.project))
review('undo',session.undo())
assert.equal(reports.undo.digest,reports.original.digest)
assert.notEqual(reports.original.digest,reports.edited.digest)
assert.equal(log[0].after,log[2].after)
const redo=session.redo()
assert.equal(hash(redo.project),hash(reopened))
session.discard(redo.id)
write('report.json',{log,reports})
