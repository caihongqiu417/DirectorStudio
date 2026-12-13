/** Local model comparison. Do not post a player's scene to the provider. */
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {catalog} from '../sdk/library.js'
import {blank} from '../sdk/model.js'
import type {Compiled} from '../sdk/compiler.js'
import {suggestPattern} from '../sdk/pattern-intent.js'

const base=process.env.MAP_URL??'http://127.0.0.1:47960'
const folder=process.env.MAP_REPORTS!
if(!folder||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('请指定本机工作台和全新实测目录')
const status=await (await fetch(base+'/api/status')).json()
if(!status.local||!status.ready)throw Error('需要已启用的本地模型')
await mkdir(folder)
const site={library:catalog(blank())} as Compiled
const examples:[string,boolean,string[],number|undefined,string?][]=[
  ['长椅和盆栽轮流放，围一圈，一共八件，朝里面',true,['bench','plant'],8,'inward'],
  ['枫树和白桦交替摆，总共七棵',false,['maple','birch'],7],
  ['有点空，来几个能坐的吧',false,['bench','chair','stool','armchair','sofa'],undefined],
  ['这边来六个隔离墩，面朝右',false,['barrier'],6,'right'],
  ['就这种路边开的小白花吧',false,['oxeye'],undefined],
  ['放一圈办公桌，都朝外',true,['desk'],undefined,'outward'],
  ['白桦和枫树交替摆，总共七棵',false,['birch','maple'],7],
  ['石雕像放两边，一共两个',true,[],2],
  ['想种点黄花，连着种一排',false,['coreopsis','flower'],undefined],
  ['我想多来点红色的花',false,['poppy'],undefined],
  ['放些会开紫花的植物吧',false,['salvia','lilac'],undefined],
  ['前面放几张能喝茶的桌子',false,['teatable'],undefined],
  ['要不摆点能装水的东西',false,['bucket','jar','vessel','barrel','wood','bowl','vase'],undefined],
]
const report:unknown[]=[]
for(const [request,closed,choices,count,facing] of examples){
  const start=performance.now(),calls:unknown[]=[]
  try{
    const result=await suggestPattern(site,closed,request,async(task,signal)=>{
      const response=await fetch(base+'/api/chat',{method:'POST',headers:{origin:base,'content-type':'application/json'},
        body:JSON.stringify(task),signal})
      const data=await response.json()
      calls.push(data)
      if(!response.ok)throw Error(data.error)
      return data
    })
    const exact=request.includes('交替')||request.includes('轮流')
    const success=result.count===count&&result.facing===facing&&(exact?JSON.stringify(result.assets)===JSON.stringify(choices):
      result.assets.length>0&&result.assets.every(k=>choices.includes(k)))
    report.push({request,closed,result,success,calls,ms:performance.now()-start})
    console.log(request,result,success)
  }catch(e){
    const error=(e as Error).message
    const success=!choices.length&&calls.length===0&&error.includes('128')
    report.push({request,closed,error,success,calls,ms:performance.now()-start})
    console.log(request,error.slice(0,90),success)
  }
  await writeFile(join(folder,'trace.json'),JSON.stringify({status,report},null,2))
}
