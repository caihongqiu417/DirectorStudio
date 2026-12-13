/** Run in isolation, with no other local inference worker. Only the generated
 * diagram is sent. This CLI enables trace output in this process only, to
 * inspect truncated grammar generations without logging a user's session. */
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Inference} from '../server/inference.mjs'
import {blank,compile,task,perception} from '../sdk/index.ts'

process.env.ZAOJING_TRACE='1'
const engine=new Inference(process.cwd())
const status=await engine.status()
if(!status.local||status.provider!=='llama.cpp'||!status.vision)throw Error('需要本机视觉模型。')
const root=process.env.MAP_REPORTS||join(tmpdir(),'Zaojing-dev','reports')
const study=process.env.STUDY||'study'
const reference=JSON.parse(await readFile(join(root,study,'joint2-0.json'),'utf8'))
const image='data:image/png;base64,'+(await readFile(join(root,'diagrams','0.png'))).toString('base64')
const board={id:'ref1',role:'plan',name:'plan',angle:'正交俯视，朝向图上为北，长边100米',width:800,height:800,pins:[],hash:reference.imageHash}
const site=compile({...blank('研究',35,'ab'),terrain:{...blank().terrain,span:100},boards:[board]})
const request=task(site,{selection:{ids:[]},planBoard:board.id},reference.request,[{board,image}])
const signal=new AbortController().signal
async function inspect(name,input){
  console.log(name)
  try{
    const output=await engine.chat({...input,vision:true,seed:35,limit:650},signal)
    console.log(output.timing,output.usage)
  }catch(error){console.log(String(error))}
}
try{
  await inspect('direct with full context',request)
  await inspect('direct with short context',{...request,messages:[
    {role:'system',content:'按指令输出 JSON。summary 简述改动。actions 逐件列出动作，所有位置是 0–100 的图面百分比，左上原点，向右向下增大。物体位置 at、路径控制点 points，长度单位米。'},
    {role:'user',content:request.messages[1].content.slice(1)},
  ]})
  await inspect('image observations',perception({board,image}))
}finally{engine.close()}
