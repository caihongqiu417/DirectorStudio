// Screen against a reference only. This is never an approval to replace the shot.
export function guard(base,trial){
  const reasons=[]
  const check=(ok,msg)=>{if(!ok)reasons.push(msg)}
  check(trial.minSoleMM>=0,'鞋底进入地面')
  check(trial.maxStanceMM<=Math.max(1,base.maxStanceMM)&&trial.driftMM<=Math.max(1,base.driftMM),'承重间隙或滑移增大')
  check(trial.move.peaks.supportMM.value<1e-6,'支撑脚发生移动')
  check(trial.whole.volumeCC<=base.whole.volumeCC+1e-6,'全片峰值占积增大')
  check(trial.whole.ccSeconds<base.whole.ccSeconds,'全片累计占积未下降')
  check(trial.peak.gapMM>base.peak.gapMM,'全片最深穿入没有减轻')
  check(trial.early.ns===base.early.ns&&trial.early.ccSeconds===base.early.ccSeconds,'早段受力或占积变化')
  check(trial.airNs<=base.airNs+1e-6,'全片离箱受力增加')
  check(trial.endsMM>0,'收势仍穿箱')
  check(trial.terminal.volumeCC<=base.terminal.volumeCC+1e-6,'收势峰值占积增加')
  check(trial.terminal.ccSeconds<=base.terminal.ccSeconds+1e-6,'收势累计占积增加')
  check(trial.terminal.segments.at(-1)?.[1]>=base.terminal.segments.at(-1)?.[1],'收势提前失去推力')
  check(trial.windows.length===base.windows.length,'缺少接触时段')
  for(const [i,ref] of base.windows.entries()){
    const a=ref.metrics,b=trial.windows[i]?.metrics
    if(!b)continue
    if(a.from!==b.from||a.to!==b.to)throw Error('不能对比不同的接触时段')
    check(b.volumeCC<=a.volumeCC+1e-6,'第 '+(i+1)+' 段峰值占积增大')
    check(b.ccSeconds<=a.ccSeconds+1e-6,'第 '+(i+1)+' 段累计占积增大')
    check(b.peak[2]>=a.peak[2]-1e-6,'第 '+(i+1)+' 段最深穿入增加')
    check(!a.loaded||b.loaded>0,'第 '+(i+1)+' 段失去接触')
    if(ref.stance&&a.loaded)check(b.segments.at(-1)?.[1]>=a.segments.at(-1)?.[1],'第 '+(i+1)+' 段提前卸力')
  }
  return {previewOnly:true,reasons,stillIntersecting:trial.peak.gapMM<0,separatedWhileLoaded:trial.airSteps>0}
}
