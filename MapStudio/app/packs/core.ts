import {z} from 'zod'
import {compile,type Asset,type Compiled,type Op,type World,type XYZ} from '../../sdk/index.js'

const digest=z.string().regex(/^[0-9a-f]{64}$/)
const text=z.string().trim().min(1).max(120)
const key=z.string().regex(/^[a-z0-9][a-z0-9-]{0,60}$/)
const length=z.number().positive().max(5000)
const size=z.tuple([length,length,length])
const part=z.object({
  key,pack:key,file:z.string().regex(/^[a-z0-9-]+\.glb$/),sha256:digest,
  name:text,author:text,source:text,sourceHash:digest,redistribution:text,
  license:z.enum(['项目原创几何 · 贴图 CC0-1.0','CC0-1.0']),tags:z.array(text).max(22),
  size,originalSize:size,textures:z.array(key).nonempty(),triangles:z.number().int().positive().max(12000),
  bytes:z.number().int().positive().max(5*1024*1024),portal:z.tuple([length,length]).optional(),
  walk:z.array(z.tuple([z.number(),z.number(),z.number()])).optional(),
  seam:z.enum(['x','xz']).optional(),
})
const manifest=z.object({
  format:z.literal('zaojing/parts@1'),units:z.literal('m'),axes:z.literal('RH +Y up +Z front'),
  materials:z.record(key,z.object({
    license:z.literal('CC0-1.0'),source:z.url({protocol:/^https$/}),
    authors:z.array(text).nonempty(),
  })),items:z.array(part).min(1).max(500),
})
export type Part=z.infer<typeof part>
export type Entry={part:Part,asset:Asset}

export function parseManifest(data:unknown){
  const checked=manifest.safeParse(data)
  if(!checked.success)throw Error('请核对分件清单、单位与许可 · '+checked.error.issues[0].path.join('.'))
  const doc=checked.data
  for(const field of ['file','key','sha256'] as const){
    if(new Set(doc.items.map(i=>i[field])).size!==doc.items.length)throw Error('清单重复 · '+field)
  }
  for(const i of doc.items){
    if(i.textures.some(t=>!doc.materials[t]))throw Error(i.name+' 缺少贴图作者或许可')
    if(i.portal&&(i.portal[0]>=i.size[0]||i.portal[1]>=i.size[1]))throw Error(i.name+' 门洞尺寸超出模型')
  }
  return doc
}

export type Placement={key:string,at:XYZ,yaw?:number,id:string,group?:string}
export function place(entries:Entry[],placements:Placement[]):Op[]{
  const byKey=new Map(entries.map(e=>[e.part.key,e]))
  return placements.map(({key,at,yaw=0,id,group})=>{
    const entry=byKey.get(key)
    if(!entry)throw Error('请先导入缺少的部件 · '+key)
    const {part,asset}=entry
    return {op:'insert',node:{id,name:asset.name,group:group??part.tags[0],
      position:at,rotation:[0,yaw,0],snap:'absolute',body:{kind:'prop',asset:asset.id}}}
  })
}

/** Bind by bytes, even when a previous import has a different name or ID.
 * Never silently resize pieces in a user's existing world. */
export function plan(world:World,incoming:Entry[]){
  const byHash=new Map(world.assets.map(a=>[a.hash,a]))
  const ops:Op[]=[],reused:string[]=[]
  const entries=incoming.map(({part,asset})=>{
    const old=byHash.get(asset.hash)
    if(old){
      if(Math.abs(old.height-asset.height)>.001)throw Error(old.name+' 已有不同的高度，请先核对比例。')
      reused.push(part.key)
      return {part,asset:old}
    }
    if(world.assets.some(a=>a.id===asset.id))throw Error('工程里的素材编号冲突 · '+asset.name)
    ops.push({op:'asset',asset})
    return {part,asset}
  })
  return {entries,ops,reused}
}

export const search=(entries:Entry[],query:string)=>{
  const norm=(s:string)=>s.normalize('NFKC').toLowerCase()
  const terms=norm(query).trim().split(/[\s，,]+/)
  return entries.filter(({part,asset})=>{
    const line=norm([asset.name,...asset.tags,asset.license,asset.source,part.key,...part.tags].join(' '))
    return terms.every(t=>line.includes(t))
  })
}

/** Pack clearances are authored in metres. Asset dimensions share the
 * height-normalised coordinate frame used by the SDK for measured bounds. */
export function assetPortal(part:Part):Asset['portal']{
  if(!part.portal)return undefined
  const [width,height]=part.portal
  return {width:width/part.size[1],height:height/part.size[1]}
}

/** Native portal assets have already been compiled. For earlier projects,
 * compile the missing declarations from the matching source manifest in a
 * read-only view. Preserve the caller's obstacles for all other objects. */
export function withOpenings(site:Compiled,parts:Part[]):Compiled{
  const byHash=new Map(parts.map(p=>[p.sha256,p]))
  const legacy=new Set<string>()
  const assets=site.world.assets.map(asset=>{
    const part=byHash.get(asset.hash)
    if(asset.portal||!part?.portal)return asset
    legacy.add(asset.id)
    return {...asset,portal:assetPortal(part)}
  })
  const owners=new Set(site.objects.filter(node=>
    node.body.kind==='prop'&&legacy.has(node.body.asset)).map(node=>node.id))
  if(!owners.size)return site
  const measured=compile({...site.world,assets})
  return {...site,obstacles:site.obstacles.filter(o=>!owners.has(o.id))
    .concat(measured.obstacles.filter(o=>owners.has(o.id)))}
}
