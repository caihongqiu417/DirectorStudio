// Y up. Positions, wind and time use m, m/s and s. No renderer dependency.
// Each probe is a rest-pose offset from the planted root, with a fractional
// height (in the tree's own frame), a physical capture radius and a leaf flag.
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v))
const num=(v,d=0)=>Number.isFinite(v)?v:d
const located=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z)
const still={x:0,y:0,z:0}
const defaults={wind:1,brush:1,impact:1,shedding:1,stiffness:1,friction:.24,actorResponse:1}
function phase(id){
  let h=2166136261
  for(const c of String(id))h=Math.imul(h^c.charCodeAt(0),16777619)
  return (h>>>0)*Math.PI/2147483648
}
function initialise(t){
  t.dx=t.dz=t.vx=t.vz=t.bx=t.by=t.bz=t.ux=t.uy=t.uz=0
  t.cx=t.cy=t.cz=t.flutter=t.cooldown=t.gust=t.wx=t.wy=t.wz=0
  t.reach=1
  t.nextSample=0;t.points=undefined;t.lastProbe=-Infinity
}

// Continuous displacement through the branch junctions. Kept in sync with
// the view's vertex function so a leaf starts at its moving attachment.
function pose(t,p,time,out){
  const h=clamp(p.h??p.y/t.height),base=h*h
  const arm=clamp(Math.sqrt(p.x*p.x+p.z*p.z)/t.radius),tip=arm*Math.min(1,h*5)
  const d2=(p.x-t.cx)**2+(p.y-t.cy)**2+(p.z-t.cz)**2
  const local=(.19*base+tip)*Math.exp(-d2/(t.reach*t.reach))
  const wave=tip*Math.sin(time*3.7+t.phase+p.y*1.15+p.x*.86+p.z*.6)
  out.x=p.x+t.dx*(base+tip*.32+wave*.16)+t.bx*local
  out.z=p.z+t.dz*(base+tip*.32+wave*.16)+t.bz*local
  out.y=p.y-(t.dx*p.x+t.dz*p.z)*h/t.height+
    t.by*local+t.flutter*(wave*.55+tip*.35*Math.sin(time*9+t.phase+p.z*3+p.x*4))
  return out
}

/** trees: [{id,x,y,z,height,radius,probes,evergreen?}]. probes may be lazy.
 * step() returns transient contact events. Consumers can use drag (0..1)
 * without allowing the foliage simulation to write into actor motion. */
export function createCanopy(options={}){
  const rules={...defaults},trees=[],leaves=[],contacts=[],reactions=new Map()
  const capacity=clamp(Math.floor(num(options.maxLeaves,256)),0,4096)
  const windAt=options.windAt??(()=>still)
  const samplePeriod=clamp(num(options.samplePeriod,1/15),0,.25)
  const seed=num(options.seed,347)>>>0
  let time=0,randomState=seed,previous=new Map(),activeHits=new Set()
  const random=()=>{randomState=(Math.imul(randomState,1664525)+1013904223)>>>0;return randomState/4294967296}
  function configure(values={}){
    for(const k of Object.keys(defaults))if(Number.isFinite(values[k]))
      rules[k]=clamp(values[k],k==='stiffness' ? .25 : 0,k==='friction'?1:4)
  }
  configure(options.rules)
  for(const item of options.trees??[]){
    if(!located(item)||!(item.height>0&&item.radius>0)||!Number.isFinite(item.height+item.radius))
      throw TypeError('canopy: expected a rooted tree with positive height and radius')
    const tree={...item,phase:phase(item.id)}
    initialise(tree)
    trees.push(tree)
  }
  function reset(){
    time=0;randomState=seed;previous.clear();activeHits.clear();reactions.clear()
    leaves.length=contacts.length=0
    for(const t of trees)initialise(t)
  }

  function drop(t,amount,source,nx,nz,power){
    if(!rules.shedding||leaves.length>=capacity)return
    const count=Math.min(capacity-leaves.length,Math.round(amount*rules.shedding*(t.evergreen ? .38 : 1)))
    if(!count)return
    const probes=t.points
    // Choose nearby actual foliage, never a random point inside the crown.
    const candidates=[]
    let near=Infinity
    for(const p of probes)if(p.leaf){
      const d=(source.x-p.x)**2+(source.y-p.y)**2+(source.z-p.z)**2
      near=Math.min(near,d)
      candidates.push({p,d})
    }
    const limit=near+Math.max(.45,t.radius*.55)**2
    const pool=candidates.filter(q=>q.d<=limit)
    if(!pool.length)return
    for(let i=0;i<count;i++){
      const p=pool[Math.floor(random()*pool.length)].p,q=pose(t,p,time,{})
      const a=random()*Math.PI*2,r=(.22+random()*.78)*power
      leaves.push({treeId:t.id,x:t.x+q.x,y:t.y+q.y,z:t.z+q.z,
        vx:nx*r+Math.cos(a)*.65,vy:random()*.8+.14*power,vz:nz*r+Math.sin(a)*.65,
        phase:a,size:(.08+random()*.085)*(t.evergreen ? .6 : 1),needle:!!t.evergreen,
        age:0,checkIn:0,life:clamp(t.height*2.6+5,8,42),settled:false,water:false})
    }
  }
  function falling(dt,wet){
    let n=0
    for(const p of leaves){
      p.age+=dt;p.life-=dt
      if(p.life<=0)continue
      if(!p.settled){
        const air=windAt(p.x,p.y,p.z)??still
        const wave=Math.sin(p.phase+p.age*4),blend=1-Math.exp(-dt*(1.8+wet))
        p.vx+=(num(air.x)*.68+.4*wave-p.vx)*blend
        p.vz+=(num(air.z)*.68+.28*Math.cos(p.phase+p.age*3)-p.vz)*blend
        p.vy+=(num(air.y)*.56-.86-wet*.46+wave*.35-p.vy)*(1-Math.exp(-dt*4.9))
        p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt
        // Surface queries can include terrain, stairs and bridge tests.
        // Sample more often as the leaf approaches a support.
        p.checkIn-=dt
        if(p.checkIn<=0){
          const s=options.surface?.(p.x,p.z)
          const floor=num(s?.height,num(s)),w=s?.water
          const level=num(w?.height,num(w?.y,num(w,-Infinity)))
          const ground=Math.max(floor,level)+.012
          if(p.y<=ground){
            p.y=ground;p.settled=true;p.water=level>floor;p.normal=p.water?null:s?.normal
            p.vx=p.vy=p.vz=0
            p.life=Math.min(p.life,p.water?1.3:2.7)
          }else p.checkIn=Math.min(.08,(p.y-ground)*.4/(1+Math.abs(p.vy)),.15/(1+Math.abs(p.vx)+Math.abs(p.vz)))
        }
      }
      leaves[n++]=p
    }
    leaves.length=n
  }

  function probes(t){
    t.lastProbe=time
    return t.points??=typeof t.probes==='function'?t.probes():t.probes??[]
  }
  // Look a fraction of a stride ahead at head and shoulder height. This
  // predicts posture only. Friction and shedding still require real contact.
  function anticipate(b,dx,dy,dz,pad){
    if(!b.look||b.speed<.08)return
    const high=clamp((dy+b.radius-b.height*.49)/(b.height*.24))
    if(!high)return
    const ahead=clamp(dx*b.nx+dz*b.nz,0,b.look)
    const gap=Math.hypot(dx-b.nx*ahead,dz-b.nz*ahead,Math.max(0,dy+b.radius-b.height))
    const front=dx*b.sin+dz*b.cos
    const side=dx*b.cos-dz*b.sin
    const proximity=clamp((pad-gap)/(.7*pad))
    const score=high*proximity*(1-.25*ahead/b.look)*clamp(1+front/(pad*.86))
    if(score>b.score){
      b.score=score
      b.side=side
      b.high=high
    }
  }

  function react(b,dt){
    let r=reactions.get(b.id)
    if(!r&&!b.score)return
    if(!r){
      r={id:b.id,side:b.side<0?-1:1,lean:0,turn:0,duck:0,guard:0}
      reactions.set(b.id,r)
    }
    // Hold the chosen hand through a cluster of twigs. Switching at every
    // change of nearest vertex causes an alternating left/right guard.
    if(b.score&&r.guard<.05&&Math.abs(b.side)>.025)r.side=Math.sign(b.side)
    const amount=clamp(b.score*rules.actorResponse*b.weight*(.62+.28*b.speed))
    const blend=(from,to,attack,release)=>from+(to-from)*(1-Math.exp(-dt/(Math.abs(from)<Math.abs(to)?attack:release)))
    r.lean=blend(r.lean,r.side*.19*amount,.082,.17)
    r.turn=blend(r.turn,-r.side*.25*amount,.095,.19)
    r.duck=blend(r.duck,.32*amount*b.high,.065,.165)
    r.guard=blend(r.guard,amount*b.high,.094,.172)
    if(!amount&&Math.max(Math.abs(r.lean),Math.abs(r.turn),r.duck,r.guard)<.001)reactions.delete(b.id)
  }
  // Vertical capsule / sphere against occupied cells on the actual model.
  // A high crown does not brush a walker below it.
  const q={}
  function touch(t,b){
    const x=b.x-t.x,y=b.y-t.y,z=b.z-t.z
    if(x*x+z*z>(t.radius+b.radius+t.height*.22+b.look)**2||
      y>t.height*1.3+b.radius||y+b.span+b.radius< -t.height*.25)return
    let best=0,source,nx=0,nz=0
    const motion=1.5*Math.hypot(t.dx,t.dz)+1.2*Math.hypot(t.bx,t.bz)
    const lift=Math.hypot(t.dx,t.dz)*t.radius/t.height+1.2*Math.abs(t.by)+t.flutter
    for(const p of probes(t)){
      const padding=b.radius+p.radius
      if(p.y>y+b.span+padding+lift||p.y<y-padding-lift||
        Math.abs(p.x-x)>padding+motion+b.look||Math.abs(p.z-z)>padding+motion+b.look)continue
      pose(t,p,time,q)
      const dx=q.x-x,dz=q.z-z,dy=q.y-clamp(q.y,y,y+b.span)
      if(b.actor)anticipate(b,dx,q.y-y,dz,padding)
      const r=b.radius+p.radius,dist2=dx*dx+dz*dz+dy*dy
      if(dist2>=r*r)continue
      const depth=1-Math.sqrt(dist2)/r
      if(depth>best){
        best=depth;source=p;nx=dx;nz=dz
      }
    }
    if(!source)return
    if(b.actor){
      const drag=clamp(rules.friction*best*(source.leaf ? .67 : 1))
      pose(t,source,time,q)
      contacts.push({actorId:b.id,treeId:t.id,drag,part:source.leaf?'leaf':'wood',
        speed:b.speed,x:t.x+q.x,y:t.y+q.y,z:t.z+q.z})
      if(b.speed<.08||t.cooldown>0)return
      nx=nx*.35+b.nx;nz=nz*.35+b.nz
    }else if(Math.hypot(x,z)>.01){
      nx=-x;nz=-z
    }
    const len=Math.hypot(nx,nz)
    if(len<1e-5){nx=Math.cos(t.phase);nz=Math.sin(t.phase)}
    else {nx/=len;nz/=len}
    const power=Math.min(4,b.strength*(.3+.7*best))
    if(!power)return
    if(b.actor)t.cooldown=.27
    // Momentum travels up the trunk. The compliant branch nearest the
    // disturbance has an additional, shorter, faster mode.
    const push=power*Math.min(1.4,t.height*.32)
    t.vx+=nx*push;t.vz+=nz*push
    t.cx=source.x;t.cy=source.y;t.cz=source.z
    t.reach=Math.max(.6,Math.min(t.radius*1.4,b.radius*1.2+.65))
    t.ux+=nx*power*3.7;t.uz+=nz*power*3.7;t.uy+=power*(b.actor ? .9 : 1.85)
    drop(t,b.actor?1+power*3:3+power*8,source,nx,nz,power*1.8)
  }

  function inputs(actors,hits,dt,procedural){
    const result=[],next=new Map(),seen=new Set()
    for(const a of actors)if(located(a)){
      const id=a.id??next.size,last=previous.get(id)
      next.set(id,{x:a.x,z:a.z})
      const vx=num(a.vx,last?(a.x-last.x)/dt:0),vz=num(a.vz,last?(a.z-last.z)/dt:0)
      const speed=Math.hypot(vx,vz),radius=clamp(num(a.radius,.4),.04,3)
      if(!rules.brush||speed>35||!rules.actorResponse||!procedural)reactions.delete(id)
      if(!rules.brush||speed>35)continue
      const height=Math.max(.1,num(a.height,1.84)),yaw=num(a.yaw,Math.atan2(vx,vz))
      const busy=a.action==='cast'||a.action==='hit'||a.action==='sweep'
      const weight=busy?0:clamp(num(a.canopyWeight,1))
      result.push({actor:true,id,x:a.x,y:a.y+radius,z:a.z,radius,
        height,sin:Math.sin(yaw),cos:Math.cos(yaw),score:0,side:0,high:0,weight,
        look:procedural&&rules.actorResponse&&weight?Math.min(.44,speed*.16):0,
        span:Math.max(0,height-2*radius),speed,
        nx:vx/(speed||1),nz:vz/(speed||1),strength:Math.min(.95,speed*.26)*rules.brush})
    }
    for(const id of reactions.keys())if(!next.has(id))reactions.delete(id)
    previous=next
    for(const h of hits)if(located(h)&&h.radius>0&&Number.isFinite(h.radius)){
      const id=h.id??h
      if(!seen.has(id)&&!activeHits.has(id)&&h.strength>0&&rules.impact)
        result.push({x:h.x,y:h.y,z:h.z,radius:h.radius,span:0,look:0,strength:num(h.strength)*rules.impact})
      seen.add(id)
    }
    activeHits=seen
    return result
  }
  function step(dt,{actors=[],hits=[],weather={},config={}}={}){
    if(!Number.isFinite(dt)||dt<0||dt>10)throw RangeError('canopy: dt in seconds must be in [0,10]')
    contacts.length=0
    if(!dt)return contacts
    const wet=clamp(num(weather.rain)*.55+num(weather.snow)*.85)
    const bodies=inputs(actors,hits,dt,config?.procedural!==false)
    const steps=Math.ceil(dt*90),h=dt/steps
    for(const t of trees){
      t.cooldown-=dt
      if(t.points&&time-t.lastProbe>1)t.points=undefined
      for(const b of bodies)touch(t,b)
      if(time>=t.nextSample){
        const v=windAt(t.x,t.y+t.height*.76,t.z)??still
        t.wx=num(v.x);t.wy=num(v.y);t.wz=num(v.z)
        t.nextSample=time+samplePeriod*(time===0?t.phase/(2*Math.PI):1)
      }
      const speed=Math.hypot(t.wx,t.wz),gust=speed*rules.wind
      const load=1-.34*wet
      const strength=Math.min(.095,gust*.012)*load*t.height/(speed||1)
      const w=clamp(12/Math.sqrt(t.height),2.7,8)*Math.sqrt(rules.stiffness)*load
      const k=w*w,d=w*(.58+.26*wet),bk=140*rules.stiffness,bd=8.2*Math.sqrt(rules.stiffness)
      const tx=t.wx*strength,tz=t.wz*strength
      for(let i=0;i<steps;i++){
        t.vx+=((tx-t.dx)*k-t.vx*d)*h;t.vz+=((tz-t.dz)*k-t.vz*d)*h
        t.dx+=t.vx*h;t.dz+=t.vz*h
        t.ux-=(t.bx*bk+t.ux*bd)*h;t.uy-=(t.by*bk+t.uy*bd)*h;t.uz-=(t.bz*bk+t.uz*bd)*h
        t.bx+=t.ux*h;t.by+=t.uy*h;t.bz+=t.uz*h
        const limit=Math.max(1,Math.hypot(t.dx,t.dz)/(t.height*.145))
        t.dx/=limit;t.dz/=limit
        const max=Math.max(1,Math.hypot(t.bx,t.by,t.bz)/Math.min(.62,t.height*.16))
        t.bx/=max;t.by/=max;t.bz/=max
      }
      const flutter=Math.min(.09,(gust+Math.abs(t.wy)*rules.wind)*.014*load)
      t.flutter+=(flutter-t.flutter)*(1-Math.exp(-dt*7))
      if(gust>6&&rules.shedding&&leaves.length<capacity){
        t.gust+=dt*(gust-6)*.2
        if(t.gust>=1){
          t.gust%=1
          probes(t)
          drop(t,2,{x:0,y:t.height*.72,z:0},t.wx/speed,t.wz/speed,1)
        }
      }
    }
    for(const b of bodies)if(b.actor)react(b,dt)
    for(let i=0;i<steps&&leaves.length;i++)falling(h,wet)
    time+=dt
    return contacts
  }
  return {trees,leaves,contacts,reactions,step,reset,configure,get time(){return time},
    get rules(){return {...rules}},sample:(t,p,out={})=>pose(t,p,time,out)}
}
