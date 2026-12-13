import {Ground,dist,buildingSchema,entrySlabs,rotate,type Action,type World,type XZ} from '../index.js'
import {bearingPoint} from '../compass.js'

type Layer=Extract<Action,{action:'land'|'coast'}>
type House=Extract<Action,{action:'build'}>
type Elevation='低处'|'高处'|'水边'|'不限'

/** Resolve an approximate relative location before the footprint solver.
 * Sample dry ground without the house's own foundation. Among sites in
 * the requested third, minimise cut / fill and deviation in metres.
 * For a waterside request, prefer the nearest dry footprint to water. */
export function chooseLot(world:World,layer:Layer,house:House,elevation:Elevation):XZ|undefined{
  if(!house.at||elevation==='不限')return
  const terrain=layer.action==='coast'?{...world.terrain,...layer,water:layer.level}:{...world.terrain,...layer}
  const ground=new Ground({...world,terrain}),span=terrain.span
  const origin:XZ=typeof house.at==='string'?bearingPoint(house.at,span/4):
    [(house.at[0]/100-.5)*span,(house.at[1]/100-.5)*span]
  // Sample at about one footprint radius, bounded to 4–32 intervals
  // independent of world size. The radius does not depend on final yaw.
  const scale=house.scale??1
  const radius=Math.hypot(house.width,house.depth)*scale/2
  const count=Math.max(4,Math.min(32,Math.ceil(span/radius)))
  const step=span/count
  const lots:{at:XZ,y:number,cost:number}[]=[],wet:XZ[]=[]
  function sample(at:XZ){
    const [x,z]=at,y=ground.height(at)
    if(terrain.water!==null&&y<=terrain.water){wet.push(at);return}
    if(Math.max(Math.abs(x),Math.abs(z))+radius>span/2)return
    const edge=[ground.height([x-radius,z]),ground.height([x+radius,z]),
      ground.height([x,z-radius]),ground.height([x,z+radius]),y]
    const low=Math.min(...edge)
    if(terrain.water!==null&&low<=terrain.water)return
    lots.push({at,y,cost:dist(origin,at)+Math.max(...edge)-low})
  }
  sample(origin)
  for(let i=0;i<=count;i++)for(let j=0;j<=count;j++)sample([i*step-span/2,j*step-span/2])
  if(!lots.length)return
  if(elevation==='水边'){
    if(!wet.length)return
    for(const lot of lots)lot.y=Math.min(...wet.map(p=>dist(p,lot.at)))
    // A dry centre by itself is insufficient. The nearest wet sample
    // must lie just beyond the site's footprint or its nearest viable band.
    const nearest=Math.min(...lots.map(l=>l.y))
    return asPercent(lots.filter(l=>l.y<=nearest+step).sort((a,b)=>a.cost-b.cost)[0].at)
  }
  lots.sort((a,b)=>elevation==='高处'?b.y-a.y:a.y-b.y)
  const nearest=lots.slice(0,Math.ceil(lots.length/3)).sort((a,b)=>a.cost-b.cost)[0]
  return asPercent(nearest.at)
  function asPercent([x,z]:XZ):XZ{return [(x/span+.5)*100,(z/span+.5)*100]}
}

/** Translate a single undirected lighting request into a position beyond
 * the approach steps, within light range. Never relocate explicit lights. */
export function porchLight(house:House,light:Extract<Action,{action:'light'}>,span:number){
  if(!house.at||light.at||light.along)return
  const origin:XZ=typeof house.at==='string'?bearingPoint(house.at,span/4):
    [(house.at[0]/100-.5)*span,(house.at[1]/100-.5)*span]
  const {width,depth,porch,frame,entry}=house
  const slabs=entrySlabs(buildingSchema.parse({kind:'building',width,depth,porch,frame,entry}))
  const front=Math.max(...slabs.map(s=>s.z+s.depth/2))*(house.scale??1)
  // Allow the facade to receive the inner three quarters of the light.
  const [x,z]=rotate([0,front+light.distance/4],house.yaw??0)
  const at:XZ=[origin[0]+x,origin[1]+z]
  if(Math.max(Math.abs(at[0]),Math.abs(at[1]))>=span/2)throw Error('门前没有足够的灯光空间，请先指定灯的位置。')
  light.at=[(at[0]/span+.5)*100,(at[1]/span+.5)*100]
}
