import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {observe} from '../bedmesh/solve.mjs'
import {routebound,signature} from './index.mjs'

const [base,out,name,shift='0',first='3',stretch='2',threshold='.7',before='3',after='2',ramp='2',share,pitch='.024',depth]=process.argv.slice(2)
if(!out||!name)throw Error('需要原始目录、输出目录和片名')
const read=async key=>JSON.parse(await readFile(join(base,key+'.json'),'utf8'))
const record=(await read('report')).records.find(c=>c.name===name)
if(!record)throw Error('原始清单中没有这个片名')
const take=await read(name+'.take'),measured=await read(name)
const {actor:id,crate:boxId}=take.metadata.port.extras
const request={id,boxId,axis:[1,0,0],signature:record.token,proof:record.proof,shiftMM:Number(shift),
  clock:{first:Number(first),stretch:Number(stretch),threshold:Number(threshold),before:Number(before),after:Number(after),ramp:Number(ramp)}}
if(depth!==undefined)request.depthMM=Number(depth)
if(share!==undefined&&share!=='off'){
  const params=pitch==='knee'?{knee:true}:pitch==='joint'?{joint:true}:{pitch:Number(pitch)}
  request.mannequin={share:Number(share),...params}
}
const {project,note}=await routebound(take,measured,request)
if(!project)throw Error(note)
const result=await observe(project,{id,boxId,floorId:take.metadata.grade.bedId})
const {raw,hits,metrics}=result
if(!hits.length)throw Error('试算没有产生腿脚接触，请保留原版')
await mkdir(out,{recursive:true})
const folder=await mkdtemp(join(resolve(out),'run-'))
console.log(folder)
const save=(key,data)=>writeFile(join(folder,key+'.json'),JSON.stringify(data),{flag:'wx'})
await save(name+'.take',project)
await save(name,raw)
const entry={name,stamp:record.token,token:raw.source,proof:await signature(raw),metrics}
for(const key of ['steps','response','hits']){
  const value=result[key]
  entry[key]=await signature(value)
  await save(name+'.'+key,value)
}
await save('report',{previewOnly:true,request,records:[entry]})
console.log(name,metrics.loaded,metrics.best,metrics.travel,hits.at(0)?.time,hits.at(-1)?.time)
