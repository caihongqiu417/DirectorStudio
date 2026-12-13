import type {Skill} from './model.js'

/** 局部秒数。用同一相位驱动转身、支撑脚、持物和原动作采样，跳帧时不积分。 */
export function sampleTurn(s:Skill,time:number){
  const d=s.duration,r=s.release
  if(!s.spin||d<=0)return {angle:0,weight:0,poseTime:time}
  const clamp=(x:number)=>Math.max(0,Math.min(1,x))
  const smooth=(x:number)=>{const t=clamp(x);return t*t*(3-2*t)}
  const a=Math.min(.17,d*.23),elapsed=time-r,t=d*clamp(elapsed/d)
  // 两端平滑加速和减速。归一化后总圈数严格等于平均转速乘时长。
  const ramp=(x:number)=>x**3/a**2*(1-x/(2*a))
  const phase=t<a?ramp(t):t>d-a?d-a-ramp(d-t):t-a/2
  const angle=Math.PI*2*s.spin*d*phase/(d-a)
  const weight=smooth((time-r)/Math.max(.001,Math.min(.19,r)) + 1)*
    (1-smooth((elapsed-d)/Math.max(.001,Math.min(.21,s.recovery))))
  // 自定义动捕仍然使用素材本身的裁切区间与速率。
  const held=s.action==='sweep'&&!s.animation
  const poseTime=held&&elapsed>0?r+Math.max(0,elapsed-d):time
  return {angle,weight,poseTime}
}
