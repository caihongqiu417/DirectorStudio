// Optional staging for small ensembles. Right handed, +Y up, metres, radians.
// The selected cast and cue IDs also work for a host without a skeleton.
export const smallGroup=take=>take.cast.length===3||take.cast.length===4
const clamp=x=>Math.min(1,Math.max(0,x))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x))
const bearing=(p,q)=>Math.atan2(q.x-p.x,q.z-p.z)
const maxGaze=1.37 // radians shared between spine, neck and eyes

// Face the open side of the conversation. Keep the feet planted during a
// change of speaker, sharing the turn between shoulders, neck and eyes.
function stanceYaw(poses,p,preferred){
  const middle=Math.atan2(-p.x,-p.z)
  const headings=poses.filter(q=>q!==p).map(q=>wrap(bearing(p,q)-middle))
  const lo=Math.min(...headings),hi=Math.max(...headings)
  const rest=(lo+hi)/2
  const room=Math.max(0,1.28-(hi-lo)/2)
  const bias=preferred===undefined?0:wrap(preferred-middle-rest)
  return middle+rest+Math.max(-room,Math.min(room,bias))
}

export function groupMarks(take,spread){
  // An open arc leaves separate silhouettes from both fixed cameras. The
  // opening speaker and addressee occupy opposite sides of the first shot.
  const ids=take.cast.map(c=>c.id),first=take.cues[0]
  const order=[first?.actor,first?.target,...ids].filter((id,i,all)=>id&&all.indexOf(id)===i)
  // A walking entrance needs an unobstructed lane between the principals.
  // Stage their crossing along X, with the listeners on the two flanks.
  const entrance=first?.action==='approach'&&first.frames>=take.fps*1.08
  const slots=ids.length===3?
    (entrance?[[-1.72,.39],[0,-.72],[1.72,.39]]:[[0,-.72],[1.58,.39],[-1.58,.39]]):
    (entrance?[[-1.02,-.59],[1.02,-.59],[-2.12,.58],[2.12,.58]]:
      [[-.64,-.66],[1.88,.48],[-1.88,.48],[.64,-.66]])
  const scale=Math.max(.87,Math.min(1.26,spread))
  const poses=ids.map(id=>{
    const [x,z]=slots[order.indexOf(id)]
    return {x:x*scale,z,step:null,partner:ids.indexOf(id===order[0]?order[1]:order[0])}
  })
  for(const p of poses)p.yaw=stanceYaw(poses,p)
  if(entrance&&ids.length===4){
    const actor=poses[ids.indexOf(first.actor)]
    actor.yaw=bearing(actor,poses[actor.partner])-.21
  }
  return poses
}

// Keep the walking lane and the front/reverse silhouettes clear. Shorten
// an intended step before rejecting it. This is only a staging rule.
export function groupStride(poses,p,dx,dz,stride){
  for(let length=Math.abs(stride);length>=.18;length-=.04){
    const d=length*Math.sign(stride),x=p.x+d*dx,z=p.z+d*dz
    if(Math.abs(x)>2.94||Math.abs(z)>1.38)continue
    const end={x,z}
    // A step behind a planted listener would require an impossible head
    // turn when addressed next. Check both ends of that line of sight.
    const yaw=stanceYaw(poses.map(q=>q===p?end:q),end,Math.atan2(dx,dz))
    if(poses.every(q=>q===p||Math.abs(q.x-x)>=.85&&Math.hypot(q.x-x,q.z-z)>=1.02&&
      Math.abs(wrap(bearing(q,end)-q.yaw))<=maxGaze+.04&&
      Math.abs(wrap(bearing(end,q)-yaw))<=maxGaze+.04))return {stride:d,rotation:wrap(yaw-p.yaw)}
  }
  return null
}

// Eye targets blend on the work clock. Never interpolate world positions
// across the observer's own face when two speakers are on opposite sides.
export function groupLooks(take,frame,poses){
  const ids=take.cast.map(p=>p.id)
  const active=take.cues.findLastIndex(c=>frame>=c.frame)
  const cues=take.cues.slice(0,Math.max(1,active+1))
  for(const [i,p] of poses.entries()){
    const weights=poses.map(()=>0)
    weights[p.partner]=1
    const angles=poses.map(q=>wrap(bearing(p,q)-p.yaw))
    let shoulder=0
    function track(j,elapsed,first=false){
      const from=weights.reduce((sum,w,k)=>sum+angles[k]*w,0)
      const turn=Math.abs(angles[j]-from)
      const seconds=.28+.18*turn
      const w=first?1:ease(elapsed/seconds)
      const follow=first?1:ease((elapsed-.08)/(seconds+.08))
      for(let k=0;k<weights.length;k++)weights[k]+=((j===k?1:0)-weights[k])*w
      shoulder+=(angles[j]-shoulder)*follow
      if(w>=.5)p.partner=j
    }
    for(const [n,c] of cues.entries()){
      const a=ids.indexOf(c.actor),b=ids.indexOf(c.target)
      const t=(frame-c.frame)/take.fps,duration=c.frames/take.fps
      const observer=i!==a&&i!==b
      const delay=i===a?0:i===b?.045:.10+.052*((i+a)%3)
      track(i===a?b:a,t-delay,n===0)
      if(!observer)continue
      // Follow the flying effect after release. An observer can also check
      // the answerer's face as a question ends, without anticipating a hit.
      const release=c.director?.release
      const question=c.attitude==='ask'||/[?？]/.test(c.text||'')
      if(c.action==='skill'&&Number.isFinite(release)){
        track(b,t-release-.04)
      }else if(question&&duration>=1.35&&(ids.length===3||(i+a)%2===0)){
        track(b,t-duration+.68)
      }
    }
    const yaw=angles.reduce((sum,angle,j)=>sum+angle*weights[j],0)
    const distance=poses.reduce((d,q,j)=>d+Math.hypot(q.x-p.x,q.z-p.z)*weights[j],0)
    const gaze=Math.max(-maxGaze,Math.min(maxGaze,yaw))
    // Hosts blend target eye heights in cast order. Both yaw (gaze) and
    // turn (thorax) are relative to the root. Distance is on the XZ plane.
    p.look={weights,distance,yaw:gaze,turn:Math.max(-.52,Math.min(.52,shoulder*.38))}
  }
}
