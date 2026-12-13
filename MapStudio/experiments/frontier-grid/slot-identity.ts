import type {Project} from '../../app/files.js'
import {assetSchema,type Asset,type Node} from '../../sdk/model.js'
import type {Part} from './mesh.js'

// 三角函数在不同 JS 引擎中末位可不同。只规整长度为 1 的法线的近零分量。
// 历史工程的字节、摘要与引用保持原样。
export function normalComponent(v:number){return Math.abs(v)<=64*Number.EPSILON?0:v}

// 场景坐标以米计。按运算的舍入误差判断，不用编辑网格或碰撞余量。
function roundoff(a:number,b:number){
 return Math.abs(a-b)<=32*Number.EPSILON*Math.max(1,Math.abs(a),Math.abs(b))
}
export function sameSlot(expected?:Node,live?:Node){
 if(!expected||!live)return expected===live
 if(!expected.position.every((x,i)=>roundoff(x,live.position[i])))return false
 // 朝向、比例、材质、锁定状态、名字、素材引用和其它手改都必须一致。
 return JSON.stringify(expected)===JSON.stringify({...live,position:expected.position})
}

function compatible(a:Asset,b:Asset){
 if(a.id!=='fg_'+a.hash.slice(0,24)||a.name!==b.name||!roundoff(a.radius,b.radius))return false
 // radius 来源于 Math.hypot。其余尺寸、来源、许可和属性仍严格比较。
 return JSON.stringify(assetSchema.parse({...a,id:b.id,hash:b.hash,radius:b.radius}))===JSON.stringify(assetSchema.parse(b))
}

// 仅在 openProject 已校验原附件摘要后调用。可规整的区间由本机生成器给出，
// 绝不从待测 GLB 取偏移。全文件再做 SHA-256，涵盖顶点、颜色、材质和所有其余字节。
async function equivalent(blob:Blob,part:Part){
 if(!part.normals||blob.size!==part.blob.size)return false
 const bytes=await blob.arrayBuffer(),data=new DataView(bytes)
 const {offset,count}=part.normals
 for(let i=0;i<count;i++){
  const at=offset+i*4
  data.setFloat32(at,normalComponent(data.getFloat32(at,true)),true)
 }
 const hash=await crypto.subtle.digest('SHA-256',bytes)
 return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')===part.asset.hash
}

// 每个工程使用自己的素材映射。同一编辑器内读取、预览和确认沿用原始 ID，
// 不注册一套等价模型，也不把旧工程的编号带到别的工程里。
export async function projectKit(kit:Map<string,Part>,project:Project){
 const result=new Map(kit)
 const indexed=new Map(project.world.assets.map(a=>[a.id,a]))
 for(const [key,part] of kit){
  const existing=indexed.get(part.asset.id)
  if(existing){
   if(existing.hash!==part.asset.hash)throw Error('工程中的素材编号冲突。')
   continue
  }
  for(const asset of project.world.assets){
   if(!compatible(asset,part.asset))continue
   const blob=project.media.get(asset.hash)
   if(blob&&await equivalent(blob,part)){
    result.set(key,{...part,asset,blob})
    break
   }
  }
 }
 return result
}
