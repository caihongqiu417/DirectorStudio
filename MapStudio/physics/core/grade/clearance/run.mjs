import {readFile,mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {clearance,signature} from './index.mjs'
import {observe} from './observe.mjs'

const [dir,out,rate,size,selection='forward,reverse',toe]=process.argv.slice(2)
const toeMM=toe===undefined?undefined:Number(toe)
if(!dir||!out||!size)throw Error('请输入镜头目录、输出目录、每秒恢复率和网格米数，可用 - 保留原值')
const names=selection.split(',')
if(!names.every(name=>['forward','reverse'].includes(name)))throw Error('走位参数无效')
const footRate=rate==='-'?undefined:Number(rate),cell=size==='-'?undefined:Number(size)
const read=async path=>JSON.parse(await readFile(path,'utf8'))
const ref=await read(join(dir,'report.json'))
await mkdir(out,{recursive:true})
const path=await mkdtemp(join(resolve(out),'run-'))
console.log(path)
const save=(name,data)=>writeFile(join(path,name+'.json'),JSON.stringify(data),{flag:'wx'})
for(const name of names){
  const src=await read(join(dir,name+'.take.json'))
  const {actor:id,crate:boxId}=src.metadata.port.extras
  const {project,diagnostic}=await clearance(src,{id,signature:ref.cases[name].final.source,footRate,cell,toeMM})
  const {raw,steps,stats,measured}=await observe(project,{id,boxId})
  const evidence=steps.filter(s=>s.hits.length).map(s=>({t:s.t,hits:s.hits,
    walls:s.support.filter(c=>c.id===project.metadata.grade.bedId&&Math.abs(c.normal[1])<.5)}))
  const summary={previewOnly:true,diagnostic,source:raw.source,proof:await signature(raw),stats,frame:measured.stats}
  await save(name+'.take',project)
  await save(name,raw)
  await save(name+'.contact',evidence)
  await save(name+'.report',summary)
  console.log(name,stats,measured.stats.travel)
}
