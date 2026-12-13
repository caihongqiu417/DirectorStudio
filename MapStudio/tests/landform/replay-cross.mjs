import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { Session } from '../../sdk/index.ts'
import { compileLandform } from '../../sdk/landform/index.ts'
import { evaluatePlaySpace } from '../../sdk/playability/index.ts'
const folder=process.argv[2] ?? (process.env.LANDFORM_DIR && join(process.env.LANDFORM_DIR,'cross'))
if(!folder)throw Error('请指定含 manifest.json 的 cross 目录。')
const read = name => readFileSync(join(folder,name))
const files = JSON.parse(read('manifest.json'))
assert.equal(files.length, 6)
let original
for (const row of files) {
  const bytes = read(row.worldFile)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), row.sha256)
  const rules = JSON.parse(read(row.ruleFile))
  const world = new Session(JSON.parse(bytes)).world
  const normalized = JSON.parse(bytes)
  if (row.key.endsWith('-reverse')) {
    normalized.nodes.find(n => n.id === 'upper').body.points.reverse()
    assert.deepEqual(normalized, original)
  } else original = normalized
  const report = evaluatePlaySpace(compileLandform(world), rules)
  assert.equal(report.routes.length, 2)
  for (const r of report.routes) {
    assert.equal(r.ok, row.expected.reachable)
    if (r.ok) assert.ok(r.walk.maxError < 1e-6 && r.journey.minHeadroom >= rules.traversal.height)
    else assert.equal(r.directFailure.blocker, 'upper')
    console.log(row.key, r.id, r.ok, r.journey?.minHeadroom ?? r.directFailure.at)
  }
}
