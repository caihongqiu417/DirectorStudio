import {gunzipSync} from 'node:zlib'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {observe} from '../bedmesh/solve.mjs'
import {legvolume,signature} from './index.mjs'

const [base,audit,out,name,settings='{}']=process.argv.slice(2)
if(!out||!name)throw Error('需要原始目录、原始整面复核目录、输出目录和片名')
const read=async key=>JSON.parse(await readFile(join(base,key+'.json'),'utf8'))
const record=(await read('report')).records.find(c=>c.name===name)
if(!record)throw Error('原始清单中没有这个片名')
const take=await read(name+'.take'),measured=await read(name)
const {id,boxId}=measured
const review=JSON.parse(await readFile(join(audit,'summary.json'),'utf8'))
const bounds=JSON.parse(await readFile(join(audit,'bounds.json'),'utf8'))
if(!bounds.complete||bounds.visibleMismatch.length||bounds.source!==record.token||
   bounds.proof!==record.proof||bounds.samples!==review.sampled.samples||
   bounds.visibleMinMM!==review.sampled.closest.gapMM)throw Error('需要可见箱面的一致性复核')
const rows=JSON.parse(gunzipSync(await readFile(join(audit,'rows.json.gz'))))
const request={rows:await signature(rows),summary:await signature(review),options:JSON.parse(settings),id,boxId,signature:record.token,proof:record.proof}
const {project,note}=await legvolume(take,measured,review,rows,request)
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
