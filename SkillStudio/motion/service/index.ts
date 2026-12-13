import {findClip,extractClip} from './library'
import {normalizeTake} from './bvh'
import {motionPrompt} from './prompt'

export interface MotionRequest {
  text:string
  mode?:'auto'|'library'|'model'
  duration?:number
  seed?:number
  hand?:'left'|'right'|'center'
  english?:string
}
export interface MotionResult {
  filename:string
  data:ArrayBuffer
  method:'library'|'model'
  source:string
  prompt:string
  duration:number
}
export interface InferenceInput {prompt:string;duration:number;seed:number}
export type MotionProvider=(input:InferenceInput)=>Promise<Pick<MotionResult,'filename'|'data'|'duration'|'source'>>

/** Accepts raw SprongMotion 1.1 BVH, converting it for standard humanoid import. */
export function sprongProvider(infer:(input:InferenceInput)=>Promise<string>|string):MotionProvider {
  return async input=>({
    data:normalizeTake(await infer(input), input.duration),
    filename:'SprongMotion-'+input.seed+'.bvh',
    duration:input.duration, source:'SprongMotion-14M · CPU'
  })
}

let worker:Worker|undefined,sequence=0
let cleanup:ReturnType<typeof setTimeout>|undefined
const jobs=new Map<number,{resolve:(result:string)=>void;reject:(reason:Error)=>void}>()
function closeWorker(){
  worker?.terminate()
  worker=undefined
  clearTimeout(cleanup)
}
function local(input:InferenceInput){
  return new Promise<string>((resolve,reject)=>{
    clearTimeout(cleanup)
    if(!worker){
      worker=new Worker('./models/sprongmotion.js',{type:'module',name:'SkillStudio Motion'})
      worker.onmessage=({data:{id,bvh,error}})=>{
        const job=jobs.get(id)
        if(error)job?.reject(new Error(error))
        else job?.resolve(bvh)
        jobs.delete(id)
        if(!jobs.size)cleanup=setTimeout(closeWorker,60_000)
      }
      worker.onerror=()=>{
        closeWorker()
        for(const job of jobs.values())job.reject(Error('本地动作模型未能启动，请检查浏览器的 WebAssembly 支持。'))
        jobs.clear()
      }
    }
    const id=++sequence
    jobs.set(id,{resolve,reject})
    worker.postMessage({id,input})
  })
}
async function asset(path:string) {
  const response=await fetch('./'+path)
  if(!response.ok)throw Error('无法加载本地动作库。')
  return response.arrayBuffer()
}

export function createMotionService({provider=sprongProvider(local),read=asset}:{
  provider?:MotionProvider
  read?:(relativePath:string)=>Promise<ArrayBuffer>
}={}) {
  return async (request:MotionRequest):Promise<MotionResult>=>{
    const {mode='auto',duration,seed=1,hand,english}=request
    const text=request.text.trim()
    if(!['auto','library','model'].includes(mode))throw Error('请选择 auto、library 或 model 动作来源。')
    if(hand!==undefined&&!['left','right','center'].includes(hand))throw Error('请选择 left、right 或 center。')
    if(!text&&!english?.trim())throw Error('请描述角色动作。')
    if(duration!==undefined&&!(duration>=.5&&duration<=10))throw Error('动作时长应为 0.5 到 10 秒。')
    if(!(Number.isInteger(seed)&&seed>=0&&seed<=2147483647))throw Error('动作种子应为 0 到 2147483647 的整数。')
    const match=findClip(text)
    if(mode==='library'&&!match)throw Error('动作库没有精确匹配，请切换到自动或生成模式。')
    const needsHand=match&&/^(Spellcast|1H_Melee|Throw)/.test(match[1])&&(hand==='left'||hand==='center')
    const useModel=mode==='model'||(mode==='auto'&&(english?.trim()||needsHand))
    if(match&&!useModel){
      const [actor,name]=match
      const result=extractClip(await read('actors/'+actor+'.glb'),name,duration)
      return {...result,method:'library',filename:name+'.glb',source:actor==='mage'?'KayKit':'Quaternius',prompt:name}
    }
    const prompt=motionPrompt(text,hand,english)
    const result=await provider({prompt,duration:duration??2,seed})
    return {...result,method:'model',prompt}
  }
}

export const generateMotion=createMotionService()
