// 独立复拍。默认只在控制台列出模型产物，传 --take 时另存带系统配音的可编辑作品。
import {readFile,writeFile} from 'node:fs/promises'
import {parseArgs} from 'node:util'
import {plan,prepare,validate} from '../sdk/index.mjs'
import {generate,shutdown} from '../providers/model.mjs'
import {synthesize} from '../providers/voice.mjs'
const {values}=parseArgs({options:{
  take:{type:'string'},out:{type:'string'},seed:{type:'string',default:'947'},
  scene:{type:'string',multiple:true},observe:{type:'string'},note:{type:'string'}
}})
const seed=Number(values.seed)
if(!Number.isSafeInteger(seed)||seed<0)throw Error('seed 需要非负整数')
if(process.env.NPC_BASE_URL)throw Error('此脚本复核本地模型，请在未设置 NPC_BASE_URL 的终端运行')
const scenes=['review/writer-dialogue.json','examples/moon.json','examples/reference.take.json']
const results=[]
try{
  for(const file of values.scene??scenes){
    const script=JSON.parse(await readFile(file,'utf8'))
    const premise=script.story
    const notes=values.note?[(await readFile(values.note,'utf8')).trim()]:[]
    if(notes.length)script.story=[premise,...notes].join('\n')
    if(values.observe){
      const ext=values.observe.split('.').pop().toLowerCase()
      script.images=['data:image/'+(ext==='jpg'?'jpeg':ext)+';base64,'+(await readFile(values.observe)).toString('base64')]
      delete script.reference
    }
    const providers={synthesize,signal:AbortSignal.timeout(900000),workshop:true,generate:async input=>{
      const response=await generate({...input,seed})
      if(response.value.script)console.log('草稿',response.value.roles,response.value.script)
      return response
    }}
    let result
    const start=performance.now()
    if(values.take&&results.length===0){
      const take=validate(await prepare(script,providers))
      take.voice='system'
      if(notes.length)Object.assign(take,{premise,notes})
      await writeFile(values.take,JSON.stringify(take)+'\n',{flag:'wx'})
      const beats=take.cues.map(({actor,target,action,skill,text})=>({actor,target,action,skill,text}))
      result={file,seed,ms:take.timing.planMs,beats,reference:take.reference,model:take.model,visionModel:take.visionModel}
    }else{
      const draft=await plan(script,providers)
      result={file,seed,ms:Math.round(performance.now()-start),...draft}
    }
    results.push(result)
    console.log(file,result.model,result.ms+'ms',result.visionModel??'',result.reference)
    for(const b of result.beats)console.log('  ',b.actor,b.skill||b.action,b.text||'（无言）')
  }
  if(values.out)await writeFile(values.out,JSON.stringify(results,null,2)+'\n',{flag:'wx'})
}finally{
  shutdown()
}
