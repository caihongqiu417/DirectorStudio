import {blank,catalog,compile,dist2,horizontal,readWorld,rect,type Compiled,type NewNode,type Scatter,type Terrain,type XZ} from '../sdk/index.js'
import {planting} from '../sdk/planting.js'

export const mixes={
  meadow:['poppy','oxeye','coreopsis','salvia'],
  grass:['silvergrass'],
  solitary:['poppy'],
  woodland:['fern','underbrush','shrub','weed'],
  timber:['pine','birch'],
}
const library=catalog({assets:[]})

export function brush(size=20,assets=mixes.meadow,options:Partial<Scatter>={},id='fresh'){
  const layer=planting(rect([0,0],size),assets.map(a=>library.get(a)!))
  return {id,name:'群落',body:{...layer,seed:27,...options}}
}

export function site(nodes:NewNode[],terrain:Partial<Terrain>={}){
  const base=blank('群落复测',347,'map')
  return compile(readWorld({...base,terrain:{...base.terrain,...terrain},nodes}))
}

/** Occupancy measures roots, independent of texture, camera, canopy and sway. */
export function distribution(snapshot:Compiled,size:number){
  const positions:{asset:string,p:XZ}[]=[]
  const touched=[new Set<string>(),new Set<string>()],species:Record<string,number>={}
  for(const n of snapshot.objects){
    if(n.body.kind!=='prop'||n.sample===undefined)continue
    const p=horizontal(n.position),asset=n.body.asset
    positions.push({asset,p})
    species[asset]=(species[asset]??0)+1
    for(const [i,cells] of touched.entries()){
      const [x,z]=p.map(t=>Math.floor((t+size/2)/(i+1)))
      cells.add(x+','+z)
    }
  }
  let same=0
  for(const a of positions){
    let best=Infinity,asset=''
    for(const b of positions){
      if(a===b)continue
      const d=dist2(a.p,b.p)
      if(d<best){best=d;asset=b.asset}
    }
    if(a.asset===asset)same++
  }
  const n=positions.length
  return {n,species,empty1m:1-touched[0].size/size**2,empty2m:1-4*touched[1].size/size**2,
    sameNearest:n>1?same/n:null,randomSame:n>1?Object.values(species).reduce((sum,m)=>sum+m*(m-1),0)/(n*(n-1)):null}
}
