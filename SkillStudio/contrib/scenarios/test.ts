import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Session } from '../../sdk/document.js'
import { createRuntime } from '../../sdk/runtime.js'
import { gapProject, lateFreezeProject, thawProject } from './combinations.js'
import { playback } from './fixtures.js'
import { runScenarios, scenarioIds, summarize } from './index.js'

const bytes = await readFile('public/runtime.wasm')
for (const id of scenarioIds) {
  test(id, async () => {
    const { results, summary } = await runScenarios(bytes, [id])
    assert.equal(results.length, 1)
    assert.equal(results[0].id, id)
    assert.equal(summary.failed, 0, results[0].error)
  })
}

test('摘要保留失败编号，未知编号拒绝运行', async () => {
  assert.deepEqual(summarize([
    { id: 'p', title: '', passed: true }, { id: 'q', title: '', passed: false },
  ]), { total: 2, passed: 1, failed: 1, failedIds: ['q'] })
  await assert.rejects(runScenarios(bytes, ['invalid']), /未知验收用例/)
})

test('从磁盘重新打开三件已采用的作品并与实际编辑所得逐项核对', async () => {
  const runtime = await createRuntime(bytes)
  for (const [name, project] of [['thaw', thawProject()], ['windup', lateFreezeProject()], ['gap', gapProject()]] as const) {
    const json = await readFile('contrib/scenarios/' + name + '.skillproject', 'utf8')
    const reopened = new Session(JSON.parse(json)).accepted
    assert.deepEqual(reopened, project)
    assert.deepEqual(playback(runtime, reopened).sample(2), playback(runtime, project).sample(2))
    assert.deepEqual(reopened, project)
  }
})
