/** Public assembly entry. The movement, visibility and clearance queries
 * share the very same solids, including members detached from a recipe. */
export * from './assembly/index.js'
import {AssemblyBook,inspectAssembly,prismOf,sectionsAt,walkingSite} from './assembly/index.js'
import {compile,walker,type Compiled} from './compiler.js'
import {rotate} from './geometry.js'
import type {XZ} from './model.js'

export function compileAssembly(book:AssemblyBook,radius:number=walker.radius):Compiled{
  const {world,manifest}=book.save()
  const source=compile(world)
  const prisms=manifest.recipes.flatMap(r=>inspectAssembly(source,r).prisms)
    .filter(p=>source.byId.has(p.id))
  for(const contact of manifest.loose){
    const n=source.byId.get(contact.id)
    if(n)prisms.push(prismOf(n,contact))
  }
  const site=walkingSite(source,[{prisms}],[],radius)
  const sections:Compiled['sections']=prisms.map(prism=>{
    const {origin,yaw,id,roll,height,footprint,walkable,overhead}=prism
    // Upright side obstacles have a constant horizontal section. Steps and
    // overhead parts are evaluated vertically, never widened into walls.
    const side=roll||walkable||overhead?undefined:{
      low:origin[1],high:origin[1]+height,
      outline:footprint.map((p):XZ=>{
        const [x,z]=rotate(p,yaw)
        return [origin[0]+x,origin[2]+z]
      })
    }
    return {id,side,at:p=>sectionsAt(prism,p)}
  })
  return {...site,sections}
}
