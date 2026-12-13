import assert from 'node:assert/strict'
import test from 'node:test'
import {createCatalog, findNodes, type CatalogNode, type SearchContext} from './index.js'

const catalog = createCatalog()
const ids = (q: string, c?: SearchContext) => findNodes(catalog, q, c).map(n => n.id)

test('空工作台只显示六段表演，打开细节后按当前槽位浏览', () => {
  assert.equal(ids('').length, 6)
  assert.ok(ids('').every(id => id.startsWith('segment.')))
  assert.deepEqual(ids('　', {slot: 'action'}), ['action.cast', 'action.gather', 'action.leap', 'action.sweep'])
  assert.deepEqual(ids('　', {allowedIds: []}), [])
})

const cases: [string, SearchContext, string][] = [
  ['抬手放出光球', {}, 'segment.cast'],
  ['让它沿抛物线出去', {slot:'path'}, 'path.arc'],
  ['出去后原路返回', {slot:'path'}, 'path.return'],
  ['光弹能拐弯追人吗', {slot:'path'}, 'path.home'],
  ['我想先攒劲再发', {slot:'action'}, 'action.gather'],
  ['跳起来，放个光球去追人', {kind:'segment'}, 'segment.chase'],
  ['把抬手那段改成抛出水晶，再原路返回', {kind:'segment'}, 'segment.return'],
  ['让角色聚气，脚底下出现水波', {kind:'segment'}, 'segment.field'],
  ['先聚气，让圆环绕身提速', {kind:'segment'}, 'segment.orbit'],
  ['把对手钉在原地', {slot:'status'}, 'status.root'],
  ['想让对手跑慢一些', {slot:'status'}, 'status.slow'],
  ['打到地面后漾出水波', {slot:'impact'}, 'impact.wave'],
  ['不要绽放', {slot:'impact'}, 'impact.none'],
  ['我不要追踪，改成直线', {slot:'path'}, 'path.line'],
  ['没打中以后就接第二段', {kind:'trigger'}, 'trigger.miss'],
  ['命中后等一下再接', {kind:'trigger'}, 'trigger.contact'],
  ['命中后等一下再接', {kind:'timing'}, 'timing.wait'],
  ['等到叠满再放完最后一招', {kind:'trigger'}, 'trigger.active'],
  ['要在动作结束以后接', {kind:'trigger'}, 'trigger.finish'],
  ['我想缩短后摇', {kind:'timing'}, 'timing.recovery'],
  ['飞行物的每枚间隔再短一点', {kind:'timing'}, 'timing.interval'],
]
for (const [q, context, expected] of cases) {
  test(q + ' → ' + expected, () => assert.equal(ids(q, context)[0], expected))
}

test('相同词语可描述挥臂或身前范围，单个词不拼成一整段', () => {
  assert.deepEqual(ids('想横扫一下'), ['action.sweep', 'path.sweep'])
  assert.deepEqual(ids('横扫', {slot:'path'}), ['path.sweep'])
  assert.deepEqual(ids('横扫', {slot:'action'}), ['action.sweep'])
})

test('筛选先于限量，无匹配没有默认回填', () => {
  assert.deepEqual(ids('a completely unrelated word'), [])
  assert.deepEqual(ids('追踪', {kind:'segment', slot:'path'}), [])
  assert.deepEqual(ids('横扫', {allowedIds:['path.sweep'], limit:1}), ['path.sweep'])
  assert.deepEqual(ids('追踪', {allowedIds:['action.cast']}), [])
  assert.deepEqual(ids('', {limit:0}), [])
  assert.deepEqual(ids('', {limit:NaN}), [])
})

test('查询重复执行顺序稳定，调用者可改写词库', () => {
  const custom: CatalogNode = {
    id:'local.word', label:'自定词', detail:'检索样例', aliases:['ＡＢＣ１２'],
    target:{kind:'block', slot:'path', key:'arc'}
  }
  const aliases = ['ＡＢＣ１２']
  const local = createCatalog([{...custom, aliases}])
  aliases[0] = 'changed'
  assert.equal(findNodes(local, ' ABC12 ')[0].id, 'local.word')
  assert.deepEqual(findNodes(local, 'changed'), [])
  assert.throws(() => createCatalog([custom, custom]), /唯一编号/)
  assert.deepEqual(ids('飞出'), ids('飞出'))
})
