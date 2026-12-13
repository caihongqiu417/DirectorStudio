import assert from 'node:assert/strict'
import test from 'node:test'
import {applyBlock, blockValue, createBlockSkill} from '../../sdk/blocks.js'
import {graphOf, reviseGraph} from '../../sdk/board.js'
import {emptyProject, fields, projectSchema, Session} from '../../sdk/document.js'
import {createCatalog, findNodes} from './index.js'

const catalog = createCatalog()
function project() {
  const p = emptyProject()
  p.skills.push(createBlockSkill('甲'), createBlockSkill('乙'))
  return p
}
test('每个默认条目均能在当前协议中找到合法积木、触发或时长字段', () => {
  for (const {node} of catalog) {
    let p = project()
    const [a, b] = p.skills
    const t = node.target
    switch (t.kind) {
      case 'segment':
      case 'block': {
        const blocks = t.kind === 'segment' ? t.blocks : [t]
        for (const block of blocks) p = applyBlock(p, a.id, block.slot, block.key)
        for (const block of blocks) assert.equal(blockValue(p.skills[0], block.slot), block.key, node.id)
        break
      }
      case 'trigger':
        p = reviseGraph(p, [{from:a.id, to:b.id, when:t.when, wait:0, passive:false}], {})
        assert.equal(graphOf(p).edges[0].when, t.when)
        break
      case 'timing':
        if (t.field === 'wait') {
          p = reviseGraph(p, [{from:a.id, to:b.id, when:'finish', wait:.4, passive:false}], {})
          assert.equal(graphOf(p).edges[0].wait, .4)
        } else assert.equal(fields[t.field].limits?.[3], '秒')
        break
    }
    assert.ok(projectSchema.safeParse(p).success, node.id)
  }
})

test('检索后的手动选择可预览、取消、采用和重开，原有实体 ID 可核对', () => {
  const p = project()
  const s = new Session(p)
  const first = p.skills[0]
  const t = findNodes(catalog, '拐弯追人', {slot:'path'})[0].target
  if (t.kind !== 'block') assert.fail('应当返回路线积木')
  const candidate = applyBlock(s.current, first.id, t.slot, t.key)
  s.propose(candidate)
  assert.equal(s.current.skills[0].path, 'home')
  assert.equal(s.accepted.skills[0].path, 'line')
  s.cancel()
  assert.deepEqual(s.current, p)
  s.propose(candidate)
  s.accept()
  const reopened = new Session(projectSchema.parse(JSON.parse(JSON.stringify(s.accepted))))
  assert.equal(reopened.accepted.skills[0].id, first.id)
  assert.deepEqual(reopened.accepted.actors, p.actors)
  assert.equal(reopened.accepted.skills[0].path, 'home')
})
