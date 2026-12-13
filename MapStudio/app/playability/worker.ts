import { compile, readWorld, type World } from '../../sdk/index.js'
import { evaluatePlaySpace, suggestRepair, type PlayRules } from '../../sdk/playability/index.js'

self.onmessage=({data}:{data:{world:World,rules:PlayRules,fix?:{route:string,blocker:string}}})=>{
  try{
    const site=compile(readWorld(data.world)),{rules,fix}=data
    if(fix)self.postMessage({ops:suggestRepair(site,rules,fix.route,fix.blocker)})
    else self.postMessage({report:evaluatePlaySpace(site,rules)})
  }catch(error){
    self.postMessage({error:error instanceof Error?error.message:String(error)})
  }
}
