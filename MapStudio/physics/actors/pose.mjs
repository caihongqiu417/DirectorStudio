import {add,sub,mul,flat,dist,len,unit,dot,cross,mix,clamp,ease,rotate,axisAngle} from './math.mjs'
import {sides,hip,back,local,world,pinWeight,sole} from './contacts.mjs'
import {aboveEdge,clearKnee,steer} from './clearance.mjs'
import {rollToe} from './roll.mjs'
import {clearBack,backContact} from './support.mjs'

const up=[0,1,0]
const reject=(v,n)=>sub(v,mul(n,dot(v,n)))
const atY=(v,y)=>[v[0],y,v[2]]
const offset=(j,d)=>Object.fromEntries(Object.entries(j).map(([key,p])=>[key,add(p,d)]))

// Transfer the original bending plane to the new chord. Clamp unreachable
// targets to the chain annulus and measure the remaining error afterwards.
function solve(j,a,b,c,target,forward) {
  if(!j[a]||!j[b]||!j[c]) return
  const upper=dist(j[a],j[b]),lower=dist(j[b],j[c])
  if(Math.min(upper,lower)<1e-7) return
  const old=unit(sub(j[c],j[a])),goal=sub(target,j[a]),n=unit(goal,old)
  const d=clamp(len(goal),Math.abs(upper-lower)+1e-8,upper+lower)
  const along=(upper*upper-lower*lower+d*d)/(2*d)
  const bend=Math.sqrt(Math.max(0,upper*upper-along*along))
  let pole=reject(sub(j[b],j[a]),old)
  // Preserve the captured pole on a nearly straight leg unless the edit
  // actually creates extra bend. Reorienting it for a submillimetre ankle
  // correction can send the knee across the extension axis for one frame.
  if(forward&&bend>len(pole)+.003&&dist(j[c],target)>1e-6){
    const guide=unit(reject(forward,n),unit(pole))
    if(dot(guide,pole)<0&&len(pole)<.04)pole=mul(pole,-1)
    pole=mix(guide,unit(pole,guide),ease(len(pole)/.045))
  }
  const fallback=unit(reject(Math.abs(n[2])<.9?[0,0,1]:[1,0,0],n))
  const axis=unit(reject(pole,n),fallback)
  j[b]=add(j[a],add(mul(n,along),mul(axis,bend)))
  j[c]=add(j[a],mul(n,d))
}

function footTarget(raw,s,plan,floor,rig) {
  const foot=raw[s+'Foot'],toe=raw[s+'Toes']
  if(!foot||floor===null) return
  const w=plan?.weight??0
  // Fade only the correction at the boundary, never the motion itself.
  // Blending an airborne foot toward an old pin destroys take-off velocity.
  const origin=plan?.edge?.foot??foot
  let goal=w?add(foot,mul(sub(atY(plan.anchor,floor+rig.heel),origin),w)):foot, delta
  if(toe){
    const size=dist(foot,toe),dir=sub(toe,foot)
    if(w && plan.toe){
      const y=clamp(rig.toe-rig.heel,-size,size)
      const forward=unit(flat(sub(plan.toe,plan.anchor)),unit(flat(dir),[0,0,1]))
      const planted=atY(mul(forward,Math.sqrt(Math.max(0,size*size-y*y))),y)
      const oldDir=plan.edge?.toe?sub(plan.edge.toe,origin):dir
      delta=mul(unit(add(dir,mul(sub(planted,oldDir),w))),size)
    } else delta=dir
  }
  // Toe-first landing is legitimate. Lift only enough to clear both pads.
  goal=atY(goal,Math.max(goal[1],floor+rig.heel,delta?floor+rig.toe-delta[1]:-Infinity))
  return {goal,delta,w}
}

function lean(j,body,rig,weight) {
  const base=j.Pelvis??hip(j),p=back(j)
  if(!p||!base)return
  const normal=unit(sub(world(body,[0,0,1]),body.position))
  const arm=sub(p,base),axis=unit(cross(up,normal))
  const gap=local(body,p)[2]-body.halfExtents[2]-rig.back
  const reach=dot(cross(axis,arm),normal)
  if(Math.abs(reach)<.05)return
  let rad=clamp(-gap/reach,-.33,.33)
  for(let i=0;i<3;i++){
    const rotated=rotate(axisAngle(axis,rad),arm)
    rad=clamp(rad-(gap+dot(sub(rotated,arm),normal))/reach,-.33,.33)
  }
  const q=axisAngle(axis,rad*weight)
  for(const key of Object.keys(j)){
    if(/(Thigh|Shin|Foot|Toes)$/.test(key))continue
    j[key]=add(base,rotate(q,sub(j[key],base)))
  }
}

const probes=j=>({hips:[hip(j),.14],chest:[j.Chest,.15],left:[j.LeftUpperArm,.065],right:[j.RightUpperArm,.065]})

// Sweep in relative space so a moving obstacle and a moving actor can both
// cross the contact plane between two samples.
function sweep(a,b,size) {
  const ab=sub(b,a),t0=-dot(a,ab)/Math.max(dot(ab,ab),1e-12)
  const gap=len(mix(a,b,clamp(t0)))-size
  if(gap>0)return null
  const nearest=mix(a,b,t0),started=len(a)<=size
  const fraction=started?0:clamp(t0-Math.sqrt(Math.max(0,size*size-dot(nearest,nearest)))/Math.max(len(ab),1e-8))
  const normal=unit(mix(a,b,fraction)),endGap=len(b)-size
  return {fraction,normal,gap,endGap,started,sweptOnly:!started&&endGap>0}
}

// Keep response triggers separate from geometric intersections of the final
// pose. An authored obstacle can still traverse an actor after the recoil.
function solvedSweeps(j,objects,prev,response) {
  const rel={},sweeps=[]
  for(const o of objects)for(const [probe,[p,r]] of Object.entries(probes(j))){
    if(!p)continue
    const id=JSON.stringify([o.id,probe]),b=sub(p,o.position)
    rel[id]=b
    const contact=sweep(prev.solvedRel?.[id]??b,b,o.radius+r)
    if(contact)sweeps.push({bodyId:o.id,probe,...contact})
  }
  response.solvedRel=rel
  response.sweeps=sweeps
}

function react(raw,d,prev,dt,objects,events) {
  const points=probes(raw)
  const rel={},hits=[]
  const decay=Math.exp(-13*dt)
  let v=mul(prev.velocity??[0,0,0],decay)
  let shift=add(mul(prev.shift??[0,0,0],Math.exp(-9*dt)),mul(v,dt))
  for(const o of objects) {
    let worst=null,impact=null
    for(const [key,[p,r]] of Object.entries(points)) {
      if(!p)continue
      const id=JSON.stringify([o.id,key]),b=sub(add(p,d),o.position),a=prev.rel?.[id]??b
      rel[id]=b
      const size=o.radius+r,gap=len(b)-size,hit=sweep(a,b,size)
      if(hit&&!hit.started){
        const {normal,fraction,sweptOnly}=hit,speed=Math.max(0,-dot(sub(b,a),normal)/dt)
        if(!impact||speed>impact.speed)impact={type:'actor.impact',bodyId:o.id,probe:key,speed,normal,fraction,sweptOnly}
      }
      const clearance=o.clearance??.11
      const push=gap<0?-gap+.25*clearance:.25*clearance*(1-ease(gap/Math.max(1e-6,clearance)))
      if(push>0 && (!worst||push>worst.push)) worst={push,normal:unit(flat(b),[1,0,0]),key,gap}
    }
    if(impact){
      v=add(v,mul(flat(impact.normal),Math.min(1.4,impact.speed*.28)))
      events.push(impact)
    }
    if(worst){
      // Do not reverse direction twice when a fast object crosses the
      // performer. Its impulse is carried into the next frame by velocity.
      if(!impact?.sweptOnly)shift=add(shift,mul(worst.normal,Math.max(0,worst.push-dot(shift,worst.normal))))
      hits.push({bodyId:o.id,probe:worst.key,sourceGap:worst.gap})
    }
  }
  if(len(shift)>.16) shift=mul(unit(shift),.16)
  return {velocity:v,shift,rel,hits}
}

export function pose(raw,active,objects,prev,dt,rig,floor,events,supports) {
  const find=(kind,side)=>active.find(c=>c.kind===kind&&(!side||c.side===side))
  const seat=find('seat'),rest=find('back')
  let d=[0,0,0]
  if(seat&&hip(raw)){
    const p=hip(raw),s=seat.surface
    const source=local(seat.reference,p)
    // Start the change of seat height as the performer crouches. Preserving
    // the source gap until late in the descent prevents an early intersection.
    const gap=source[1]-seat.reference.halfExtents[1]-rig.seat
    const approach=Math.max(seat.weight,ease((.39-gap)/.34)*ease(seat.weight*10))
    const follow=world(s,atY(source,s.halfExtents[1]+rig.seat+gap))
    d=mul(sub(follow,p),approach)
    d[1]-=gap*ease((seat.weight-.42)/.58)
  }
  const response=react(raw,d,prev,dt,objects,events)
  d=add(d,response.shift)
  const feet=sides.map(s=>footTarget(raw,s,find('foot',s),floor,rig))
  // During seated shuffles preserve world foot clearance. A seat edit must
  // not pull both unweighted feet upward along with the pelvis.
  const follow=foot=>(1-foot.w)*(1-(seat?.weight??0))
  // A raised ankle on a nearly straight support leg can add several
  // centimetres of knee bend. Let the pelvis share that lift in single stance.
  if(!seat)sides.forEach((s,i)=>{
    const a=raw[s+'Thigh'],b=raw[s+'Shin'],c=raw[s+'Foot'],f=feet[i]
    if(!a||!b||!f?.w)return
    const flex=dist(a,b)+dist(b,c)-dist(a,c)
    const weight=f.w*(1-(feet[1-i]?.w??0))*ease(1-flex/.036)
    const lift=clamp(f.goal[1]-c[1],0,.018)
    d[1]+=weight*lift
  })
  // Project the pelvis into both reachable spheres before reconstructing knees.
  for(let pass=0;pass<5;pass++) sides.forEach((s,i)=>{
    const a=raw[s+'Thigh'],b=raw[s+'Shin'],c=raw[s+'Foot']
    if(!a||!b||!feet[i])return
    const chord=sub(add(feet[i].goal,mul(d,follow(feet[i]))),add(a,d))
    const total=dist(a,b)+dist(b,c)
    // Keep some of the captured knee flexion during weight transfer. At
    // maximum extension tiny changes of ankle height cause a large knee pop.
    const flex=total-dist(a,c)
    const reserve=Math.min(.72*flex,.022)*ease(1-flex/.12)
    const extra=len(chord)-total+reserve
    if(extra>0)d=add(d,mul(unit(chord),extra))
  })
  const j=offset(raw,d)
  const rolls={}
  sides.forEach((s,i)=>{
    const foot=feet[i]
    if(!foot)return
    const f=s+'Foot'
    let goal=add(foot.goal,mul(d,follow(foot)))
    goal[1]=Math.max(goal[1],floor+rig.heel,foot.delta?floor+rig.toe-foot.delta[1]:-Infinity)
    const a=j[s+'Thigh']
    if(a&&foot.w<1&&!seat){
      const delta=sub(goal,a),size=dist(a,j[f])
      const release=ease(1-foot.w)
      const preserved=add(a,mul(unit(delta),size))
      goal=mix(goal,preserved,release)
      goal[1]=Math.max(goal[1],floor+rig.heel,foot.delta?floor+rig.toe-foot.delta[1]:-Infinity)
    }
    for(const o of supports)if(o.supports.includes('seat'))goal=steer(j,s,goal,o,rig.heel,follow(foot))
    if(j[s+'Thigh']&&j[s+'Shin'])solve(j,s+'Thigh',s+'Shin',f,goal,foot.delta)
    else j[f]=goal
    if(foot.delta)j[s+'Toes']=add(j[f],foot.delta)
    if(seat&&foot.delta)rolls[s]=rollToe(j,s,seat.surface,ease(seat.weight*1.55),solve)
    if(!seat)for(const o of supports)if(o.supports.includes('seat'))clearKnee(j,s,o,follow(foot))
  })
  if(rest) lean(j,rest.surface,rig,rest.weight)
  for(const o of supports)if(o.supports.includes('back'))clearBack(j,o,rig,rest?.body===o.id?rest.weight:0,prev,response,dt)
  const handTargets={}
  for(const s of sides) {
    const hand=find('hand',s),name=s+'Hand'
    if(!j[name])continue
    if(!hand){
      // A palm may arrive above the top face before its support interval,
      // particularly after resampling the approach at a different frame rate.
      for(const o of supports){
        if(!o.supports.includes('hand'))continue
        const p=local(o,j[name]),h=o.halfExtents
        if(p[1]<h[1]||p[1]>=h[1]+rig.hand)continue
        const goal=aboveEdge(p,h,rig.hand)
        if(goal[1]>p[1])solve(j,s+'UpperArm',s+'Forearm',name,world(o,goal))
      }
      continue
    }
    const surface=hand.surface
    const h=surface.halfExtents
    const source=local(hand.reference,raw[name])
    const pin=atY(hand.slide?source:hand.anchor,h[1]+rig.hand)
    handTargets[s]=pin
    const initial=local(surface,j[name])
    // Reproject into the edited surface every frame, including release.
    // The old exit offset lives in the reference frame, not this one.
    const desired=hand.weight===1?pin:mix(initial,pin,hand.weight)
    let target=world(surface,aboveEdge(desired,h,rig.hand))
    const shoulder=j[s+'UpperArm'],elbow=j[s+'Forearm']
    if(hand.weight<1&&shoulder&&elbow){
      // Preserve elbow flexion on the approach to a low surface. A fully
      // weighted hand still takes priority over this preferred joint angle.
      const total=dist(shoulder,elbow)+dist(elbow,j[name])
      const flex=Math.max(0,total-dist(shoulder,j[name]))
      const reserve=Math.min(.032,flex*.65)*(1-hand.weight)
      const width=Math.min(.018,reserve,.35*flex)
      const excess=dist(shoulder,target)+reserve-total
      if(excess>-width){
        const correction=excess>=width?excess:(excess+width)**2/(4*width)
        target=add(target,mul(unit(sub(shoulder,target)),correction))
      }
    }
    solve(j,s+'UpperArm',s+'Forearm',name,target)
  }
  const contacts=[]
  for(const c of active){
    const {kind,side,body,surface,weight}=c
    let gap,error,part
    if(kind==='foot') {
      if(!j[side+'Foot']||floor===null) continue
      gap=sole(j,side,rig,floor)
      error=dist(flat(j[side+'Foot']),flat(c.anchor))
      if(rolls[side]){
        const f=feet[sides.indexOf(side)]
        error=dist(j[side+'Toes'],add(f.goal,f.delta))
      }
    } else if(kind==='back') {
      const support=backContact(j,surface,rig)
      if(!support.key)continue
      gap=support.gap
      error=Math.abs(gap)
      part=support.key
    } else {
      const joint=kind==='seat'?hip(j):j[side+'Hand']
      if(!joint)continue
      const p=local(surface,joint),axis=1,h=surface.halfExtents
      gap=p[axis]-h[axis]-rig[kind]
      error=kind==='hand'?dist(p,handTargets[side]):
        Math.hypot(gap,Math.max(0,Math.abs(p[0])-h[0]),Math.max(0,Math.abs(p[3-axis])-h[3-axis]))
    }
    contacts.push({kind,side,bodyId:body??null,weight,gap,error,
      ...(kind==='hand'?{slide:c.slide===true}:{}),
      ...(part?{part}:{}),
      ...(kind==='foot'?{toeRoll:rolls[side]??0}:{}),
      touching:weight===1&&Math.abs(gap)<.003&&error<.005})
  }
  solvedSweeps(j,objects,prev,response)
  return {j,response,contacts}
}

export function activeAt(track,tick,surfaces,poses) {
  const best=new Map()
  for(const c of track?.contacts??[]) {
    const weight=pinWeight(c,tick),key=c.kind+(c.side??'')
    if(weight<1e-8||weight<=(best.get(key)?.weight??0))continue
    let reference,surface
    if(c.kind!=='foot'){
      reference=surfaces.get(c.body)
      if(!reference) throw Error('Unknown contact surface '+c.body)
      surface={...reference,...poses.get(c.body)}
    }
    const edge=tick<c.start?c.enter:tick>c.end?c.exit:null
    best.set(key,{...c,weight,reference,surface,edge})
  }
  return [...best.values()]
}
