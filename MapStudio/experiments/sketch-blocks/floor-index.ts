import {compile,deg,rotate,walker,type Compiled} from '../../sdk/index.js'
import {compileAssembly,inspectAssembly,prismOf,walkingSite,type AssemblyBook} from '../../sdk/assembly-query.js'

// Keep SDK obstacle lists, sections, roads and floor sampling. Only reduce
// the set of prisms tested on each point query. Each cell retains original
// insertion order, including equal-height coplanar supports.
export function indexedSite(book:AssemblyBook):Compiled{
  const site=compileAssembly(book)
  if((site.sections?.length??0)<50)return site
  const {world,manifest}=book.save(),source=compile(world)
  const all=manifest.recipes.flatMap(r=>inspectAssembly(source,r).prisms).filter(p=>source.byId.has(p.id))
  for(const m of manifest.loose){
    const n=source.byId.get(m.id)
    if(n)all.push(prismOf(n,m))
  }
  const bins=new Map<string,typeof all>(),wide=new Set<number>()
  const cell=(v:number)=>Math.floor(v/2)
  let total=0
  for(const [i,p] of all.entries()){
    const {origin,yaw,roll,height,footprint}=p
    const cos=Math.cos(roll*deg),sin=Math.sin(roll*deg)
    let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity
    const margin=(p.walkable||p.overhead?0:walker.radius)+.00001
    for(const [x,z] of footprint)for(const y of [0,height]){
      const [u,v]=rotate([x*cos-y*sin,z],yaw)
      l=Math.min(l,cell(origin[0]+u-margin));r=Math.max(r,cell(origin[0]+u+margin))
      t=Math.min(t,cell(origin[2]+v-margin));b=Math.max(b,cell(origin[2]+v+margin))
    }
    const size=(r-l+1)*(b-t+1)
    if(size>600||total+size>120000){wide.add(i);continue}
    total+=size
    for(let x=l;x<=r;x++)for(let z=t;z<=b;z++){
      const k=x+'/'+z
      if(!bins.has(k))bins.set(k,[])
      bins.get(k)!.push(p)
    }
  }
  const cache=new Map<string,Compiled['ground']>()
  const ground=Object.create(source.ground) as Compiled['ground']
  ground.walkSpace=(p,y,step,contact)=>{
    const key=cell(p[0])+'/'+cell(p[1])
    if(!bins.has(key)&&!wide.size)return source.ground.walkSpace(p,y,step,contact)
    const k=bins.has(key)?key:'wide'
    let local=cache.get(k)
    if(!local){
      const list=bins.get(key)??[]
      const prisms=wide.size?all.filter((q,i)=>wide.has(i)||list.includes(q)):list
      local=walkingSite(source,[{prisms}]).ground
      cache.set(k,local)
    }
    return local.walkSpace(p,y,step,contact)
  }
  return {...site,ground}
}
