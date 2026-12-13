// World coordinates in metres, Y up. Positive offsets are displaced rims.
// depth is the limiting indentation of a sole, rim a ratio, recovery in seconds.
const defaults={
  snow:{depth:.070,rim:.26,recovery:32},
  sand:{depth:.038,rim:.34,recovery:14},
  mud:{depth:.055,rim:.40,recovery:22},
  soil:{depth:.014,rim:.27,recovery:10}
}
const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n))
const num=(n,b=0)=>Number.isFinite(n)?n:b
const smooth=n=>{n=clamp(n);return n*n*(3-2*n)}
const valid=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
function bounded(n,min,max){
  if(!Number.isFinite(n)||n<min||n>max)throw RangeError('groundprint: invalid rule')
  return n
}

function flooded(s){
  const w=s?.water
  if(w===true)return true
  const level=num(w?.height,num(w?.y,num(w,-Infinity)))
  return num(w?.depth,level-s?.height)>.002
}

// Dimensionless signed relief. Reused by portable CPU queries and the stage.
export function profile(m,x,z){
  let dx=x-m.x,dz=z-m.z
  if(Math.abs(dx)>m.extent||Math.abs(dz)>m.extent)return 0
  if(m.kind==='hit'){
    const q=Math.sqrt(dx*dx+dz*dz)/m.radius
    if(q>1)return 0
    // Break the lip a little in world space, keeping zero displacement at the edge.
    const grain=Math.sin(x*29+z*13)*Math.sin(z*38-x*9)
    return -smooth(1-q/.8)+m.rim*smooth(1-Math.abs(q-.81)/.19)*(1+.17*grain)
  }
  if(m.kind==='drag'){
    const u=clamp((dx*m.dx+dz*m.dz)*m.invLength2)
    dx-=m.dx*u;dz-=m.dz*u
    const q=Math.sqrt(dx*dx+dz*dz)/.066
    return -smooth((1-q)/.6)+m.rim*smooth(1-Math.abs(q-1.13)/.38)
  }
  const across=(dx*m.c-dz*m.s)*m.side,along=dx*m.s+dz*m.c
  // Rounded forefoot, narrower heel and a recessed instep toward the inside.
  const inset=smooth(1-Math.abs(along+.028)/.062)
  const u=across-.009*inset
  const half=.051+.012*smooth((along+.07)/.11)-.010*inset
  const v=along-clamp(along,-.081,.081)
  const q=Math.sqrt(u*u+v*v)/half
  if(q>1.72)return 0
  const tread=.92+.08*Math.cos(140*(along+.5*Math.abs(across)))
  return -smooth((1.14-q)/.52)*(1-.44*inset)*tread+
    m.rim*smooth(1-Math.abs(q-1.30)/.42)
}

// Superpose by maximum compression. Crossing tracks never dig an unbounded
// hole, nor does a trailing ridge lift a previously compressed sole.
function relief(marks,x,z){
  let down=0,up=0
  for(const m of marks){
    const h=profile(m,x,z)*m.depth
    down=Math.min(down,h);up=Math.max(up,h)
  }
  return down<0?down:up
}

function readRules(options){
  const stride=bounded(options.stepLength??.62,.18,2)
  const contact=bounded(options.contact??.065,.001,.3)
  const limit=bounded(options.maxMarks??96,0,512)
  const radiusLimit=bounded(options.maxRadius??1.6,.1,4)
  if(!Number.isInteger(limit))throw RangeError('groundprint: maxMarks')
  const rules=new Map()
  for(const key of new Set([...Object.keys(defaults),...Object.keys(options.materials??{})])){
    const custom=options.materials?.[key]
    if(custom===false)continue
    const rule={...defaults.soil,...defaults[key],...custom}
    bounded(rule.depth,0,.2);bounded(rule.rim,0,1);bounded(rule.recovery,.01,3600)
    if(rule.depth)rules.set(key,rule)
  }
  return {stride,contact,limit,radiusLimit,rules,footsteps:bounded(options.footsteps??1,0,4),
    impacts:bounded(options.impacts??1,0,4)}
}

export function createGroundprint(options={}){
  const surface=options.surface??(()=>({height:0,material:'soil'}))
  let config={...options,...options.rules}
  let {stride,contact,limit,radiusLimit,rules,footsteps,impacts}=readRules(config)
  function setRules(changes={}){
    const next={...config,...changes}
    const parsed=readRules(next)
    ;({stride,contact,limit,radiusLimit,rules,footsteps,impacts}=parsed)
    config=next
    reset()
  }
  let actors=new Map(),time=0,revision=0,rain=0,snow=0
  const marks=[]
  const accepts=site=>Number.isFinite(site?.height)&&rules.has(site.material)&&!flooded(site)&&num(site.normal?.y,1)>.48

  function press(point,site,kind,load,shape){
    if(!limit||!accepts(site)||!(load>0))return
    const material=site.material,rule=rules.get(material)
    const wet=material==='soil'?1+1.45*rain:material==='mud'?1+.15*rain:1
    const multiplier=kind==='hit'?2:kind==='drag'?.64:1
    const depth=rule.depth*wet*multiplier*(1-Math.exp(-load))
    const mark={kind,x:point.x,z:point.z,y:site.height,material,depth,initial:depth,
      age:0,rim:rule.rim,recovery:rule.recovery,...shape}
    if(marks.length===limit)marks.shift()
    marks.push(mark);revision++
    return mark
  }
  function sole(p,site,yaw,side,load){
    return press(p,site,'foot',load,{extent:.2,side,c:Math.cos(yaw),s:Math.sin(yaw),yaw})
  }
  function actor(a,id,dt,next){
    if(!footsteps||!valid(a)||a.grounded===false)return
    const prior=actors.get(id)
    const old=prior&&distance(a,prior)<Math.min(1.5,.14+dt*11)?prior:null
    const speed=Math.hypot(num(a.vx,old?(a.x-old.x)/dt:0),num(a.vz,old?(a.z-old.z)/dt:0))
    const yaw=num(a.yaw,Math.atan2(num(a.vx),num(a.vz)))
    const load=footsteps*(.72+.21*Math.min(6,speed)+.16*clamp(-num(a.vy),0,5))
    const state={x:a.x,z:a.z,side:old?.side??-1,travel:old?.travel??0}
    if(a.feet?.length){
      state.feet=[]
      for(let k=0;k<Math.min(a.feet.length,8);k++){
        const p=a.feet[k]
        if(!valid(p)||!Number.isFinite(p.y))continue
        const site=surface(p.x,p.z)
        if(!accepts(site)||Math.abs(p.y-site.height)>contact)continue
        const last=old?.feet?.[k],d=last?distance(last,p):Infinity
        let mark=last?.mark
        if(!last||d>Math.min(.56,.09+dt*9)||last.material!==site.material){
          mark=sole(p,site,yaw,k%2?1:-1,load)
        }else if(d>=.032){
          const dx=p.x-last.x,dz=p.z-last.z
          mark=press(last,site,'drag',load+Math.min(1,d/dt*.18),
            {dx,dz,extent:d+.105,invLength2:1/(d*d)})
        }else{
          if(mark&&marks.includes(mark)){mark.depth=mark.initial;mark.age=0}
          state.feet[k]=last
          continue
        }
        state.feet[k]={x:p.x,z:p.z,mark,material:site.material}
      }
    }else{
      // No foot tracking: sample travelled arc length, not the host tick rate.
      const site=surface(a.x,a.z)
      if(!accepts(site)||Math.abs(num(a.y,site.height)-site.height)>contact+.035)return
      const travel=old&&!old.feet?distance(a,old):0
      let at=old&&!old.feet?stride-state.travel:0
      while(at<=travel+1e-9){
        const u=travel>0?at/travel:1
        const x=a.x+(1-u)*((old?.x??a.x)-a.x)+state.side*.102*Math.cos(yaw)
        const z=a.z+(1-u)*((old?.z??a.z)-a.z)-state.side*.102*Math.sin(yaw)
        const ground=surface(x,z)
        if(ground&&Math.abs(ground.height-site.height)<.24+travel)
          sole({x,z},ground,yaw,state.side,load)
        state.side*=-1;at+=stride
      }
      state.travel=Math.max(0,stride+travel-at)
    }
    next.set(id,state)
  }
  function step(dt,input={}){
    if(!Number.isFinite(dt)||dt<0)throw RangeError('groundprint: dt')
    if(!dt)return marks
    time+=dt
    rain=clamp(num(input.weather?.rain));snow=clamp(num(input.weather?.snow))
    for(let i=marks.length-1;i>=0;i--){
      const m=marks[i]
      m.age+=dt*(1+rain*1.8+snow*4)
      if(m.age>=m.recovery){marks.splice(i,1);revision++;continue}
      m.depth=m.initial*smooth(1-m.age/m.recovery)
    }
    const next=new Map()
    for(const [i,a] of (input.actors??[]).entries())actor(a,a?.id??i,dt,next)
    actors=next
    for(const p of input.hits??[]){
      if(!valid(p))continue
      const site=surface(p.x,p.z)
      if(!accepts(site))continue
      const r=clamp(num(p.radius,.55),0,radiusLimit),h=Math.abs(num(p.y,site.height)-site.height)
      if(h>=r)continue
      const radius=Math.sqrt(r*r-h*h)
      if(radius<.05)continue
      press(p,site,'hit',impacts*num(p.strength,1)*1.35*radius/r,{radius,extent:radius})
    }
    return marks
  }
  function sample(x,z){
    const site=surface(x,z)
    const offset=accepts(site)?relief(marks,x,z):0
    return {height:num(site?.height)+offset,offset,material:site?.material}
  }
  function reset(){marks.length=0;actors.clear();revision++;time=rain=snow=0}
  return {step,sample,setRules,marks,profile,accepts,reset,dispose:reset,get time(){return time},get revision(){return revision}}
}
