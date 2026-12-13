import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mix } from '../app/audio.mjs'

function scene(action = 'listen', pcm = '') {
  return {frames: 75, fps: 30, cues: [{frame: 15, frames: 55, action, pcm}]}
}

function rms(samples) {
  return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length)
}

test('人声按帧开始，保持小端有符号振幅，后一句不会盖掉前一句', () => {
  const pcm = Buffer.alloc(1600)
  for (let i = 0; i < 800; ++i) pcm.writeInt16LE(i % 2 ? 8192 : -16384, 2 * i)
  const take = scene('speak', pcm.toString('base64'))
  take.cues[0].frames = 1
  take.cues.push({ ...take.cues[0], frame: 16 })
  const out = mix(take, { effects: false, music: false })
  assert.equal(out.length, 75 * 800)
  assert.deepEqual([...out.subarray(11999, 12002)], [0, -.5, .25])
  assert.deepEqual([...out.subarray(12799, 12802)], [.25, -.5, .25])
  assert.equal(out[13600], 0)
  assert.throws(() => mix(scene('speak', 'AA==')), /16 位/)
})

test('配乐和环境可独立关闭，人声时背景降低，复播逐样本相同', () => {
  const empty = scene()
  const bed = mix(empty)
  const music = mix(empty, { effects: false })
  const river = mix(empty, { music: false })
  assert.ok(rms(music) > .004)
  assert.ok(rms(river) > .001 && rms(river) < rms(music) / 2)
  assert.ok(rms(bed) < .045)
  assert.deepEqual(bed, mix(empty))
  const voiced = mix(scene('speak', Buffer.alloc(48000).toString('base64')))
  const start = 12000, end = start + 24000
  const gain = rms(voiced.subarray(start, end)) / rms(bed.subarray(start, end))
  assert.ok(gain > .5 && gain < .55)
  assert.equal(voiced[end + 6000], bed[end + 6000])
  assert.equal(Math.abs(voiced[0]), 0)
  assert.equal(Math.abs(voiced.at(-1)), 0)
})

test('脚步、技能与护盾跟随演员的本拍起点，拟音不产生削波', () => {
  const base = mix(scene())
  for (const [action, events] of Object.entries({
    approach: [.56, 1.04], retreat: [.56, 1.04], skill: [.55, .85], guard: [.17], react: [.07]
  })) {
    const out = mix(scene(action))
    assert.ok(out.every(x => Math.abs(x) < 1))
    const foley = out.map((x, i) => x - base[i])
    assert.equal(rms(foley.subarray(0, 12000)), 0)
    for (const event of events) {
      const start = 12000 + Math.round(event * 24000)
      assert.ok(rms(foley.subarray(start, start + 1000)) > .012, action + ' ' + event)
    }
  }
})

test('提前结束的短技能不会跨拍发出或抵达', () => {
  const short = scene('skill')
  short.cues[0].frames = 6
  const out = mix(short)
  const base = mix(scene())
  assert.deepEqual(out.subarray(12000 + 13200), base.subarray(12000 + 13200))
})
