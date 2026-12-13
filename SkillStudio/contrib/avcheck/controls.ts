import { compareTakes, inspectTake, timingBudget, type Take, type ExpectedTake, type Verdict } from './index.js'

export function faults(good:Take, expected:ExpectedTake) {
  const onset = Math.round(expected.audioCues[0]*good.rate)
  const mutations: [string, string, (t:Take)=>void][] = [
    ['音效晚 90 毫秒','av-sync',t => {t.foreground.copyWithin(onset+Math.round(0.09*t.rate),onset); t.foreground.fill(0,onset,onset+Math.round(0.09*t.rate))}],
    ['音效消失','audio-onset',t => t.foreground.fill(0)],
    ['多响一次','audio-onset',t => t.foreground.set(t.foreground.slice(onset,onset+Math.round(0.22*t.rate)),onset+t.rate)],
    ['画面晚三帧','visual-onset',t => {t.visual.copyWithin(3,0);t.visual.fill(0,0,3)}],
    ['按另一帧率重采样且自报一致','work-fps',t=>{
      const previous=t.fps, next=previous===30?24:30
      t.visual=Float32Array.from({length:Math.ceil(expected.seconds*next)},(_,f)=>t.visual[Math.floor(f*previous/next)])
      t.fps=next
    }],
    ['少缓存一帧','samples',t => {t.visual = t.visual.slice(1)}],
    ['浮点溢出','samples',t => {t.mix[97] = NaN}],
    ['超过峰值','sample-peak',t => {t.mix[onset+40] = 1.02}],
    ['补零后截断开头','boundary-step',t=>{t.mix[0]=0;t.mix[1]=0.18}],
    ['补零后截断结尾','boundary-step',t=>{t.mix[t.mix.length-1]=0;t.mix[t.mix.length-2]=-0.21}],
    ['截断开头','endpoints',t => {t.mix[0] = 0.18}],
    ['截断结尾','endpoints',t => {t.mix[t.mix.length-1] = -0.21}],
    ['同频声部盖过接触音','cue-band-margin',t => {for(let i=0;i<t.mix.length;i++) t.backing[i]+=2*t.foreground[i]}],
    ['最终混音漏掉接触声部','stem-sum',t => t.mix.set(t.backing)],
    ['循环拼缝','loop-seam',t => {t.backing[Math.round(1.25*t.rate)] = 0.25}],
    ['第二圈缺一个音','loop-repeat',t => {t.backing.fill(0,1.5*t.rate,1.75*t.rate)}]
  ]
  return mutations.map(([name, detector, change])=>{
    const take = structuredClone(good)
    change(take)
    if (['audio-onset','av-sync','cue-band-margin','loop-seam','loop-repeat'].includes(detector))
      for(let i=0;i<take.mix.length;i++) take.mix[i]=take.foreground[i]+take.backing[i]
    return {name,detector,take,checks:inspectTake(take,expected)}
  })
}

export async function extraControls(t:Take):Promise<{name:string;detector:string;checks:Verdict[]}[]> {
  const again = structuredClone(t)
  again.visual[0] = 0.001
  const samples = []
  for(let i=0;i<4;i++){
    const start = performance.now()
    await new Promise<void>(resolve=>setTimeout(resolve,12))
    samples.push(performance.now()-start)
  }
  return [
    {name:'再次运行时首帧偏移',detector:'deterministic',checks:[compareTakes(t,again)]},
    {name:'预览实际等待超预算',detector:'latency-budget',checks:[timingBudget(samples,5)]}
  ]
}
