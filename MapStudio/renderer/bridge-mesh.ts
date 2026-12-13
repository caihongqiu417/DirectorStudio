import {Group} from 'three'
import type {Ground,Road} from '../sdk/land.js'
import {bridgeStructure,type BridgeFace} from '../sdk/landform/bridge.js'
import {Batch,type Palette} from './kit.js'

/** Preserve the deck as the first mesh for measuring the support surface.
 * World-space triangles, stations and contact volumes all come from the SDK.
 * Separate batches preserve part identity even when finishes are identical. */
export function bridgeMesh(ground:Ground,road:Road,pal:Palette){
  const parts=new Map<BridgeFace['role'],Batch>()
  const finish={
    deck:pal.finish(road.route.surface),beam:pal.finish('wood','#987457'),
    pier:pal.finish('stone','#aaa18e'),rail:pal.finish('board','#a1a19a'),post:pal.finish('wood','#8e7156')
  }
  for(const {role,points,uv,shade} of bridgeStructure(ground,road).faces){
    const batch=parts.get(role)??new Batch()
    batch.face(finish[role],points,uv,[shade,shade,shade])
    parts.set(role,batch)
  }
  const root=new Group()
  root.name=road.node.name
  for(const [role,batch] of parts){
    const meshes=batch.emit(role).children.slice()
    for(const m of meshes){m.userData.bridgeRole=role;root.add(m)}
  }
  return root
}
