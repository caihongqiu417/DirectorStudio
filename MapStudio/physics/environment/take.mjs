// Independent, offline shot editor and frame recorder. All shot data lives under MAP_DIST.
import {join} from 'node:path'
import {readFileSync,writeFileSync,openSync,closeSync,writeSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {createSystem} from './index.mjs'
const dir=process.env.MAP_DIST
if(!dir) throw Error('set MAP_DIST to the review output directory')
mkdirSync(dir,{recursive:true})
const path=name=>{
  if(!/^[a-z0-9_.-]+$/i.test(name)) throw Error('use a local take name')
  return join(dir,name)
}
const read=name=>JSON.parse(readFileSync(path(name+'.json'),'utf8'))
const save=(name,data)=>writeFileSync(path(name+'.json'),JSON.stringify(data,null,2)+'\n')
const smooth=t=>t*t*(3-2*t)
const unit=t=>Math.min(1,Math.max(0,t))
const add=(a,b,k=1)=>a.map((v,i)=>v+b[i]*k)
const mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t)
const sides=['Left','Right']
const yaw=a=>[Math.cos(a),0,Math.sin(a)]
function hinge(a,b,hint,length) {
  const d=add(b,a,-1), span=Math.hypot(...d)
  const perp=add(hint,d,-hint.reduce((s,v,i)=>s+v*d[i],0)/(span*span))
  return add(mix(a,b,.5),perp,Math.sqrt(Math.max(0,length**2-span**2/4))/Math.hypot(...perp))
}
function stage() {
  const blank={version:1,fps:24,substeps:6,frames:288,cast:[],props:[],system:{surfaces:[],probes:[]}}
  save('blank',blank)
  const project=structuredClone(blank)
  const route={id:'walker',lane:.14,start:-2.70,first:8,stepFrames:9,
    sections:[{x:0,steps:5,hold:28},{x:2.70,steps:5,hold:22},{x:-2.70,steps:10,hold:0}]}
  const partner={id:'partner',at:[-.38,0,-1.23],release:37}
  project.cast.push(route,partner)
  project.props.push({id:'marker',radius:.092,mass:1.32,launch:[.28,.08,.23]})
  project.system.surfaces.push(
    {id:'rushes',kind:'grass',bounds:[-2.35,-.85,-1,1.40],cell:.055,height:.34,response:.045,recovery:.19},
    {id:'ford',kind:'water',bounds:[-1,-.85,1,.85],cell:.044,y:.145,depth:.145,drag:1.35,damping:2.95,coupling:.85},
    {id:'loam',kind:'soil',bounds:[1,-.85,2.44,1.4],cell:.022,maxDepth:.026,pressure:16000,recovery:18})
  for(const side of sides) project.system.probes.push({
    id:side,actor:route.id,joint:side+'Foot',toe:side+'Toes',radius:.067,load:360})
  project.system.probes.push({id:'ball',body:project.props[0].id,radius:project.props[0].radius,load:13})
  save('original',project)
  save('edit-log',[{op:'new',take:'blank'},{op:'stage',take:'original',cast:project.cast.map(a=>a.id),
    props:project.props.map(a=>a.id),surfaces:project.system.surfaces.map(a=>a.id)}])
}
function preview(from,to,lane) {
  const project=read(from)
  if(!Number.isFinite(lane)||from===to) throw RangeError('new take and numeric lane required')
  const log=read('edit-log')
  log.push({op:'preview',from,to,before:project.cast[0].lane,after:lane})
  project.cast[0].lane=lane
  save(to,project)
  save('edit-log',log)
}
function undo(from,to) {
  const log=read('edit-log')
  const change=log.findLast(e=>e.op==='preview'&&e.to===from)
  if(!change||from===to) throw Error('preview and new take required')
  const project=read(from)
  project.cast[0].lane=change.before
  save(to,project)
  save('edit-log',[...log,{op:'undo',from,to}])
}

function choreography(route) {
  const legs=[[],[]], facing=[]
  let t=route.first, x=route.start, side=0, angle=0
  for(const section of route.sections) {
    const nextAngle=section.x<x?Math.PI:0
    if(nextAngle!==angle) {
      const turn=t-18
      facing.push([turn,t,angle,nextAngle])
      for(let i=0;i<2;i++) legs[i].push([turn+i*9,turn+(i+1)*9,x,nextAngle])
      angle=nextAngle
    }
    for(let j=1;j<=section.steps+1;j++) {
      const dest=x+(section.x-x)*Math.min(1,j/section.steps)
      legs[side].push([t,t+route.stepFrames,dest,angle])
      side=1-side
      t+=route.stepFrames
    }
    x=section.x
    t+=section.hold
  }
  function target(x,a,i) {
    return [x,.067,route.lane+(i?1:-1)*.105*Math.cos(a)]
  }
  return tick=>{
    let a=0
    for(const [start,end,old,next] of facing)
      if(tick>=start) a=old+(next-old)*smooth(unit((tick-start)/(end-start)))
    const feet=legs.map((plan,i)=>{
      let pos=target(route.start,0,i), heading=0
      for(const [start,end,x,angle] of plan) {
        if(tick<start) break
        const u=unit((tick-start)/(end-start))
        pos=mix(pos,target(x,angle,i),smooth(u))
        if(u<1) {
          pos[1]+=.165*Math.sin(Math.PI*u)**2
          if(angle!==heading) pos[0]+=(i?-.17:.17)*Math.sin(Math.PI*u)
        }
        heading+=(angle-heading)*smooth(u)
      }
      return [pos,heading]
    })
    return skeleton(route.id,feet,a)
  }
}
function skeleton(id,feet,a,gesture=null) {
  const f=yaw(a), right=yaw(a+Math.PI/2)
  const middle=mix(feet[0][0],feet[1][0],.5)
  const stride=(feet[1][0][0]-feet[0][0][0])*Math.cos(a)
  middle[1]=.94-.115*stride**2
  const chest=add(add(middle,[0,.445,0]),f,.034)
  const J={Pelvis:middle,Chest:chest,Head:add(chest,[0,.275,0])}
  sides.forEach((s,i)=>{
    const sign=i?1:-1, [sole,heading]=feet[i]
    const hip=J[s+'Thigh']=add(middle,right,.103*sign)
    J[s+'Foot']=sole
    J[s+'Toes']=add(sole,yaw(heading),.145)
    J[s+'Shin']=hinge(hip,sole,f,.451)
    const shoulder=J[s+'UpperArm']=add(chest,right,.198*sign)
    let hand=add(add(shoulder,[0,-.56+.12*stride**2,0]),f,.065-.43*stride*sign)
    if(gesture!==null && !i) hand=add(add(shoulder,[0,-.36+.15*gesture,0]),f,.29+.246*gesture)
    J[s+'Hand']=hand
    J[s+'Forearm']=hinge(shoulder,hand,add([0,-1,0],f,-.7),.304)
  })
  return {id,joints:J}
}
function performer(partner,tick) {
  const feet=[.105,-.105].map(dx=>[add(partner.at,[dx,.067,0]),Math.PI/2])
  const t=tick-partner.release
  return skeleton(partner.id,feet,Math.PI/2,t<0?smooth(unit((t+18)/18)):1-smooth(unit(t/30)))
}

function record(name) {
  const project=read(name)
  const {fps,frames,cast:[route,partner],props:[prop]}=project
  const walk=choreography(route)
  const simulator=createSystem({...project.system,fields:false})
  const substeps=project.substeps??1
  const dt=1/(fps*substeps), digest=createHash('sha256')
  const stream=openSync(path(name+'.ndjson'),'w')
  const events=[],cost=[],timeline=[]
  let ball,velocity=[...prop.launch]
  try {
    let edges=[],impulses=new Map(),totalMs=0
    for(let simTick=0;simTick<=(frames-1)*substeps;simTick++) {
      const tick=simTick/substeps
      const actors=[walk(tick),performer(partner,tick)]
      if(tick<=partner.release) ball=add(actors[1].joints.LeftHand,[0,0,prop.radius+.033])
      const bodies=[{id:prop.id,position:ball,rotation:[0,0,0,1]}]
      const frame={tick:simTick,dt,time:tick/fps,bodies,actors,events:[]}
      const start=performance.now()
      const {events:transitions,channels:{environment:e}}=simulator.step(frame)
      totalMs+=performance.now()-start
      for(const edge of transitions) edges.push({...edge,tick:Math.ceil(tick),simTick,
        alpha:simTick===0?0:((simTick-1)%substeps+edge.alpha)/substeps})
      for(const c of e.measuredImpulses) {
        const key=JSON.stringify([c.probe,c.surface])
        impulses.set(key,{...c,impulse:add(c.impulse,impulses.get(key)?.impulse??[0,0,0])})
      }
      if(Number.isInteger(tick)) {
        const readStart=performance.now(), surfaces=simulator.readFields()
        cost.push(totalMs+performance.now()-readStart)
        events.push(...edges)
        const water=e.contacts.find(c=>c.body===prop.id && c.kind==='water')
        const peaks=Object.fromEntries(surfaces.map(g=>[g.kind,g.peak]))
        timeline.push({tick,ball,buoyancy:water?.buoyancy??0,immersion:water?.fraction??0,
          feet:e.contacts.filter(c=>c.actor).map(c=>c.probe+'.'+c.kind),...peaks})
        const line=JSON.stringify({frame:{...frame,tick,dt:1/fps},edges,contacts:e.contacts,
          impulses:[...impulses.values()],surfaces})+'\n'
        digest.update(line)
        writeSync(stream,line)
        edges=[]; impulses.clear(); totalMs=0
      }
      if(tick>=partner.release) {
        // External host owns translation. Water contributes its impulse exactly once.
        velocity[1]-=9.81*dt
        for(const c of e.measuredImpulses) if(c.body===prop.id) velocity=add(velocity,c.impulse,1/prop.mass)
        ball=add(ball,velocity,dt)
        if(ball[1]<prop.radius) {ball[1]=prop.radius;velocity[1]=Math.abs(velocity[1])*.12}
      }
    }
  } finally {closeSync(stream)}
  cost.sort((a,b)=>a-b)
  const summary={fps,frames,sha256:digest.digest('hex'),medianMs:cost[Math.floor(frames*.5)],
    p95Ms:cost[Math.floor(frames*.95)],peak:Object.fromEntries(['grass','water','soil'].map(k=>[k,Math.max(...timeline.map(t=>t[k]))])),
    actorWaterFrames:timeline.filter(t=>t.feet.some(f=>f.endsWith('.water'))).length,events:events.length}
  save(name+'.report',{summary,events,timeline})
  console.log(name,summary)
}
const [command,...args]=process.argv.slice(2)
if(command==='stage') stage()
else if(command==='preview') preview(args[0],args[1],Number(args[2]))
else if(command==='undo') undo(...args)
else if(command==='record') record(args[0])
else throw Error('stage | preview source dest lane | undo preview dest | record take')
