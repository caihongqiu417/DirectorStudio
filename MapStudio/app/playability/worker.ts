import { compile, readWorld, type World, type XZ } from '../../sdk/index.js'
import { evaluatePlaySpace, planFrontages, planLandform, suggestRepair, type PlayRules } from '../../sdk/playability/index.js'

export type EditRequest = {building:string} | {hill:XZ} | {rules:PlayRules,fix:{route:string,blocker:string}}
type Request={world:World} & (EditRequest | {rules:PlayRules})

self.onmessage=({data}:{data:Request})=>{
  try{
    const site=compile(readWorld(data.world))
    if('building' in data)self.postMessage({ops:planFrontages(site,[data.building])})
    else if('hill' in data)self.postMessage({ops:planLandform(site,data.hill)})
    else if('fix' in data)self.postMessage({ops:suggestRepair(site,data.rules,data.fix.route,data.fix.blocker)})
    else self.postMessage({report:evaluatePlaySpace(site,data.rules)})
  }catch(error){
    self.postMessage({error:error instanceof Error?error.message:String(error)})
  }
}
