import assert from 'node:assert/strict'
import { createRuntime, type Runtime } from '../../sdk/runtime.js'
import { edge, edited, playback, pulse } from './fixtures.js'
import {
  acquisitionRange, areaBranches, freezeDuringWindup, graphLimit, lockedActor, lockedDraft,
  multipleSockets, runtimeLimit, seekCastEligibility, simultaneousStacks, thawBetweenPulses,
} from './combinations.js'
import { legacySave, replayEveryFrame } from './replay.js'

interface Scenario {
  id: string
  title: string
  run: (runtime: Runtime) => void
}

const scenarios: Scenario[] = [{
  id: 'simultaneous',
  title: '同刻出手的两条被动边按保存的出边顺序播放',
  run(runtime) {
    const skills = ['a', 'b', 'c'].map(id => pulse(id))
    for (const children of [['b', 'c'], ['c', 'b']]) {
      const p = edited(skills, children.map(id => edge('a', id)))
      const seq = playback(runtime, p)
      assert.deepEqual(seq.casts.map(c => [c.skill.id, c.start, c.passive]),
        [['a', 0, false], ...children.map(id => [id, 0.5, true])])
      assert.deepEqual(seq.sample(1).contacts.map(c => [c.shot, c.target, c.time]),
        [[0, 7, 0.5], [32, 7, 1], [64, 7, 1]])
    }
  },
},
  { id: 'locked-draft', title: '锁住出边顺序后改范围，取消、采用、撤销及重开', run: lockedDraft },
  { id: 'frozen-caster', title: '冻结阻止主动分支，被动与解冻后的分支仍能出手', run: lockedActor },
  { id: 'thaw-between-pulses', title: '跨段连发的第二次范围判定发生在目标解冻以后', run: thawBetweenPulses },
  { id: 'freeze-during-windup', title: '长起势期间另一分支冻结目标，出手时按最终站位接招', run: freezeDuringWindup },
  { id: 'scrub-eligibility', title: '回拖到动作间隙后检查主动占用和冷却', run: seekCastEligibility },
  { id: 'area-branches', title: '扩大范围至半径边界，换位和免疫时重新选择支路', run: areaBranches },
  { id: 'sockets', title: '左手、右手、道具尖端逐发送入移动施法者的世界坐标', run: multipleSockets },
  { id: 'graph-limit', title: '保留 16 招满图和待采用的修改，拒绝超量或成环', run: graphLimit },
  { id: 'runtime-limit', title: '满员满发核对每一接触，三种越界后复采', run: runtimeLimit },
  { id: 'fps-seek', title: '在 24、30、60 fps 按帧检查运动与事件，重开后整段倒采', run: replayEveryFrame },
  { id: 'legacy-save', title: '旧版 link 真实触发，迁移为图并重开后保留事件和轨迹', run: legacySave },
  { id: 'range-pick', title: '第二段按移动后的距离选目标，扩大选择距离再取消', run: acquisitionRange },
  { id: 'same-time-mark', title: '同时两次接触共用印记，达标一侧触发子分支，互换出边复测', run: simultaneousStacks },
]

export const scenarioIds: readonly string[] = scenarios.map(s => s.id)

export interface ScenarioResult {
  id: string
  title: string
  passed: boolean
  error?: string
}

export function summarize(results: readonly ScenarioResult[]) {
  const failedIds = results.filter(r => !r.passed).map(r => r.id)
  return { total: results.length, passed: results.length - failedIds.length, failed: failedIds.length, failedIds }
}

export async function runScenarios(bytes: ArrayBuffer | Uint8Array, ids = scenarioIds) {
  const selected = ids.map(id => {
    const scenario = scenarios.find(s => s.id === id)
    if (!scenario) throw Error('未知验收用例 ' + id)
    return scenario
  })
  const runtime = await createRuntime(bytes)
  const results: ScenarioResult[] = selected.map(s => {
    try {
      s.run(runtime)
      return { id: s.id, title: s.title, passed: true }
    } catch (e) {
      return { id: s.id, title: s.title, passed: false, error: e instanceof Error ? e.message : String(e) }
    }
  })
  return { summary: summarize(results), results }
}
