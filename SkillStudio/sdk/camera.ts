import type {CameraKey} from './model.js'

/** 绕焦点插值，避免从正面切到背面时穿过演员。时间保留秒，换帧率不改变节奏。 */
export function sampleCamera(keys:CameraKey[],time:number):CameraKey|undefined{
  if(!keys.length)return
  const j=keys.findIndex(k=>k.at>=time)
  if(j<0)return keys[keys.length-1]
  if(j===0||keys[j].at===time)return keys[j]
  const a=keys[j-1],b=keys[j]
  const x=(time-a.at)/(b.at-a.at),t=x*x*(3-2*x)
  const mix=(u:number,v:number)=>u+(v-u)*t
  const polar=({eye,focus}:CameraKey)=>{
    const x=eye.x-focus.x,y=eye.y-focus.y,z=eye.z-focus.z
    return {angle:Math.atan2(x,z),pitch:Math.atan2(y,Math.hypot(x,z)),radius:Math.hypot(x,y,z)}
  }
  const from=polar(a),to=polar(b)
  const delta=to.angle-from.angle
  const yaw=from.angle+Math.atan2(Math.sin(delta),Math.cos(delta))*t
  const pitch=mix(from.pitch,to.pitch),r=mix(from.radius,to.radius)
  const focus={x:mix(a.focus.x,b.focus.x),y:mix(a.focus.y,b.focus.y),z:mix(a.focus.z,b.focus.z)}
  return {at:time,focus,eye:{x:focus.x+r*Math.sin(yaw)*Math.cos(pitch),y:focus.y+r*Math.sin(pitch),z:focus.z+r*Math.cos(yaw)*Math.cos(pitch)}}
}
