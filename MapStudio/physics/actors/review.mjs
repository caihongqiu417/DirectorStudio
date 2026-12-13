// Local, offline project harness. Write only to the requested review folder.
import {readFileSync,writeFileSync,mkdirSync,openSync,closeSync,fsyncSync,
  lstatSync,realpathSync,renameSync,unlinkSync,linkSync} from 'node:fs'
import {join,resolve,relative,isAbsolute,sep,dirname,basename} from 'node:path'
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'
import {createHash,randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {readAcclaim,readBVH,createSystem,analyzeTrack} from './index.mjs'
import {hip,sides,sole,defaults,local} from './contacts.mjs'
import {add,sub,dist,mul,flat,len,rotate,axisAngle,compose} from './math.mjs'

const here=fileURLToPath(new URL('.',import.meta.url))
const assets=resolve(here,'../../../Assets/StreamingAssets')
const [command='run',tag='final']=process.argv.slice(2)
const operations=['preview','undo','redo']
assert.ok(['init','run','commit',...operations].includes(command),'Unknown review command')
const device=/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i
assert.ok(/^[a-zA-Z0-9_-]{1,100}$/.test(tag)&&!device.test(tag),'Invalid preview name')
const contains=(folder,path)=>{
  const name=relative(folder,path)
  return !isAbsolute(name)&&name!=='..'&&!name.startsWith('..'+sep)
}
function workspace(name){
  assert.ok(name && !/^[\\/]{2}/.test(name) && !name.split(/[\\/]/).includes('..'),'Invalid ACTOR_HOME')
  // Resolve the closest existing ancestor before mkdir, including junctions.
  const pending=[]
  let dir=resolve(name)
  while(!lstatSync(dir,{throwIfNoEntry:false})){
    assert.notEqual(dirname(dir),dir,'ACTOR_HOME has no local volume')
    pending.unshift(basename(dir))
    dir=dirname(dir)
  }
  assert.ok(!lstatSync(dir).isSymbolicLink(),'ACTOR_HOME cannot be a linked directory')
  const path=join(realpathSync.native(dir),...pending)
  const repo=realpathSync.native(resolve(here,'../../..'))
  assert.ok(!/^[\\/]{2}/.test(path)&&!contains(repo,path)&&!contains(path,repo)&&dirname(path)!==path,
    'Use a dedicated local ACTOR_HOME outside the repository')
  return path
}
const root=workspace(process.env.ACTOR_HOME??join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/actors'))
const out=join(root,tag),projectPath=join(root,'take.json')
const receipt=join(root,'.review-'+tag+'.sha256')
function localFile(path){
  assert.ok(contains(root,path)&&path!==root,'Path outside ACTOR_HOME')
  let cursor=root
  for(const part of relative(root,path).split(sep)){
    cursor=join(cursor,part)
    assert.ok(!lstatSync(cursor,{throwIfNoEntry:false})?.isSymbolicLink(),'Links are not allowed in review paths')
  }
  return path
}
const hash=x=>createHash('sha256').update(x).digest('hex')
const load=(path,digest)=>{
  const file=readFileSync(path)
  if(digest)assert.equal(hash(file),digest,path)
  return file.toString()
}
function source(clip,key){
  const name=clip[key],digest=clip[key+'Sha']
  assert.ok(typeof name==='string'&&name.split(/[\\/]/).every(part=>
    part && !/[:\0]|[. ]$/.test(part)&&!device.test(part)),'Invalid motion path')
  assert.ok(typeof digest==='string'&&/^[0-9a-f]{64}$/.test(digest),'Missing motion fingerprint')
  return load(localFile(join(root,name)),digest)
}
// Same-directory rename never exposes half a JSON document. init publishes
// with an exclusive hard link so two initializations cannot overwrite a take.
function write(path,x,pretty=false,create=false){
  const json=JSON.stringify(x,null,pretty?2:undefined)
  const temp=localFile(path)+'.'+randomUUID()+'.tmp'
  const fd=openSync(temp,'wx')
  let published=false
  try{
    try{writeFileSync(fd,json);fsyncSync(fd)}finally{closeSync(fd)}
    if(create)linkSync(temp,path)
    else {renameSync(temp,path);published=true}
  }finally{if(!published)unlinkSync(temp)}
}
function exclusive(fn){
  const lock=localFile(join(root,'.review.lock'))
  let fd
  try{fd=openSync(lock,'wx')}catch(error){
    if(error.code==='EEXIST')throw Error('EEXIST: review writer lock at '+lock+
      '. Check the recorded PID before removing an abandoned lock.')
    throw error
  }
  try{writeFileSync(fd,String(process.pid));return fn()}
  finally{closeSync(fd);unlinkSync(lock)}
}
const save=(file,x,pretty=false)=>write(join(out,file),x,pretty)
function checkEdit(next){
  assert.ok(next&&typeof next==='object'&&!Array.isArray(next)&&
    Object.keys(next).every(k=>['height','walk','yaw'].includes(k)),'Invalid edit fields')
  assert.ok(Number.isFinite(next.height)&&Number.isFinite(next.yaw)&&Array.isArray(next.walk)&&
    next.walk.length===3&&next.walk.every(Number.isFinite),'Invalid edit values')
}
function edit(project,change) {
  assert.ok(change&&typeof change==='object'&&!Array.isArray(change),'Invalid edit')
  const next={...project.edit,...change}
  checkEdit(next)
  return {...project,history:[...project.history,project.edit],edit:next,redo:[]}
}
function undo(project){
  const history=project.history.slice()
  return history.length?{...project,edit:history.pop(),history,redo:[...(project.redo??[]),project.edit]}:project
}
function redo(project){
  const pending=project.redo?.slice()??[]
  return pending.length?{...project,edit:pending.pop(),history:[...project.history,project.edit],redo:pending}:project
}

if(command==='init'){
  mkdirSync(root,{recursive:true})
  assert.ok(!lstatSync(projectPath,{throwIfNoEntry:false}),'take.json already exists')
  const project={version:1,fps:30,clips:[],surfaces:[],edit:{height:.38,walk:[0,0,0],yaw:0},history:[]}
  project.clips.push({asf:'14.asf',amc:'14_31.amc',hz:120,
    asfSha:'96a22ac52ac15bd464c296028936be0ae7d2f0ee4a056202b1aa17f4ad02ec7f',
    amcSha:'d26395064e7a3eaae160b13bc1dff644b6877e5de3b935788b8c6d95ffdbeb97'})
  project.surfaces.push({id:'support',supports:['seat','hand'],position:[.145,.35,-.24],rotation:[0,0,0,1],halfExtents:[.26,.03,.175]})
  write(projectPath,project,true,true)
  console.log(projectPath)
  process.exit(0)
}
const readLocal=path=>load(localFile(path))
const originalText=readLocal(projectPath),project=JSON.parse(originalText)
assert.ok(project.version===1&&Array.isArray(project.clips)&&project.clips.length===1&&
  Array.isArray(project.history)&&Array.isArray(project.redo??[])&&
  Number.isSafeInteger(project.revision??0)&&(project.revision??0)>=0,'Invalid take')
checkEdit(project.edit)
const {fps}=project,clip=project.clips[0]
const nextProject=(op,change)=>{
  assert.ok(operations.includes(op),'Invalid preview operation')
  const next=op==='undo'?undo(project):op==='redo'?redo(project):edit(project,change)
  assert.notEqual(next,project,'Nothing to '+op)
  checkEdit(next.edit)
  // A restored edit must not bring an older, unconsumed approval back to life.
  next.revision=(project.revision??0)+1
  assert.ok(Number.isSafeInteger(next.revision),'Revision overflow')
  return next
}
const proofs=()=>['original.json','candidate.json','original.report.json','candidate.report.json']
  .map(file=>hash(readFileSync(localFile(join(out,file)))))
if(command==='commit'){
  exclusive(()=>{
    const text=readLocal(join(out,'preview.json'))
    assert.equal(JSON.parse(readLocal(receipt)),hash(text),'Preview has changed or expired')
    const preview=JSON.parse(text)
    assert.equal(hash(originalText),preview.base,'Stale preview')
    assert.equal(preview.tag,tag,'Wrong preview')
    const candidate=nextProject(preview.operation,preview.edit)
    assert.equal(hash(JSON.stringify(candidate)),preview.digest,'Edit differs from preview')
    assert.deepEqual(proofs(),preview.outputs,'Rendered preview has changed')
    source(clip,'asf')
    source(clip,'amc')
    assert.equal(hash(readLocal(projectPath)),preview.base,'Stale preview')
    write(projectPath,candidate,true)
  })
  process.exit(0)
}
const take=readAcclaim(source(clip,'asf'),source(clip,'amc'),fps,clip.hz)
const bv=(name,digest)=>readBVH(load(join(assets,name),digest),fps)
const peak=values=>Math.max(...values)
const peakAt=values=>({value:peak(values),tick:values.indexOf(peak(values))})
const mean=v=>v.reduce((a,b)=>a+b,0)/v.length
const delta2=(xs,i)=>!i||i===xs.length-1?0:dist(mul(xs[i],2),add(xs[i-1],xs[i+1]))
const segments=sides.flatMap(s=>[['Thigh','Shin'],['Shin','Foot'],['Foot','Toes'],['UpperArm','Forearm'],['Forearm','Hand']].map(pair=>pair.map(k=>s+k)))
for(const s of sides)segments.push(['Pelvis',s+'Thigh'])
const drift=(rows,c,key='Foot')=>peak(rows.slice(c.start,c.end+1).map(j=>dist(flat(j[c.side+key]),flat(rows[c.start][c.side+key]))))
const length=rows=>rows.reduce((v,j,i)=>v+(i?dist(flat(hip(j)),flat(hip(rows[i-1]))):0),0)

function run(label,input,settings,options={}) {
  const {height,walk,yaw}=settings.edit
  const q=axisAngle([0,1,0],yaw)
  const place=p=>add(rotate(q,p),walk)
  const raw=input.samples.map(j=>Object.fromEntries(Object.entries(j).map(([k,p])=>[k,place(p)])))
  const refs=settings.surfaces.map(s=>({...s,position:place(s.position),rotation:compose(q,s.rotation)}))
  const bodies=settings.surfaces.map(s=>({...s,position:add(s.position,[0,height-settings.surfaces[0].position[1]-settings.surfaces[0].halfExtents[1],0])}))
  const rig={...defaults,...options.rig}
  const plan=analyzeTrack(raw,{fps,surfaces:refs,rig})
  const config={tracks:{lead:plan},surfaces:refs,rig,obstacles:options.obstacles??[]}
  const sys=createSystem(config)
  const frames=raw.map((joints,tick)=>({tick,time:tick/fps,dt:1/fps,actors:[{id:'lead',joints}],bodies:[...bodies,...(options.motion?.(tick)??[])],events:[]}))
  const before=hash(JSON.stringify(frames)), start=performance.now()
  const checkpoint=Math.floor(frames.length*.4)
  let snapshot
  const results=frames.map((frame,i)=>{
    if(i===checkpoint) snapshot=sys.snapshot()
    return sys.step(frame)
  })
  const ms=performance.now()-start
  sys.restore(JSON.parse(JSON.stringify(snapshot)))
  for(let i=checkpoint;i<frames.length;i++)assert.deepEqual(sys.step(frames[i]),results[i])
  assert.equal(hash(JSON.stringify(frames)),before)
  const rows=results.map(r=>r.actors[0].joints)
  const chan=results.map(r=>r.channels.actors[0])
  const events=results.flatMap(r=>r.events)
  const contact={}
  for(const kind of new Set(plan.contacts.map(c=>c.kind))){
    const hits=chan.flatMap(ch=>ch.contacts.filter(c=>c.kind===kind&&c.weight===1))
    contact[kind]={samples:hits.length,miss:hits.filter(c=>!c.touching).length,maxAbsGap:peak(hits.map(c=>Math.abs(c.gap))),maxError:peak(hits.map(c=>c.error))}
  }
  const plants=plan.contacts.filter(c=>c.kind==='foot').map(c=>({side:c.side,start:c.start,end:c.end,
    rawDrift:drift(raw,c),drift:drift(rows,c),rawGap:peak(raw.slice(c.start,c.end+1).map(j=>Math.abs(sole(j,c.side,rig,0)))),
    gap:peak(rows.slice(c.start,c.end+1).map(j=>Math.abs(sole(j,c.side,rig,0)))),
    toeDrift:drift(rows,c,'Toes'),
    heelLift:peak(rows.slice(c.start,c.end+1).map(j=>j[c.side+'Foot'][1]-rig.heel)),
    maxRoll:peak(chan.slice(c.start,c.end+1).map(row=>row.contacts.find(v=>v.kind==='foot'&&v.side===c.side)?.toeRoll??0))}))
  const report={sourceFrames:input.sourceFrames,hz:input.hz,stride:input.stride,frames:rows.length,fps,ms,contact,plants,
    hipTravel:{raw:length(raw),solved:length(rows),meanLeg:mean(sides.map(s=>dist(raw[0][s+'Thigh'],raw[0][s+'Shin'])+dist(raw[0][s+'Shin'],raw[0][s+'Foot'])))},
    maxBoneError:peak(rows.flatMap((j,i)=>segments.map(([a,b])=>Math.abs(dist(j[a],j[b])-dist(raw[i][a],raw[i][b]))))),
    minSole:Math.min(...chan.flatMap(c=>Object.values(c.soleGaps))),
    airborne:peakAt(chan.map(c=>Math.min(...Object.values(c.soleGaps)))),
    accelerationChange:{},events,digest:hash(JSON.stringify(rows))}
  assert.ok(report.maxBoneError<1e-6)
  assert.ok(report.minSole>-.00001)
  for(const k of ['LeftShin','RightShin','LeftForearm','RightForearm','Pelvis']){
    const delta=rows.map((j,i)=>sub(j[k],raw[i][k]))
    report.accelerationChange[k]=peakAt(delta.map((_,i)=>delta2(delta,i)))
  }
  if(bodies.length){
    report.clearances=bodies.map((o,k)=>({
      id:o.id,parts:Object.fromEntries(Object.keys(chan[0].clearances[k].gaps).map(key=>{
        const data=chan.map(c=>Math.max(0,-c.clearances[k].gaps[key]))
        return [key,{...peakAt(data),over1mm:data.filter(v=>v>.001).length}]
      }))
    }))
    const obj=bodies[0],h=obj.halfExtents
    const ingress=(list,fn,r)=>peakAt(list.map(j=>{
      const p=local(obj,fn(j))
      return Math.abs(p[0])<=h[0]&&Math.abs(p[2])<=h[2]?Math.max(0,h[1]+r-p[1]):0
    }))
    report.overlap={rawSeat:ingress(raw,hip,rig.seat),seat:ingress(rows,hip,rig.seat),
      left:ingress(rows,j=>j.LeftHand,rig.hand),right:ingress(rows,j=>j.RightHand,rig.hand)}
  }
  if(options.obstacles){
    report.maxShift=peakAt(chan.map(c=>len(c.shift)))
    for(const [key,data] of Object.entries({raw,solved:rows})){
      report[key+'ObstacleGap']=Math.min(...data.flatMap((j,i)=>frames[i].bodies.map(o=>Math.min(
        dist(hip(j),o.position)-.14,dist(j.Chest,o.position)-.15,...sides.map(s=>dist(j[s+'UpperArm'],o.position)-.065))-o.radius)))
    }
  }
  save(label+'.json',{fps,config,rig,raw,actors:rows.map(joints=>({id:'lead',joints})),bodies:frames.map(f=>f.bodies),events,
    channels:chan.map(({contacts,soleGaps,shift,clearances,diagnostics,sweeps})=>({contacts,soleGaps,shift,clearances,diagnostics,sweeps}))})
  save(label+'.report.json',report,true)
  console.log(label,rows.length,Math.round(ms)+' ms',Object.entries(contact).map(([k,v])=>k+':'+v.miss+'/'+v.samples).join(' '),
    'peak d2 (mm)',Object.values(report.accelerationChange).map(o=>Math.round(o.value*1000)),
    'ingress (mm)',Object.values(report.overlap??{}).map(o=>Math.round(o.value*1000)))
  return report
}
exclusive(()=>{
  assert.equal(hash(readLocal(projectPath)),hash(originalText),'Stale project')
  mkdirSync(localFile(out),{recursive:true})
  // Invalidate before reusing the label, including on an interrupted rerender.
  write(receipt,null)
  if(command==='run')return reviewSuite()
  const candidate=nextProject(command,command==='preview'?JSON.parse(process.argv[4]):{})
  run('original',take,project)
  run('candidate',take,candidate)
  save('preview.json',{tag,operation:command,base:hash(originalText),edit:candidate.edit,
    digest:hash(JSON.stringify(candidate)),outputs:proofs()},true)
  write(receipt,hash(readLocal(join(out,'preview.json'))))
})

function reviewSuite(){
  const high=edit(project,{height:.48}),low=edit(project,{height:.30}),raised=edit(project,{height:.42})
  const moved=edit(project,{walk:[.075,0,-.035],yaw:.14})
  for(const [name,data] of Object.entries({original:project,raised,high,low,moved,undo:undo(high)}))save(name+'.take.json',data,true)
  const original=run('original',take,project)
  for(const [name,data] of Object.entries({raised,high,low,moved}))run(name,take,data)
  assert.equal(original.digest,run('undo',take,undo(high)).digest)
  const backed={...project,surfaces:[...project.surfaces,{id:'rest',supports:['back'],position:[.145,.91,-.36],rotation:[0,0,0,1],halfExtents:[.215,.16,.02]}]}
  run('back',take,backed)
  const padded={...project,surfaces:[...project.surfaces,{id:'pad',supports:['back'],position:[.13,.94,-.36],rotation:[0,0,0,1],halfExtents:[.087,.045,.02]}]}
  run('pad',{...take,samples:take.samples.slice(0,261)},padded)
  const empty={...project,surfaces:[]}
  const walk=bv('Locomotion/82_08.bvh','9e3cb933f7e318024a3150807bd392593f3ece5d4f1a8057ace456b0e33b1784')
  const jump=bv('Fight/Moves/run_leap.bvh','9e8dacdda1909b3699c725e454f021fd6dba3eb4dc1742661f9e502145dfe99c')
  const walking={...walk,samples:walk.samples.map(j=>Object.fromEntries(Object.entries(j).map(([k,p])=>[k,add(p,[0,.045,0])])))}
  run('walk',walking,empty)
  run('jump',jump,empty)
  const ball={id:'ball',rotation:[0,0,0,1],radius:.095}
  run('avoid',walking,empty,{obstacles:[ball],motion:()=>[{...ball,position:[.45,1.2,.1]}]})
  run('pass',walking,empty,{obstacles:[ball],motion:i=>[{...ball,position:[-1.91,1.17,.56*(i-160.5)]}]})
  save('replay.json',{sources:clip,original:original.digest,undoMatches:true,restoreMatches:true,readonly:true},true)
}
