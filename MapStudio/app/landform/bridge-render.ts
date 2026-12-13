import type {Ground,Road} from '../../sdk/index.js'
import {bridgeStructure} from '../../sdk/landform/bridge.js'
import {Batch,type Palette} from '../../renderer/kit.js'

/** Bridge triangles are already in world metres. Only material selection and
 * batching live here. Never orient a second set of beams from a tangent. */
export function bridgeRibbon(land:Ground,road:Road,pal:Palette){
  const bridge=bridgeStructure(land,road)
  const finishes={
    deck:pal.finish(road.route.surface),
    beam:pal.finish('wood','#987457'),
    pier:pal.finish('stone','#aaa18e'),
    rail:pal.finish('board','#a1a19a'),
    post:pal.finish('wood','#8e7156'),
  }
  const batch=new Batch()
  // Batch emits material bins in insertion order. The SDK starts with the deck
  // and each finish above has a distinct key, including for a timber deck.
  const roles=new Set<keyof typeof finishes>()
  for(const {role,points,uv,shade} of bridge.faces){
    batch.face(finishes[role],points,uv,[shade,shade,shade])
    roles.add(role)
  }
  const root=batch.emit(road.node.name)
  let index=0
  for(const role of roles)root.children[index++].userData.bridgeRole=role
  return root
}
