import {surfaceIds,type Surface} from './model.js'
import {surfaces} from './library.js'

/** Author vocabulary for the existing material catalogue. Resolve one
 * attributed noun phrase, never search a prompt for a construction verb. */
const aliases:Record<Surface,string[]>={
  meadow:['草地','青草','草坪'],soil:['腐殖土','林地土'],dirt:['土','泥土','夯土'],
  rock:['岩石','岩面'],slate:['覆苔岩石'],gravel:['碎石','砾石','砂石','砂砾石'],
  sand:['沙','细沙','沙子'],moss:['苔石','覆苔石板'],paving:['石板铺装','铺路石'],
  stone:['石','石砌','石头','石材'],ashlar:['方石','旧石砌体'],plaster:['灰泥','石灰'],
  vermillion:['朱漆','朱红漆'],wood:['木','木材','木头','木制'],board:['旧木板','风化木板'],
  roof:['灰瓦','青灰瓦'],terracotta:['红瓦','陶土瓦'],brick:['砖','砖砌','烧结砖'],
  metal:['金属','钢板','铁板'],rust:['锈蚀金属','生锈铁板'],cement:['水泥','水泥板'],
  asphalt:['柏油','沥青混凝土'],tile:['大理石板'],bark:['树皮纹'],brickwork:['砂岩砌块'],
  concrete:['工业混凝土地坪'],mud:['泥浆','淤泥'],bronze:['黄铜板'],glass:['玻璃板'],canvas:['帆布面料'],
}
const names=new Map<string,Surface>()
for(const id of surfaceIds)for(const name of [id,surfaces[id],...aliases[id]]){
  if(names.has(name)&&names.get(name)!==id)throw Error('材料别名重复 '+name)
  names.set(name,id)
}

export function quotedMaterial(quote:string){
  const noun=quote.trim().toLowerCase()
  // Compounds like a named finish on a road or facade retain the complete
  // material word. Avoid substring matches between different stone products.
  return names.get(noun)??names.get(noun.replace(/(?:道路|小路|路面|路|墙面|外墙|墙|地面|屋面|屋顶|房|屋)$/u,''))
}
