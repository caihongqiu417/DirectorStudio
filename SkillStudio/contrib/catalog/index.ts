/** Search descriptors only. The editor owns the selected skill, graph and candidate. */
export type Slot = 'action' | 'shape' | 'path' | 'impact' | 'status'
export type Trigger = 'release' | 'contact' | 'miss' | 'active' | 'finish'
export interface Block {
  readonly slot: Slot
  readonly key: string
}
export type Target =
  | { readonly kind: 'segment'; readonly blocks: readonly Block[] }
  | ({ readonly kind: 'block' } & Block)
  | { readonly kind: 'trigger'; readonly when: Trigger }
  | { readonly kind: 'timing'; readonly field: 'release' | 'recovery' | 'interval' | 'duration' | 'wait' }

export interface CatalogNode {
  readonly id: string
  readonly label: string
  readonly detail: string
  readonly aliases: readonly string[]
  readonly target: Target
}
export interface SearchContext {
  /** Suggested operation for a new segment, a selected block, an edge, or a time control. */
  readonly kind?: Target['kind']
  /** Strict filter for editing one block. */
  readonly slot?: Slot
  /** Optional host capability or availability filter. An empty list permits nothing. */
  readonly allowedIds?: readonly string[]
  readonly limit?: number
}

function segment(id: string, label: string, detail: string, aliases: string[], blocks: Block[]): CatalogNode {
  return { id: 'segment.' + id, label, detail, aliases, target: { kind: 'segment', blocks } }
}
function block(slot: Slot, key: string, label: string, detail: string, aliases: string[]): CatalogNode {
  return { id: slot + '.' + key, label, detail, aliases, target: { kind: 'block', slot, key } }
}
function trigger(when: Trigger, label: string, detail: string, aliases: string[]): CatalogNode {
  return { id: 'trigger.' + when, label, detail, aliases, target: { kind: 'trigger', when } }
}
function timing(field: Extract<Target, {kind: 'timing'}>['field'], label: string, detail: string, aliases: string[]): CatalogNode {
  return { id: 'timing.' + field, label, detail, aliases, target: { kind: 'timing', field } }
}

const builtin: CatalogNode[] = [
  segment('cast', '抬手放出光球', '角色抬起手，一颗光球向前飞出。', ['举手发球', '放出光球', '发射光弹'], [
    {slot: 'action', key: 'cast'}, {slot: 'shape', key: 'orb'}, {slot: 'path', key: 'line'}
  ]),
  segment('sweep', '挥出近身光弧', '角色横挥手臂，光弧扫过身前。', ['挥出光弧', '横扫身前', '近身横扫'], [
    {slot: 'action', key: 'sweep'}, {slot: 'path', key: 'sweep'}
  ]),
  segment('field', '脚下荡开光圈', '角色聚气，脚边展开一圈波纹。', ['地面波纹', '脚下展开法阵', '地上扩散一圈'], [
    {slot: 'action', key: 'gather'}, {slot: 'path', key: 'field'}, {slot: 'impact', key: 'wave'}
  ]),
  segment('chase', '腾空放出追光', '角色跃起，放出一颗追着目标飞的光球。', ['跳起追击', '腾空追击', '追踪光球'], [
    {slot: 'action', key: 'leap'}, {slot: 'shape', key: 'orb'}, {slot: 'path', key: 'home'}
  ]),
  segment('return', '抛出折返棱晶', '角色抬手抛出棱晶，棱晶飞出后折返。', ['回旋飞晶', '折返棱晶', '收回飞晶'], [
    {slot: 'action', key: 'cast'}, {slot: 'shape', key: 'crystal'}, {slot: 'path', key: 'return'}
  ]),
  segment('orbit', '唤出随身光环', '角色聚气，光环绕着自己转并带来加速。', ['随身光环', '绕着自己加速', '自身环绕加速'], [
    {slot: 'action', key: 'gather'}, {slot: 'shape', key: 'ring'}, {slot: 'status', key: 'haste'}, {slot: 'path', key: 'orbit'}
  ]),
  block('action', 'cast', '抬手施放', '角色抬起手臂出招。', ['举手', '抬手', '扬手']),
  block('action', 'gather', '聚气出手', '角色先收拢双手蓄力。', ['聚气', '攒劲', '蓄力', '憋大招']),
  block('action', 'leap', '跃起出手', '角色腾空施放这一招。', ['跳起来', '跳起', '跃起', '腾空']),
  block('action', 'sweep', '横挥手臂', '角色挥臂横扫身前。', ['横扫', '横挥', '挥手横扫']),
  block('shape', 'orb', '一颗光球', '用圆球做飞行物的主体。', ['光球', '灵珠', '光弹', '圆球']),
  block('shape', 'crystal', '一枚棱晶', '用带棱面的晶体做主体。', ['棱晶', '水晶', '飞晶', '晶体']),
  block('shape', 'ring', '一圈星环', '用中空的光环做主体。', ['星环', '圆环', '光环', '光圈']),
  block('shape', 'wing', '一对晶翼', '用展开的晶翼做主体。', ['翅膀', '晶蝶', '晶翼', '蝶翼']),
  block('path', 'home', '追着目标飞', '飞行物随目标改变方向。', ['追踪', '追上对手', '跟着对手', '拐弯追人', '跟踪', '跟随目标', '追着人', '追人']),
  block('path', 'line', '径直飞出', '沿直线朝目标位置飞行。', ['直线', '直飞', '直直飞', '笔直']),
  block('path', 'arc', '沿弧线飞', '飞行物沿弯曲路线抛出。', ['抛弧', '弧线', '抛物线', '划个弧']),
  block('path', 'return', '飞出去再回来', '飞行物到达远端后折返。', ['折返', '飞回来', '回旋', '飞回手里', '原路返回']),
  block('path', 'orbit', '绕圈飞行', '按当前目标设置环绕自身或旋向对手。', ['绕着自己', '环绕', '绕圈', '围着我转', '绕身']),
  block('path', 'sweep', '扫出近身光弧', '光弧扫过角色身前。', ['近身光弧', '横扫', '扫过身前', '扇面']),
  block('path', 'field', '展开脚下法阵', '以角色为中心展开地面效果。', ['脚下', '法阵', '地面范围', '脚底下']),
  block('impact', 'wave', '落点荡开波纹', '接触处向外漾开一圈光。', ['水波', '波纹', '涟漪', '荡开', '扩散一圈']),
  block('impact', 'bloom', '落点绽开花瓣', '接触处向外绽放。', ['花开', '开出花', '绽放', '花瓣']),
  block('impact', 'shards', '落点迸出碎晶', '接触处溅起碎晶。', ['碎晶', '碎片', '迸碎', '晶屑']),
  block('impact', 'spiral', '落点卷起漩涡', '接触处旋出一团光。', ['漩涡', '涡旋', '卷成旋涡']),
  block('impact', 'none', '关闭落点特效', '隐藏接触处的绽放。', ['不绽放', '不要绽放', '关掉绽放', '隐藏落点特效']),
  block('status', 'root', '让目标定在原地', '状态生效期间限制走位。', ['定身', '定住', '钉在原地', '走不动', '不能移动']),
  block('status', 'freeze', '冻住目标', '给命中的目标施加冰冻。', ['冻住', '冰冻', '冻结', '结冰']),
  block('status', 'slow', '让目标走慢些', '状态生效期间降低移动速度。', ['减速', '慢下来', '走慢', '走得慢', '跑慢']),
  block('status', 'haste', '让自己跑得快些', '给施法者加速。', ['加速', '提速', '跑得快', '跑快点']),
  block('status', 'silence', '暂时封住施法', '给目标施加沉默。', ['沉默', '封招', '放不出技能', '不能施法']),
  block('status', 'none', '清除这招的状态效果', '命中时不再附加状态。', ['无状态', '不要状态', '去掉状态', '关闭状态效果']),
  trigger('release', '出手时接招', '首枚出手时触发下一段。', ['出手时', '一出手就', '刚放出就', '发射时']),
  trigger('contact', '命中后接招', '首次碰到可命中的目标时触发下一段。', ['命中', '命中后', '碰到人再', '打中才', '碰到目标', '打中以后', '打中后']),
  trigger('miss', '落空后接招', '这一招没有命中时触发下一段。', ['落空', '没打中', '打空', '没碰到', '没命中', '没有命中']),
  trigger('active', '状态生效后接招', '累计层数使状态首次生效时触发下一段。', ['生效后', '真的冻住后', '叠满', '状态触发', '定身生效']),
  trigger('finish', '收招后接招', '这段人物动作结束时触发下一段。', ['收势', '收招', '动作结束', '演完再', '做完动作']),
  timing('release', '多久出手', '从动作开始到首枚出手的秒数。', ['提前出手', '晚点出手', '出手时刻', '蓄力时间', '起手时间']),
  timing('recovery', '多久收招', '内置动作留给收势的秒数。', ['收势时间', '收得快', '缩短收招', '后摇']),
  timing('interval', '每枚隔多久', '相邻两次发射之间的秒数。', ['每枚间隔', '连发间隔', '发射间隔', '一枚接一枚']),
  timing('duration', '状态维持多久', '调节状态的持续秒数。', ['持续时间', '维持多久', '多冻一会', '持续两秒', '定身久一点']),
  timing('wait', '隔多久接招', '触发后等几秒再请求下一段。', ['等一会再接', '等半秒再', '接招间隔', '延迟接招', '晚点接', '等一下再接']),
]

function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ')
}

interface Entry {
  readonly node: CatalogNode
  readonly terms: readonly string[]
  readonly componentTerms: readonly (readonly string[])[]
}
export type Catalog = readonly Entry[]

/** Build once per palette. A caller can supply its own editable vocabulary. */
export function createCatalog(nodes: readonly CatalogNode[] = builtin): Catalog {
  const seen = new Set<string>()
  const blocks = new Map<string, string[]>()
  const entries = nodes.map(node => {
    if (!node.id.trim() || seen.has(node.id)) throw new Error('搜索条目需要唯一编号：' + node.id)
    seen.add(node.id)
    // Snapshot metadata so subsequent edits to the caller's list cannot stale the terms.
    const copy = structuredClone(node)
    const terms = [...new Set([copy.label, ...copy.aliases].map(normalize).filter(Boolean))]
    if (!normalize(copy.label)) throw new Error('搜索条目需要显示名称：' + copy.id)
    if (copy.target.kind === 'block') blocks.set(copy.target.slot + '.' + copy.target.key, terms)
    return {node: copy, terms}
  })
  return entries.map(entry => {
    const target = entry.node.target
    const componentTerms = target.kind === 'segment'
      ? target.blocks.map(b => blocks.get(b.slot + '.' + b.key) ?? [])
      : []
    return {...entry, componentTerms}
  })
}

// "没打中以后" includes "打中以后". Only match the positive phrase outside immediate negation.
const negation = /(?:不想|不要|不用|没有|别|没|不)\s*$/u
function longestMatch(query: string, terms: readonly string[]) {
  let best = {start: -1, length: 0}
  for (const term of terms) {
    if (term.length <= best.length) continue
    let start = query.indexOf(term)
    while (start >= 0) {
      if (!negation.test(query.slice(0, start))) {
        best = {start, length: term.length}
        break
      }
      start = query.indexOf(term, start + term.length)
    }
  }
  return best
}

/** Exact terms win. Independent matching parts can describe a whole performance.
 * Ties keep palette order. Filters are applied before ranking and truncation.
 */
export function findNodes(catalog: Catalog, input: string, context: SearchContext = {}): CatalogNode[] {
  const query = normalize(input)
  const allowed = context.allowedIds && new Set(context.allowedIds)
  const limit = context.limit ?? 6
  if (!Number.isFinite(limit) || limit < 1) return []
  const matches: {node: CatalogNode; exact: boolean; score: number}[] = []
  for (const {node, terms, componentTerms} of catalog) {
    const target = node.target
    if ((allowed && !allowed.has(node.id)) || (context.kind && target.kind !== context.kind)) continue
    if (context.slot && (target.kind !== 'block' || target.slot !== context.slot)) continue
    if (!query) {
      if (context.kind || context.slot || allowed || target.kind === 'segment') matches.push({node, exact: false, score: 0})
      continue
    }
    let score = longestMatch(query, terms).length
    if (componentTerms.length) {
      // Count distinct passages: “横扫” can name either the arm motion or its area.
      const parts = componentTerms.map(group => longestMatch(query, group))
        .filter(part => part.length > 0).sort((a, b) => b.length - a.length)
      const distinct: typeof parts = []
      for (const part of parts) {
        if (distinct.every(p => p.start + p.length <= part.start || part.start + part.length <= p.start)) distinct.push(part)
      }
      if (distinct.length >= 2) score = Math.max(score, distinct.reduce((sum, p) => sum + p.length, 0))
    }
    if (score) matches.push({node, exact: terms.includes(query), score})
  }
  return matches.sort((a, b) => Number(b.exact) - Number(a.exact) || b.score - a.score)
    .slice(0, Math.floor(limit)).map(m => m.node)
}
