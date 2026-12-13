import {hash} from './geometry.js'
import type {Item} from './library.js'
import type {Node} from './model.js'

/** Resolve the style seen on the original object before assigning a new ID.
 * The procedural generator seeds an omitted style from the ID. Imported
 * models default to the first assembly. Scatter already records its choice. */
export function visibleVariant(node:Pick<Node,'id'|'body'>,item?:Item):number{
  const explicit=node.body.kind==='prop'?node.body.variant:undefined
  if(!item)return explicit??hash(node.id)%3
  const procedural=item.source==='procedural'
  const index=explicit??(procedural?hash(node.id)%3:0)
  return index%(item.variants?.length??(procedural?3:1))
}
