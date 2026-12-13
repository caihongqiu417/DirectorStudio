/** Acceptance probes work on observed PCM and sampled visual activity.
 * No product renderer or fixture dependency. All time values are seconds except timing samples in ms. */
export type Verdict = { id: string; pass: boolean; detail: unknown }
export interface Take {
  rate: number
  fps: number
  foreground: Float32Array
  backing: Float32Array
  mix: Float32Array
  visual: Float32Array // one normalized ROI activity value per work frame, starting at frame 0
}
export interface ExpectedTake {
  fps?:number // authored frame rate, independent of capture metadata
  seconds: number
  audioCues: number[]
  visualCues: number[]
  loop?: { start: number; end: number } // backing PCM contains two complete cycles starting here
}
export const limits = { peak: 0.98, edge: 0.012, seam: 0.025, cycleRms: 0.001,
  attack: 0.009, activity: 0.05, minCueDb: 3, pcmError: 1e-6, attackTolerance: 0.012 }
const row = (id: string, pass: boolean, detail: unknown): Verdict => ({ id, pass, detail })

function attacks(values: Float32Array, threshold: number, quiet: number) {
  const starts: number[] = []
  let blanks = quiet
  for (let i = 0; i < values.length; i++) {
    if (Math.abs(values[i]) > threshold) {
      if (blanks >= quiet) starts.push(i)
      blanks = 0
    } else blanks++
  }
  return starts
}

function match(indices: number[], expected: number[], rate: number, low: number, high: number) {
  const offsets = expected.map((time, i) => indices[i] === undefined ? null : indices[i] / rate - time)
  return { pass: indices.length === expected.length && offsets.every(t => t !== null && t >= low && t <= high),
    detail: { expected, indices, offsetsSeconds: offsets } }
}

// Hann-windowed cue spectrum. Compare the post-gain stems in bins covering 90% of cue power.
function cueRatio(take: Take, time: number) {
  const n = 256
  const bins = Array.from({length: n / 2 + 1}, () => ({signal: 0, bed: 0}))
  const first = Math.round(time * take.rate)
  const stop = Math.min(take.mix.length, first + Math.round(0.09 * take.rate))
  for (let from = first; from + n <= stop; from += n / 2) {
    const s = new Float64Array(n), b = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1))
      s[i] = take.foreground[from+i] * window
      b[i] = take.backing[from+i] * window
    }
    for (let k = 0; k < bins.length; k++) {
      let sx = 0, sy = 0, bx = 0, by = 0
      const omega = 2 * Math.PI * k / n, cw = Math.cos(omega), sw = Math.sin(omega)
      let c = 1, v = 0
      for (let i = 0; i < n; i++) {
        sx += s[i] * c; sy += s[i] * v; bx += b[i] * c; by += b[i] * v
        const next = c*cw-v*sw
        v = c*sw+v*cw; c = next
      }
      bins[k].signal += sx*sx+sy*sy
      bins[k].bed += bx*bx+by*by
    }
  }
  const total = bins.reduce((sum, bin) => sum + bin.signal, 0)
  if (total < 1e-9) return null
  let signal = 0, bed = 0
  for (const bin of bins.sort((a,b) => b.signal-a.signal)) {
    signal += bin.signal; bed += bin.bed
    if (signal >= total * 0.9) break
  }
  return 10 * Math.log10(signal / Math.max(bed, 1e-12))
}

export function inspectTake(t: Take, expected: ExpectedTake): Verdict[] {
  const n = Math.round(t.rate * expected.seconds)
  const frames = Math.ceil(t.fps * expected.seconds)
  const valid = Number.isInteger(t.rate) && t.rate >= 8000 && t.rate <= 192000 &&
    Number.isInteger(t.fps) && t.fps > 0 && Number.isFinite(expected.seconds) && expected.seconds > 0 &&
    [t.mix, t.foreground, t.backing].every(a => a.length === n && a.every(Number.isFinite)) &&
    t.visual.length === frames && t.visual.every(v => Number.isFinite(v) && v >= 0 && v <= 1)
  const result = [row('samples', valid, { samples: t.mix.length, frames: t.visual.length, expectedSamples: n, expectedFrames: frames })]
  if(expected.fps!==undefined)result.push(row('work-fps',t.fps===expected.fps,{authored:expected.fps,observed:t.fps}))
  if (!valid) return result
  for (const times of [expected.audioCues, expected.visualCues]) {
    if (times.some((t, i) => !Number.isFinite(t) || t < 0 || t >= expected.seconds || i > 0 && t <= times[i-1]))
      throw RangeError('expected cue times must be ordered and in range')
  }
  const audio = attacks(t.foreground, limits.attack, Math.round(0.025 * t.rate))
  const visual = attacks(t.visual, limits.activity, 1)
  const a = match(audio, expected.audioCues, t.rate, -limits.attackTolerance, limits.attackTolerance)
  const v = match(visual, expected.visualCues, t.fps, -1e-6, 1/t.fps+1e-6)
  result.push(row('audio-onset', a.pass, a.detail), row('visual-onset', v.pass, v.detail))
  const paired = expected.audioCues.filter(t => expected.visualCues.includes(t))
  const skew = paired.map(time => {
    const au = audio[expected.audioCues.indexOf(time)], vi = visual[expected.visualCues.indexOf(time)]
    return au === undefined || vi === undefined ? null : vi / t.fps - au / t.rate
  })
  result.push(row('av-sync', skew.every(s => s !== null && s >= -limits.attackTolerance && s <= 1/t.fps+limits.attackTolerance), {paired, skewSeconds: skew}))
  let peak = 0, residual = 0
  for (let i = 0; i < n; i++) {
    peak = Math.max(peak, Math.abs(t.mix[i]))
    residual = Math.max(residual, Math.abs(t.mix[i] - t.foreground[i] - t.backing[i]))
  }
  const boundarySamples=Math.min(n-1,Math.ceil(t.rate*0.001))
  let edgeStep=0
  for(let i=1;i<=boundarySamples;i++) edgeStep=Math.max(edgeStep,Math.abs(t.mix[i]-t.mix[i-1]),Math.abs(t.mix[n-i]-t.mix[n-i-1]))
  result.push(row('boundary-step',edgeStep<=0.04,{edgeStep,boundarySamples,limit:0.04}))
  result.push(row('sample-peak', peak <= limits.peak, { fullScale: peak, limit: limits.peak }),
    row('stem-sum', residual <= limits.pcmError, { maxDifference: residual }),
    row('endpoints', Math.max(Math.abs(t.mix[0]), Math.abs(t.mix[n-1])) <= limits.edge, {first: t.mix[0], last: t.mix[n-1]}))
  const db = expected.audioCues.map(time => cueRatio(t, time))
  result.push(row('cue-band-margin', db.every(r => r !== null && r >= limits.minCueDb), { db, minDb: limits.minCueDb }))
  if (expected.loop) {
    const start = Math.round(expected.loop.start*t.rate), end = Math.round(expected.loop.end*t.rate), len = end-start
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || len < 2 || end+len > n)
      throw RangeError('loop needs two observed cycles')
    const seam = Math.abs(t.backing[end] - t.backing[end-1])
    const seamSlope = Math.abs((t.backing[end+1]-t.backing[end]) - (t.backing[end-1]-t.backing[end-2]))
    let diff = 0
    for (let i = 0; i < len; i++) diff += (t.backing[start+i]-t.backing[end+i])**2
    const rms = Math.sqrt(diff / len)
    const nearby:number[]=[]
    const width=Math.min(len-1,Math.round(0.004*t.rate))
    for(let offset=-width;offset<=width;offset++) {
      if(offset===0||offset===1||offset===-1)continue
      nearby.push(Math.abs(t.backing[end+offset]-t.backing[end+offset-1]))
    }
    nearby.sort((a,b)=>a-b)
    const seamLimit=Math.max(limits.seam,3*(nearby[Math.floor(nearby.length*0.95)]??0))
    result.push(row('loop-seam', Math.max(seam, seamSlope) <= seamLimit, { sample: end, seam, seamSlope, seamLimit }),
      row('loop-repeat', rms <= limits.cycleRms, { rms, samples: len }))
  }
  return result
}

export function differences(left: unknown, right: unknown, path = ''): string[] {
  if (Object.is(left, right)) return []
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(left) !== Array.isArray(right)) return [path || '/']
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].flatMap(key => {
    const child = path+'/'+key.replaceAll('~','~0').replaceAll('/','~1')
    return Object.hasOwn(a,key) && Object.hasOwn(b,key) ? differences(a[key], b[key], child) : [child]
  }).sort()
}

export function inspectEdit(before: unknown, expected: unknown, candidate: unknown): Verdict[] {
  const requested = new Set(differences(before, expected))
  const mismatches = differences(expected, candidate)
  // Compare protected fields after applying the expected edits. Removal of a whole parent is always an error.
  const missed = mismatches.filter(path => [...requested].some(p => p === path || p.startsWith(path+'/') || path.startsWith(p+'/')))
  const collateral = differences(before, candidate).filter(path => !requested.has(path) && ![...requested].some(p => path.startsWith(p+'/')))
  return [row('requested-values', !missed.length, missed), row('preserved-values', !collateral.length, collateral)]
}

export function compareTakes(a: Take, b: Take, id = 'deterministic'): Verdict {
  const lanes = (['foreground','backing','mix','visual'] as const).filter(k => {
    const x = a[k], y = b[k]
    return x.length !== y.length || !x.every((v,i) => Number.isFinite(v) && Object.is(v,y[i]))
  })
  return row(id, a.rate === b.rate && a.fps === b.fps && lanes.length === 0, {lanes})
}

export function timingBudget(ms: number[], budgetMs: number): Verdict {
  if (!ms.length || ms.some(v => !Number.isFinite(v) || v < 0) || !Number.isFinite(budgetMs) || budgetMs <= 0) throw RangeError('invalid timing series')
  const sorted = [...ms].sort((a,b) => a-b)
  const p95Ms = sorted[Math.ceil(0.95*ms.length)-1]
  return row('latency-budget', p95Ms <= budgetMs, {samples:ms.length, medianMs:sorted[Math.floor(ms.length/2)], p95Ms, maxMs:sorted.at(-1), budgetMs})
}
