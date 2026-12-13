import {add,sub,unit,cross,flat,rotate,axisAngle,dist} from './math.mjs'
import {local} from './contacts.mjs'
import {segmentGap} from './clearance.mjs'

// When seat support replaces heel support, rotate the rigid foot around
// the toe. Pick the smallest feasible roll that clears the front seat edge.
export function rollToe(j,s,body,weight,solve) {
  const a=s+'Thigh',b=s+'Shin',c=s+'Foot',e=s+'Toes'
  if(!j[a]||!j[b]||!j[c]||!j[e]||!weight)return 0
  const h=body.halfExtents,start=local(body,j[a])
  const gap=pose=>segmentGap(start,local(body,pose[b]),.063,h)
  if(gap(j)>.004)return 0
  const foot=sub(j[c],j[e]),axis=unit(cross(flat(foot),[0,1,0]))
  const trial=rad=>{
    const copy={...j},target=add(j[e],rotate(axisAngle(axis,rad),foot))
    solve(copy,a,b,c,target,sub(j[e],target))
    if(dist(copy[c],target)>1e-6)return null
    return copy
  }
  let lo=0,hi=.8
  const maxRoll=trial(hi)
  if(!maxRoll||gap(maxRoll)<gap(j))return 0
  for(let k=0;k<10;k++){
    const mid=(lo+hi)/2,candidate=trial(mid)
    if(!candidate||gap(candidate)<.004)lo=mid
    else hi=mid
  }
  const rad=weight*hi,pose=trial(rad)
  if(!pose)return 0
  j[b]=pose[b]
  j[c]=pose[c]
  return rad
}
