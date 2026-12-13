import {rate,render,rms,type Take,type Voice} from './index.js'

export type Goal='weight'|'flow'|'focus'|'breath'|'repeat'|'string'|'short'
const db=(ratio:number)=>20*Math.log10(Math.max(1e-10,ratio))
function windowRms(x:Float32Array,at:number,seconds:number) {
  return rms(x,Math.max(0,Math.round(at*rate)),Math.round((at+seconds)*rate))
}
function identical(a:Float32Array,b:Float32Array) {
  return a.length===b.length && a.every((v,i)=>v===b[i])
}
function cycleHz(x:Float32Array) {
  let crossings=0, first=0,last=0
  for (let i=Math.round(.052*rate);i<Math.round(.129*rate);i++) {
    if (x[i-1]<=0 && x[i]>0) { if (!crossings) first=i; last=i; crossings++ }
  }
  return crossings>1?(crossings-1)*rate/(last-first):0
}
function attackPeakMs(x:Float32Array) {
  const windows=Array.from({length:40},(_,i)=>windowRms(x,i*.002,.004))
  return windows.indexOf(Math.max(...windows))*2+2
}
function correlation(a:Float32Array,b:Float32Array) {
  let ab=0,aa=0,bb=0
  for (let i=0;i<Math.round(.13*rate);i++) { ab+=a[i]*b[i]; aa+=a[i]**2;bb+=b[i]**2 }
  return ab/Math.max(1e-12,Math.sqrt(aa*bb))
}

/** 参考目标和语言分开，接受可替换的结构化候选。逐轨查漏改、越界改。 */
export function assess(goal:Goal,take:Take,base:Voice,candidate:Voice) {
  if (!take.releases.length || !take.hits.length) throw Error('这些对照题需要同时有出手和有效接触的工程')
  const a=render(take,base), b=render(take,candidate)
  const cue=take.releases[0]
  const isolated=(voice:Voice,shot=0)=>render({fps:take.fps,span:.7,hits:[],releases:[{...cue,shot,at:0}]},voice).cast
  const an=isolated(base),bn=isolated(candidate)
  const metrics:Record<string,number>={}
  const checks:Record<string,boolean>={contactUnchanged:identical(a.contact,b.contact),headroom:b.peak<1}
  if (goal!=='breath' && goal!=='focus') checks.bedUnchanged=identical(a.bed,b.bed)
  const permitted:Record<Goal,(keyof Voice)[]>={
    weight:['registerHz','attackMs'],flow:['registerHz','attackMs'],focus:['duckDb'],
    breath:['gapMs'],repeat:['variationCents'],string:['instrument'],short:['tailMs']
  }
  checks.editScope=(Object.keys(base) as (keyof Voice)[]).every(k=>permitted[goal].includes(k)||candidate[k]===base[k])
  switch (goal) {
    case 'flow':
    case 'weight':
      metrics.frequencyRatio=cycleHz(bn)/cycleHz(an)
      metrics.attackChangeMs=attackPeakMs(bn)-attackPeakMs(an)
      checks.register=goal==='weight'?metrics.frequencyRatio<.78:metrics.frequencyRatio>1.25
      checks.attack=goal==='weight'?metrics.attackChangeMs>15:metrics.attackChangeMs< -3
      break
    case 'focus': {
      const t=take.hits[0].at
      const under=(s:typeof a)=>windowRms(s.bed.map((v,i)=>v+s.cast[i]),t,.09)
      metrics.supportChangeDb=db(under(b)/under(a))
      checks.yield=metrics.supportChangeDb< -5
      checks.beforeUnchanged=identical(a.mix.subarray(0,Math.floor((t-.03)*rate)),b.mix.subarray(0,Math.floor((t-.03)*rate)))
      break
    }
    case 'breath':
      metrics.preReleaseChangeDb=db(windowRms(b.mix,cue.at-.1,.08)/windowRms(a.mix,cue.at-.1,.08))
      checks.space=metrics.preReleaseChangeDb< -18
      checks.releaseUnchanged=identical(a.cast,b.cast)
      break
    case 'repeat': {
      const notes=take.releases.map(e=>cycleHz(isolated(candidate,e.shot)))
      metrics.rangeCents=1200*Math.log2(Math.max(...notes)/Math.min(...notes))
      metrics.distinctPitchBins=new Set(notes.map(hz=>Math.round(120*Math.log2(hz)))).size
      checks.bounded=metrics.rangeCents>=25 && metrics.rangeCents<=110 && metrics.distinctPitchBins>=3
      break
    }
    case 'string':
      metrics.onsetCorrelation=correlation(an,bn)
      metrics.noteEnergyChangeDb=db(rms(bn)/rms(an))
      checks.articulation=candidate.instrument==='pluck' && Math.abs(metrics.onsetCorrelation)<.8
      checks.energyMatched=Math.abs(metrics.noteEnergyChangeDb)<.1
      break
    case 'short':
      metrics.tailChangeDb=db(windowRms(bn,.195,.08)/windowRms(an,.195,.08))
      checks.tail=metrics.tailChangeDb< -18
      break
    default: throw Error('没有这个评测目标')
  }
  return {pass:Object.values(checks).every(Boolean),checks,metrics}
}
