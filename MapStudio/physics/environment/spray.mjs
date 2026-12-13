// Contact-driven visual motes. No changes to body or actor motion.
const defaults={
  droplet:{impact:7,trail:24,release:.32,launch:.74,gravityScale:1,drag:1.6,life:.7,radius:.011},
  dust:{impact:4,trail:13,release:0,launch:.29,gravityScale:.04,drag:3,life:1.25,radius:.038},
  debris:{impact:3,trail:8,release:0,launch:.43,gravityScale:.74,drag:2.5,life:.84,radius:.019}
}
const kinds=new Map([['water','droplet'],['soil','dust'],['grass','debris']])
const zero=[0,0,0]
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)
const between=(x,a,b)=>Math.min(b,Math.max(a,x))
const pair=c=>JSON.stringify([c.surface,c.probe])
const check=(ok,k)=>{if(!ok) throw RangeError('spray '+k)}
const diff=(a,b,dt)=>a.map((x,i)=>(x-b[i])/dt)

// Separate streams prevent an added off-camera contact changing another spray's directions.
function stream(id,seed) {
  let h=seed>>>0
  for(let i=0;i<id.length;i++) h=Math.imul(h^id.charCodeAt(i),16777619)
  return ()=>((h=Math.imul(h,1664525)+1013904223)>>>0)/4294967296
}
function profile(config) {
  const {type}=config
  check(Object.hasOwn(defaults,type),'material type')
  const m={minSpeed:.16,spread:.055,inherit:.19,...defaults[type],...config}
  for(const k of ['minSpeed','spread','inherit',...Object.keys(defaults[type])])
    check(Number.isFinite(m[k])&&m[k]>=0,k)
  check(m.life>0&&m.radius>0,'life/radius')
  return m
}

export function createSpray(options={}) {
  const {seed=37,maxParticles=256,materials,wind=zero,gravity=9.81,maxSpeed=6}=structuredClone(options)
  check(Number.isSafeInteger(seed)&&Number.isSafeInteger(maxParticles)&&maxParticles>=0&&maxParticles<=65536,'budget/seed')
  check(vector(wind)&&Number.isFinite(gravity)&&gravity>=0&&Number.isFinite(maxSpeed)&&maxSpeed>0,'wind/gravity/speed')
  const configured=new Map()
  if(materials!=null) {
    check(Array.isArray(materials),'materials')
    for(const m of materials) {
      check(typeof m.surface==='string'&&m.surface&&!configured.has(m.surface),'surface')
      configured.set(m.surface,profile(m))
    }
  }
  const profiles=new Map([...kinds].map(([kind,type])=>[kind,profile({type})]))
  const material=s=>materials==null?profiles.get(s.kind):configured.get(s.id)
  const key=JSON.stringify([seed,maxParticles,materials,wind,gravity,maxSpeed])
  let previous=new Map(), poses=new Map(), live=[], lastTick=null

  // Closed-form motion for linear drag relative to a constant wind and constant gravity.
  function advance(p,dt) {
    const age=p.age+dt
    if(age>=p.life) return false
    const m=p.params, k=m.drag, a=k*dt
    const S=k?-Math.expm1(-a)/k:dt
    const T=a<1e-4?dt*dt*(.5-a/6+a*a/24):(dt-S)/k
    for(let i=0;i<3;i++) {
      const acceleration=(wind[i]-p.velocity[i])*k-(i===1?gravity*m.gravityScale:0)
      p.position[i]+=p.velocity[i]*dt+acceleration*T
      p.velocity[i]+=acceleration*S
    }
    p.age=age
    return p.position[1]>=p.floor
  }

  function step(frame,environment) {
    const {dt,tick}=frame
    check(Number.isFinite(dt)&&dt>0&&Number.isSafeInteger(tick)&&tick>=0&&(lastTick==null||tick>lastTick),'time')
    const surfaces=new Map(environment.surfaces.map(s=>[s.id,s]))
    const now=new Map(), active=new Map()
    const velocities=environment.velocities
    // In standalone playback no path velocity may be available. Track only pose values.
    if(!velocities) {
      for(const b of frame.bodies??[]) if(vector(b.position)) now.set(JSON.stringify([b.id]),[...b.position])
      for(const a of frame.actors??[]) for(const [joint,v] of Object.entries(a.joints??{}))
        if(vector(v)) now.set(JSON.stringify([a.id,joint]),[...v])
    }
    const edges=new Map()
    for(const e of environment.events??[]) {
      if(e.phase!=='enter'&&e.phase!=='exit') continue
      const id=pair(e)
      if(!edges.has(id)) edges.set(id,[])
      edges.get(id).push(e)
    }
    const final=new Map(environment.contacts.map(c=>[pair(c),c]))
    const ids=[...new Set([...edges.keys(),...final.keys()])].sort()
    live=live.filter(p=>advance(p,dt))
    let emitted=0,dropped=0
    for(const id of ids) {
      const contact=final.get(id), sequence=edges.get(id)??[]
      const source=contact??sequence[0], surface=surfaces.get(source.surface)
      const m=surface&&material(surface)
      if(!m) continue
      const prev=previous.get(id)
      const target=source.body?[source.body]:[source.actor,source.joint]
      const path=JSON.stringify(target)
      const speed=velocities?.[source.probe]??source.velocity
      const v=vector(speed)?speed:contact&&prev?diff(contact.position,prev.position,dt):
        now.has(path)&&poses.has(path)?diff(now.get(path),poses.get(path),dt):zero
      if(contact?.immersion===1&&!sequence.length) {
        active.set(id,{position:[...contact.position],credit:0})
        continue
      }
      const norm=Math.hypot(...v), scale=norm>maxSpeed?maxSpeed/norm:1
      const [vx,vy,vz]=v.map(n=>n*scale)
      const horizontal=Math.hypot(vx,vz)
      let credit=prev?.credit??0, begin=prev?0:null, serial=0
      function spawn(count,alpha,pos,power) {
        if(count===0) return
        const fit=Math.min(count,maxParticles-live.length)
        dropped+=count-fit
        const random=stream(JSON.stringify([id,tick,serial++]),seed)
        for(let i=0;i<fit;i++) {
          const angle=2*Math.PI*random(), x=Math.cos(angle),z=Math.sin(angle)
          const offset=Math.sqrt(random())*m.spread
          const kick=m.launch*Math.sqrt(power)*(.65+.7*random())
          const planar=kick*(.32+.44*random())
          const radius=m.radius*(.65+.7*random())
          const [left,back,right,front]=surface.bounds
          const p={
            id:JSON.stringify([source.surface,source.probe,tick,serial,i]),
            type:m.type,surface:source.surface,probe:source.probe,
            position:[between(pos[0]+x*offset,left,right),surface.y+radius,between(pos[2]+z*offset,back,front)],
            velocity:[vx*m.inherit+x*planar,kick,vz*m.inherit+z*planar],
            radius,age:0,life:m.life*(.7+.6*random()),floor:surface.y,params:m
          }
          emitted++
          if(advance(p,(1-alpha)*dt)) live.push(p)
        }
      }
      function sweep(end,pos) {
        if(begin==null||end<=begin||horizontal<=m.minSpeed) return
        const rate=horizontal*m.trail*dt
        const accrued=credit+(end-begin)*rate, count=Math.floor(accrued+1e-10)
        const budget=Math.min(count,maxParticles-live.length)
        for(let i=0;i<budget;i++) {
          const t=Math.min(end,begin+(i+1-credit)/rate)
          spawn(1,t,[pos[0]-v[0]*(end-t)*dt,pos[1],pos[2]-v[2]*(end-t)*dt],horizontal)
        }
        dropped+=count-budget
        credit=Math.max(0,accrued-count)
      }
      for(const edge of sequence) {
        const t=between(edge.alpha??1,0,1)
        if(edge.phase==='enter') {
          if(begin!=null) continue
          begin=t
          credit=0
          const impact=Math.max(0,-vy)+horizontal*.5
          if(impact>m.minSpeed && (source.kind!=='water'||edge.position[1]>=surface.y||contact?.immersion<1))
            spawn(Math.round(m.impact*impact),t,edge.position,impact)
        } else if(begin!=null) {
          sweep(t,edge.position)
          if(t>0&&vy>m.minSpeed) spawn(Math.round(m.impact*m.release*vy),t,edge.position,vy)
          begin=null
          credit=0
        }
      }
      if(contact) {
        sweep(1,contact.position)
        active.set(id,{position:[...contact.position],credit})
      }
    }
    previous=active
    poses=now
    lastTick=tick
    const particles=live.map(({params,floor,...p})=>({...p,position:[...p.position],
      velocity:[...p.velocity],opacity:1-(p.age/p.life)**2}))
    return {particles,emitted,dropped}
  }
  function snapshot() {
    return structuredClone({key,lastTick,live,poses:[...poses],previous:[...previous]})
  }
  function restore(saved) {
    check(saved?.key===key,'configuration mismatch')
    const s=structuredClone(saved)
    check(Array.isArray(s.live)&&s.live.length<=maxParticles&&s.live.every(p=>vector(p.position)&&vector(p.velocity)
      &&p.age>=0&&p.age<p.life&&p.params?.type===p.type),'particles')
    const tracks=new Map(s.previous), world=new Map(s.poses)
    previous=tracks
    poses=world
    live=s.live
    lastTick=s.lastTick
  }
  return {step,snapshot,restore}
}
