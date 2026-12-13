import {createCatalog, findNodes, type CatalogNode} from './index.js'

// Add the community's own expression to an existing item in an editable copy.
const nodes: CatalogNode[] = createCatalog().map(({node}) => node.id === 'path.return'
  ? {...node, aliases: [...node.aliases, '兜一圈飞回来']}
  : node)
const catalog = createCatalog(nodes)
for (const [phrase, results] of [
  ['蓄力时间太长了', findNodes(catalog, '蓄力时间太长了', {kind: 'timing'})],
  ['让它兜一圈飞回来', findNodes(catalog, '让它兜一圈飞回来', {slot: 'path'})],
  ['打空才接第二招', findNodes(catalog, '打空才接第二招', {kind: 'trigger'})],
  ['起手腾空，丢个光球追人', findNodes(catalog, '起手腾空，丢个光球追人', {kind: 'segment', limit: 1})],
] as const) {
  console.log(phrase, '→', results.map(node => node.label).join(' / '))
}
