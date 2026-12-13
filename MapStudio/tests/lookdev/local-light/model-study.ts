import { localModelPlanner,rulePlanner, type Brief } from '../../../app/lookdev/local-light/planner.js'
import { writeFile } from 'node:fs/promises'

// Same inventory, a swapped label and a painted region. No scene attachments
// or private project names go to inference. All requests run sequentially.
const visible=[{id:'item_a',name:'展台'},{id:'item_b',name:'立柱'}]
const briefs:Brief[]=[
  {visible,selected:[],painted:false,text:'调亮展台，稍微偏暖，但保护立柱。'},
  {visible:[{id:'item_a',name:'立柱'},{id:'item_b',name:'展台'}],selected:[],painted:false,text:'调亮展台，稍微偏暖，但保护立柱。'},
  {visible,selected:[],painted:true,text:'让这一笔在画面里退后一些，光色像阴天的天光。'}]
const result=[]
for(const planner of [rulePlanner,localModelPlanner('http://127.0.0.1:47960')]){
  for(const brief of briefs){
    const start=performance.now()
    try{result.push({brief,plan:await planner.plan(brief),seconds:(performance.now()-start)/1000})}
    catch(e){result.push({brief,error:(e as Error).message,output:(e as {modelOutput?:unknown}).modelOutput,seconds:(performance.now()-start)/1000})}
  }
}
const json=JSON.stringify(result,null,2)
if(process.argv[2])await writeFile(process.argv[2],json)
console.log(json)
