// Optional two-sided rehearsal. Coordinates are metres, Y up, +Z forward.
// The shot list is the clock: no per-engine physics state, no hit simulation.
import {directing} from './action.mjs'

const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(x,hi))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
const bearing=(p,q)=>Math.atan2(q.x-p.x,q.z-p.z)
const delta=(from,to)=>Math.atan2(Math.sin(to-from),Math.cos(to-from))
const rootRadius=4.07 // leave 0.73 m for the trailing leg on the 4.8 m floor
const clearance=1.56

// A crowded side gets up to two ranks of four. Reserve a 1.56 m gap in
// depth between ranks and laterally between neighbours in each rank. The
// rectangles and the circular floor are convex, so even steps with different
// takeoff times keep the gap throughout the cue, including across cuts.
function rankMark(count,slot,spread){
  const front=count<=3?count:Math.ceil(count/2)
  const rear=slot>=front
  const width=rear?count-front:front
  const column=rear?slot-front:slot
  const pitch=width===4?2.12:width===3?2.27:2.65
  const z=((width-1)/2-column)*pitch
  const frontLimit=1.56
  const near=rear?frontLimit+clearance:.84
  const far=!rear&&count>front?frontLimit:3.93
  const half=(pitch-clearance)/2
  const edge=Math.sqrt(rootRadius**2-near**2)
  const low=column===width-1?-edge:z-half
  const high=column===0?edge:z+half
  const depth=rear?3.3:count>front?1.3:2.45
  const home=clamp(depth*spread,near+.1,Math.min(far,Math.sqrt(rootRadius**2-z*z))-.1)
  return {near,far,low,high,home,z}
}

function formation(cast,spread){
  const teams=cast.map((c,i)=>c.team??(i%2?'void':'dawn'))
  const left=teams.includes('dawn')?'dawn':teams[0]
  const sizes=new Map()
  for(const team of teams)sizes.set(team,(sizes.get(team)||0)+1)
  const expanded=Math.max(...sizes.values())>2
  return teams.map((team,i)=>{
    const flank=team===left?-1:1
    if(expanded){
      const slot=teams.slice(0,i).filter(t=>t===team).length
      const mark=rankMark(sizes.get(team),slot,spread)
      return {team,flank,mark,lane:mark.z<0?-1:1,home:mark.home,x:flank*mark.home,z:mark.z,
        partner:teams.findIndex(t=>t!==team),yaw:-flank*Math.PI/2}
    }
    const lane=teams.indexOf(team)===i?1:-1
    const home=clamp((lane===1?2.52:3.59)*spread,1.96,3.86)
    const foe=teams.findIndex(t=>t!==team)
    return {team,flank,lane,home,x:flank*home,z:lane*1.27,
      partner:foe<0?i^1:foe,yaw:-flank*Math.PI/2}
  })
}

function opponent(poses,i,a,b){
  if(poses[i].down&&i!==a)return poses[i].partner
  if(i===a)return b
  if(i===b)return a
  // Cover the unused line. The other two performers keep each other in
  // view instead of both turning towards an ally who happens to be casting.
  const j=poses.findIndex((p,j)=>j!==a&&j!==b&&!p.down&&p.team!==poses[i].team)
  if(j>=0)return j
  return poses[a].team!==poses[i].team?a:b
}

// Team-mates can exchange a glance over the shoulder while still covering
// the arena. Keep some of the turn for the eyes and upper body.
function headingTo(p,q){
  if(p.down)return p.yaw
  const yaw=bearing(p,q)
  if(p.team!==q.team)return yaw
  const center=-p.flank*Math.PI/2
  return center+clamp(delta(center,yaw),-.86,.86)
}

function travel(p,q,actor,target,d,info,index){
  const {release,arrival,kind,result,side,strength}=info
  const heading=headingTo(p,q),fx=Math.sin(heading),fz=Math.cos(heading)
  const {flank,lane}=p
  let dx=0,dz=0,lift=0,land=d,peak=0
  const advance=(meters,drift=0)=>{
    dx=fx*meters+fz*drift
    dz=fz*meters-fx*drift
  }
  const move=(start,end,height=0)=>{
    lift=clamp(start,0,d)
    land=clamp(end,lift,d)
    // A clipped jump has a shorter flight, never a faster teleport.
    peak=Math.min(height,1.65*(land-lift)**2)
  }
  if(p.down&&!actor)return {dx,dz,lift,land,peak,heading}
  if(actor){
    if(kind==='cast'||kind==='drive'){
      const leap=(info.leap??(kind==='cast'&&index%3===1))&&release>.33&&d-release>.26
      if(leap){
        move(Math.max(.14,release-.41),Math.min(d-.22,release+.39),.78*strength)
        advance(1.83*strength,.18*side)
      }else{
        move(Math.max(.06,release-.49),release+.23)
        advance((kind==='drive'?.98:.78)*strength,.19*side)
      }
      if(Math.abs(p.x)<1.52)dz+=lane*(Math.abs(p.z)<1.38?.74:-.74)
    }else if(kind==='evade'){
      move(release-.4,release+.19,.21)
      advance(-.72,.8*side)
    }else if(kind!=='talk'){
      move(.06,Math.min(.68,d*.66))
      advance(kind==='charge'?-.32:.36,.18*side)
    }
  }else if(target){
    if(kind==='cast'&&result==='miss'){
      move(arrival-.43,arrival+.14,.23)
      // Leave the line of flight before the spell arrives.
      dz=lane*(Math.abs(p.z)<1.51?1.32:-1.31)
      dx=flank*.25
    }else if(kind==='cast'&&result==='hit'){
      move(arrival,arrival+.47,.235*strength)
      advance(-1.23*strength,.17*side)
      if(Math.abs(p.x)>3.34)dz+=lane*(Math.abs(p.z)<1.5?.63:-.63)
    }else if(kind==='cast'&&result==='block'){
      move(arrival-.62,arrival-.05)
      advance(.36*strength,.15*side)
    }
  }else{
    // Each covering performer changes ground at a different point of the
    // exchange. Restore space for the next entry after a long advance.
    const early=flank===(index%2?1:-1)
    const start=early?.09:.46
    move(d*start,Math.min(d*.95,d*start+.69))
    if(p.mark){
      const depth=p.home+(early?-.28:.18)
      dx=flank*clamp(depth-Math.abs(p.x),-.58,.58)
      dz=clamp(p.mark.z+lane*(early?.18:-.18)-p.z,-.38,.38)
    }else{
      const depth=clamp(p.home+(early?-.68:.12),1.46,3.83)
      dx=flank*clamp(depth-Math.abs(p.x),-.58,.58)
      dz=lane*clamp((early?1.64:1.04)-Math.abs(p.z),-.38,.38)
    }
  }
  // Distinct lanes give the two partners room for the sleeves and a landing.
  // Bound travel, including repeated casts, to the level part of the floor.
  const limit=(land-lift)*(peak?3.35:1.54)
  if(p.mark){
    const {near,far,low,high}=p.mark
    const z=clamp(p.z+dz,low,high)
    const x=flank*clamp(flank*(p.x+dx),near,Math.min(far,Math.sqrt(rootRadius**2-z*z)))
    const scale=Math.min(1,limit/(Math.hypot(x-p.x,z-p.z)||1))
    return {dx:(x-p.x)*scale,dz:(z-p.z)*scale,lift,land,peak,heading,load:!(target&&result==='hit')}
  }
  const scale=Math.min(1,limit/(Math.hypot(dx,dz)||1))
  const x=flank*clamp(flank*(p.x+scale*dx),1.02,3.93)
  const z=lane*clamp(lane*(p.z+scale*dz),.76,2.32)
  const edge=Math.min(1,rootRadius/Math.hypot(x,z))
  dx=x*edge-p.x
  dz=z*edge-p.z
  return {dx,dz,lift,land,peak,heading,load:!(target&&result==='hit')}
}

function sampleStep(p,path,t,d){
  const {dx,dz,lift,land,peak,heading}=path
  const distance=Math.hypot(dx,dz)
  const phase=distance||peak?clamp((t-lift)/Math.max(.001,land-lift)):0
  const flight=4*phase*(1-phase)
  const air=flight*peak
  const progress=peak?phase:ease(phase)
  const swing=[0,1].map(j=>{
    // Move the foot on the travelling side first. During a leap both feet
    // leave the ground; the front knee folds while the other foot trails.
    const side=dx*Math.cos(heading)-dz*Math.sin(heading)
    const forward=dx*Math.sin(heading)+dz*Math.cos(heading)
    const first=Math.abs(side)>.4*Math.abs(forward)?side>=0:forward>=0
    const lead=first===(j===0)
    const u=peak?phase:clamp(phase*2-(lead?0:1))
    const foot=peak?u:ease(u)
    const turn=delta(p.soles[j],heading)
    const pivot=(lift>=.44||!distance)&&Math.abs(turn)>.24
    const rotate=pivot?clamp((t-.045-.18*j)/.18):u
    const yaw=p.soles[j]+turn*ease(rotate)*(distance||pivot?1:0)
    const pivotY=pivot?.057*Math.sin(Math.PI*rotate)**2:0
    const heel=.109*clamp(distance/.64)*Math.sin(Math.PI*u)**1.5
    const tuck=peak?flight**2*clamp(peak/.42):0
    const trail=tuck*(lead?.13:-.26)
    return {phase:pivot&&rotate>0&&rotate<1?rotate:u,
      x:dx*(foot-progress)+trail*Math.sin(heading),
      z:dz*(foot-progress)+trail*Math.cos(heading),
      y:pivotY+(peak?tuck*(lead?.34:.17):heel),
      pitch:tuck*(lead?.24:.64),yaw}
  })
  const sink=(at,rise,fall)=>ease(1-Math.abs(t-at)/(t<at?rise:fall))
  const load=peak&&path.load?sink(lift-.09,.19,.12)*ease(t/.15):0
  const catchStep=peak?sink(land+.083,.115,.32)*ease((d-t)/.16):0
  return {x:p.x+dx*progress,z:p.z+dz*progress,air,team:p.team,lane:p.lane,
    step:{swing,phase,distance,forward:Math.sign(dx*Math.sin(heading)+dz*Math.cos(heading)),load,catchStep,
      ...(peak?{peak,airborne:air>0,takeoffAge:t-lift,landingAge:t-land}:{})},
    yaw:p.yaw,partner:p.partner}
}

export function battleAt(take,frame,spread){
  const ids=take.cast.map(c=>c.id)
  let poses=formation(take.cast,spread)
  for(const [n,c] of take.cues.entries()){
    const a=ids.indexOf(c.actor),b=ids.indexOf(c.target)
    const d=c.frames/take.fps,t=clamp((frame-c.frame)/take.fps,0,d)
    const info=directing(take,c)
    const {release,arrival,result,side,kind,strength}=info
    const rivals=poses.map((_,i)=>opponent(poses,i,a,b))
    if(!n)for(const [i,p] of poses.entries()){
      p.partner=rivals[i]
      p.yaw=headingTo(p,poses[p.partner])
      p.soles=[p.yaw,p.yaw]
    }
    const current=poses.map((p,i)=>{
      const path=travel(i===a?{...p,down:false}:p,poses[rivals[i]],i===a,i===b,d,info,n)
      return sampleStep(p,path,t,d)
    })
    for(const [i,p] of current.entries()){
      const start=poses[i],other=rivals[i],q=current[other]
      const time=Math.max(.01,Math.min(.43,d*.7,i===a?release:.43))
      const turn=ease(t/time),eyes=ease(t/(time*.72))
      const held=start.down&&i!==a
      const yaw=headingTo({...start,down:held,x:p.x,z:p.z},{...q,team:poses[other].team})
      p.yaw=start.yaw+delta(start.yaw,yaw)*turn
      const weights=poses.map(()=>0)
      weights[start.partner]+=1-eyes
      weights[other]+=eyes
      p.partner=eyes>.5?other:start.partner
      const gaze=held?0:clamp((start.gaze||0)*(1-eyes)+delta(start.yaw,bearing(p,q))*eyes-
        delta(start.yaw,p.yaw),-1.13,1.13)
      p.look={weights,distance:Math.hypot(p.x-q.x,p.z-q.z),yaw:gaze,turn:.45*gaze}
      const soles=p.step.swing.map(foot=>foot.yaw)
      for(const foot of p.step.swing)foot.yaw=delta(p.yaw,foot.yaw)
      // A takedown belongs to the confirmed target only. Carry the landing
      // mark across cuts; a subsequent acting cue brings the performer up.
      const fallen=i===b&&kind==='cast'&&result==='hit'&&info.down&&t>=arrival
      const end=Math.max(.001,d-arrival)
      const down=held?1:fallen?ease(((t-arrival)/Math.min(.71,end)-.41)/.59):
        start.down?1-ease(t/Math.min(.55,d)):0
      const knee=held?1:fallen?ease((t-arrival)/Math.min(.45,end)):
        start.down?1-ease(t/Math.min(.46,d)):0
      p.down=down
      const base={kind:'ready',t,duration:d,accent:release,side:i%2?1:-1,strength:.8,
        stance:1,fantasy:true,air:p.air,phase:i*1.59,down,knee}
      p.kinetics=base
      if(i===a&&kind!=='talk')p.kinetics={...base,kind,side,strength,form:n%3,leap:!!p.step.peak}
      if(i===b&&kind==='cast'){
        if(result==='miss'||result==='block'){
          const offset=Math.max(0,arrival-(result==='miss'?.55:.7))
          if(t>=offset)p.kinetics={...base,kind:result==='miss'?'evade':'brace',
            t:t-offset,accent:arrival-offset,duration:d-offset,side:-side,strength}
        }else if(result==='hit'&&t>=arrival&&d>arrival){
          p.kinetics={...base,kind:'impact',t:t-arrival,accent:0,
            duration:d-arrival,side:-side,strength}
        }
      }
      poses[i]={...start,x:p.x,z:p.z,yaw:p.yaw,partner:p.partner,soles,gaze,down}
    }
    if(frame<c.frame+c.frames||n===take.cues.length-1)return current
  }
  return poses
}
