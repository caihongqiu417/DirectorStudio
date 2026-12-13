import { z } from 'zod'
import { lightSchema, skySchema, terrainSchema, viewSchema, xz, xyz } from './model.js'

/** World-space placement, independent of the host engine. Each GLB holds only
 * local geometry. Groups and source ids express ownership, never a second TRS. */
const digest=z.string().regex(/^[0-9a-f]{64}$/)
const vector=z.tuple([z.number(),z.number(),z.number()])
const quaternion=z.tuple([z.number(),z.number(),z.number(),z.number()])
export const placementSchema=z.strictObject({
  id:z.string().min(1), sourceId:z.string().min(1), sample:z.number().int().nonnegative().optional(),
  name:z.string(), group:z.string(), note:z.string(), locked:z.boolean(),
  kind:z.enum(['building','path','prop','shape','patch','light','terrain','water','cover']),
  translation:vector, rotation:quaternion, scale:vector, mesh:digest.optional(),
  collision:z.enum(['none','floor','solid']), light:lightSchema.optional(),
})
export type Placement=z.infer<typeof placementSchema>
export const exchangeSchema=z.strictObject({
  format:z.literal('zaojing/exchange@1'), coordinates:z.literal('RH_Y_UP_METRES_XYZW'),
  id:z.string(), title:z.string(), worldSHA256:digest, creditsSHA256:digest,
  navigationSHA256:digest.optional(),
  markers:z.array(z.strictObject({id:z.string(),translation:vector,tags:z.array(z.string())})).optional(),
  terrain:terrainSchema, sky:skySchema,
  sun:z.strictObject({toward:xyz,color:xyz,intensity:z.number()}),
  hemisphere:z.strictObject({sky:vector,ground:vector}).optional(),
  cameras:z.array(z.strictObject({name:z.string(),view:viewSchema})),
  meshes:z.array(z.strictObject({
    hash:digest, bytes:z.number().int().positive(), min:vector, max:vector,
    triangles:z.number().int().positive(), materials:z.number().int().positive(),
  })),
  nodes:z.array(placementSchema),
  obstacles:z.array(z.strictObject({
    id:z.string(),center:xz,yaw:z.number(),half:z.tuple([z.number().nonnegative(),z.number().nonnegative()]),
    round:z.boolean(),low:z.number(),high:z.number(),
  })),
  notes:z.array(z.string()),
})
export type Exchange=z.infer<typeof exchangeSchema>

/** Validate identity and cross references before opening any model files. */
export function readExchange(input:unknown):Exchange {
  const doc=exchangeSchema.parse(input)
  const ids=new Set<string>(), meshes=new Set(doc.meshes.map(m=>m.hash))
  if(meshes.size!==doc.meshes.length)throw Error('重复的模型摘要')
  if(doc.markers&&(!doc.navigationSHA256||new Set(doc.markers.map(m=>m.id)).size!==doc.markers.length))
    throw Error('玩法标记重复或缺少导航文件摘要')
  for(const n of doc.nodes) {
    if(ids.has(n.id))throw Error('重复的导出编号 '+n.id)
    ids.add(n.id)
    if(Math.abs(Math.hypot(...n.rotation)-1)>1e-5||n.scale.some(k=>k<=0))
      throw Error('无效的变换 '+n.id)
    if(n.mesh?!meshes.has(n.mesh):!['light','patch'].includes(n.kind)||n.collision!=='none')
      throw Error('模型引用缺失 '+n.id)
    if((n.kind==='light')!==!!n.light)throw Error('灯光数据不匹配 '+n.id)
  }
  for(const o of doc.obstacles)if(!ids.has(o.id))throw Error('碰撞体没有所属对象 '+o.id)
  return doc
}

export function meshPath(hash:string) {
  return 'Models/'+digest.parse(hash)+'.glb'
}
