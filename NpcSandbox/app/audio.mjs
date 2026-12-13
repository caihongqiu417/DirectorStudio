// 舞台试听与离线导出共用一条采样时钟。音符和拟音均在本地生成，不读取音频资源。
import {blockingAt,contacts} from '../sdk/blocking.mjs'
import {score as cinemaScore} from './score.mjs'
import {directTake} from '../sdk/director.mjs'
const hz = 24000
const sample = seconds => Math.round(seconds * hz)
const tau = Math.PI * 2

// 正弦振子每次只算一次频率系数。rise 是起音秒数，decay 是振幅衰减到 1/e 所需秒数。
function tone(out, at, freq, level, rise, decay, rate = hz) {
  const start = Math.round(at * rate), attack = Math.round(rise * rate)
  const count = Math.min(out.length - start, attack + Math.ceil(decay * 6 * rate))
  const step = tau * freq / rate, coeff = 2 * Math.cos(step)
  const fade = Math.exp(-1 / (rate * decay))
  let last = -Math.sin(step), current = 0
  for (let i = 0; i < count; ++i) {
    if (i < attack) out[start + i] += current * level * (i / attack)
    else {
      out[start + i] += current * level
      level *= fade
    }
    const next = coeff * current - last
    last = current
    current = next
  }
}

// 原创四小节，低弦双音保持空五度，上方留出句尾空拍给对白。
// 伴奏最高泛音低于 2.7 kHz，用 8 kHz 合成低频伴奏后再插值到母带。两种配器各自保留拖尾。
const phrases = []
function phrase(variation) {
  if (phrases[variation]) return phrases[variation]
  const rate = hz / 3, out = new Float32Array(rate * 19)
  const note = (...args) => tone(out, ...args, rate)
  const bass = [146.83, 116.54, 174.61, 130.81]
  const melody = [
    [0.10, 440], [0.75, 587.33], [1.05, 659.25], [1.79, 523.25],
    [3.34, 349.23], [4.01, 440], [4.51, 293.66],
    [6.09, 523.25], [6.71, 587.33], [7.0, 880], [7.69, 659.25],
    [9.17, 392], [9.92, 523.25], [10.48, 440]
  ]
  bass.forEach((pitch, bar) => {
    const at = 3 * bar
    note(at, pitch, .022, .34, 1.38)
    note(at, pitch * 1.5, .013, .55, 1.22)
    note(at, pitch * 1.5 + .65, .009, .72, 1.35)
    note(at, pitch * 2 - .95, .008, .49, 1.43)
    note(at + .12, pitch * 3, .005, .69, 1.25)
  })
  for (const [time, freq] of melody) {
    // 轻拨弦和较短的泛音。下一遍变换八度，减轻长段循环感。
    const f = variation && time > 6 ? freq * .5 : freq
    note(time, f, .019, .014, .58)
    note(time, f * .997, .009, .027, .48)
    note(time, f * 2.002, .011, .005, .18)
    note(time, f * 3.009, .008, .003, .085)
    note(time + .31, f * .998, .006, .025, .37)
  }
  return phrases[variation] = out
}

function score(out) {
  for (let n = 0, at = 0; at < out.length; n++, at += 12 * hz) {
    const notes = phrase(n % 2)
    const count = Math.min(notes.length - 1, Math.floor((out.length - at) / 3))
    for (let i = 0, j = at; i < count; i++, j += 3) {
      const a = notes[i], step = (notes[i + 1] - a) / 3
      out[j] += a
      out[j + 1] += a + step
      out[j + 2] += a + step * 2
    }
  }
}

function randomSource() {
  // 复拍同一段时风声和脚步位置不漂移。
  let state = 1979
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function riverside(out, random) {
  let air = 0, low = 0, water = 0, breeze = 0, swell = 0
  for (let i = 0; i < out.length; ++i) {
    const n = random() * 2 - 1
    low += .018 * (n - low)
    air += .09 * (n - air)
    water += .47 * (n - water)
    if (i % 12000 === 0) swell = .009 + random() * .023
    breeze += .0002 * (swell - breeze)
    out[i] += (air - low) * breeze + (water - air) * .0045
  }
  for (let at = .18; at < out.length / hz; at += .37 + random() * .79) {
    // 水面零散的短反射，互相错开音高和出现时刻。
    const f = 520 + random() * 460
    tone(out, at, f, .009, .008, .043)
    tone(out, at + .066, f * 1.15, .005, .005, .026)
  }
}

// 由两种低通的差得到带限气流，让鞋底、衣料、法术的质感各自不同。
function gust(out, random, at, rise, decay, level, cutoff) {
  const start = sample(at), attack = sample(rise)
  const count = Math.min(out.length - start, attack + sample(decay * 6))
  const fade = Math.exp(-1 / (hz * decay))
  let low = 0, high = 0
  for (let i = 0; i < count; ++i) {
    const n = random() * 2 - 1
    low += .035 * (n - low)
    high += cutoff * (n - high)
    if (i >= attack) level *= fade
    out[start + i] += (high - low) * level * Math.min(1, i / attack)
  }
}

function foley(out, random, cue, fps, steps) {
  const at = cue.frame / fps
  const duration = cue.frames / fps
  switch (cue.action) {
    case 'approach':
    case 'retreat':
      for (const delay of steps) {
        if (duration <= delay) break
        const step = at + delay
        const gain = (cue.action === 'retreat') === (delay === steps[1]) ? .78 : 1
        // 鞋跟先落地，再带出轻微的石面摩擦。
        gust(out, random, step - .06, .055, .07, .045 * gain, .45)
        tone(out, step, 106 + random() * 24, .105 * gain, .003, .039)
        gust(out, random, step, .003, .025, .22 * gain, .35)
        gust(out, random, step + .037, .006, .031, .095 * gain, .56)
      }
      break
    case 'skill':
      // 对齐舞台的蓄力、发出和到达。到达时只播能量消散，不暗示游戏判定。
      // 短技能可能在发出前就已切到下一拍，此时只留下蓄力尾音。
      if (duration <= .55) {
        for (const f of [440, 659.25]) tone(out, at, f, .02, duration * .8, .058)
        break
      }
      for (const f of [440, 659.25, 880]) tone(out, at, f, .032, .53, .08)
      gust(out, random, at + .1, .45, .101, .25, .15)
      tone(out, at + .55, 93, .112, .008, .078)
      gust(out, random, at + .56, .084, .089, .19, .29)
      if (duration <= .85) break
      gust(out, random, at + .85, .005, .115, .23, .31)
      tone(out, at + .85, 146.83, .095, .004, .082)
      tone(out, at + .85, 1174.66, .027, .002, .31)
      tone(out, at + .89, 1760, .015, .004, .24)
      break
    case 'guard':
      gust(out, random, at, .16, .065, .21, .22)
      gust(out, random, at + .17, .004, .07, .19, .45)
      tone(out, at + .17, 220, .087, .003, .09)
      tone(out, at + .17, 879, .041, .002, .24)
      tone(out, at + .17, 1324, .019, .002, .19)
      break
    case 'react':
      gust(out, random, at, .073, .079, .14, .48)
      gust(out, random, at + .14, .032, .056, .08, .29)
      break
  }
}

// 只在两句之间做淡变，紧接的台词不会互相改变音量。
function gap(out, from, to) {
  const rise = sample(.24), fall = sample(.08)
  const first = from === -Infinity ? Math.max(0, to - fall) : from
  const end = to === Infinity ? Math.min(out.length, from + rise) : to
  for (let i = first; i < end; i++) {
    const level = Math.min(1, (i - from) / rise, (to - i) / fall)
    out[i] *= .52 + .48 * level
  }
}

function dialogue(out, cue, fps, previousEnd) {
  const bytes = atob(cue.pcm)
  const start = sample(cue.frame / fps)
  const count = Math.min(bytes.length / 2, sample(cue.frames / fps), out.length - start)
  if (bytes.length % 2) throw new Error('语音缺少完整的 16 位样本')
  // 人声保持干声，开口前 80 ms 压低背景，话音结束后 240 ms 渐回。
  gap(out, previousEnd, start)
  for (let i = 0; i < count; ++i) {
    const word = bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8)
    out[start + i] = out[start + i] * .52 + (word << 16 >> 16) / 32768
  }
  return start + count
}

/** 返回整部作品的 Float32 单声道样本，采样率为 24000 Hz。effects 同时控制环境声与动作拟音。 */
export function mix(take, {music = true, effects = true} = {}) {
  const length = sample(take.frames / take.fps)
  if (!(length > 0 && length <= hz * 240)) throw new Error('作品时长不合法')
  const epic=take.preview==='hero'
  const out = epic?cinemaScore(directTake(take),{music,effects}):new Float32Array(length)
  if (music&&!epic) score(out)
  if (effects&&!epic) {
    riverside(out, randomSource())
    const random = randomSource()
    for (const cue of take.cues) {
      const legacy=take.preview==='figures'
      if (!legacy && take.cast && ['approach','retreat'].includes(cue.action)){
        const i=take.cast.findIndex(person=>person.id===cue.actor)
        if(!blockingAt(take,cue.frame)[i]?.step)continue
      }
      foley(out, random, cue, take.fps,legacy?[.32,.76]:contacts)
    }
  }
  for (let i = 0; i < Math.min(length, sample(.42)); ++i) {
    out[length - 1 - i] *= i / sample(.42)
    if (i < sample(.06)) out[i] *= i / sample(.06)
  }
  let end = -Infinity
  for (const cue of take.cues) if (cue.pcm) end = dialogue(out, cue, take.fps, end)
  if (end >= 0) gap(out, end, Infinity)
  // 极少数瞬态峰值平滑限幅，避免削波。
  for (let i = 0; i < length; ++i) {
    const over = Math.abs(out[i]) - .89
    if (over > 0) out[i] = Math.sign(out[i]) * (.89 + .1 * over / (.1 + over))
  }
  return out
}
