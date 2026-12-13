import {zipSync,unzipSync,strToU8,strFromU8} from 'fflate'
import {projectSchema,type Project} from './document.js'

const format='skillstudio/pack@1'
const limits={'project.json':8_000_000,'runtime.wasm':2_000_000,'manifest.json':64_000}
const hash=async(bytes:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes))),
  x=>x.toString(16).padStart(2,'0')).join('')
function describe(project:Project){
  return {format,project:'project.json',abi:1,skills:project.skills.map(({id,name})=>({id,name})),
    units:'m',time:'s',coordinates:'RH_Y_UP',dependencies:['SkillStudio visual runtime 0.1','host actors']}
}

export async function exportPack(p:Project,wasm:Uint8Array){
  const project=projectSchema.parse(p)
  if(!project.skills.length)throw Error('请先创建技能')
  if(wasm.length>limits['runtime.wasm']||!WebAssembly.validate(new Uint8Array(wasm)))throw Error('技能内核无效')
  const data=strToU8(JSON.stringify(project))
  if(data.length>limits['project.json'])throw Error('工程过大，请精简动作')
  const sha256={project:await hash(data),runtime:await hash(wasm)}
  return new Uint8Array(zipSync({'project.json':data,'runtime.wasm':wasm,
    'manifest.json':strToU8(JSON.stringify({...describe(project),sha256}))},{level:6}))
}

/** 只解析数据。导入时绝不执行包中的代码。需要运行时传入宿主可信内核，检查是否与包一致。 */
export async function readPack(bytes:Uint8Array,trustedRuntime?:Uint8Array){
  if(bytes.length>11_000_000)throw Error('技能包过大')
  const seen=new Set<string>()
  const files=unzipSync(bytes,{filter:({name,originalSize,size})=>{
    if(seen.has(name)||!Object.hasOwn(limits,name)||originalSize>limits[name as keyof typeof limits]||size>bytes.length)
      throw Error('技能包目录异常')
    seen.add(name)
    return true
  }})
  if(seen.size!==3)throw Error('技能包不完整')
  const m=JSON.parse(strFromU8(files['manifest.json']))
  if(m.format!==format||m.project!=='project.json'||m.abi!==1||m.units!=='m'||m.time!=='s'||m.coordinates!=='RH_Y_UP')
    throw Error('技能包版本或单位不兼容')
  const data=files['project.json'],wasm=files['runtime.wasm']
  const sha256={project:await hash(data),runtime:await hash(wasm)}
  if(m.sha256&&(m.sha256.project!==sha256.project||m.sha256.runtime!==sha256.runtime))throw Error('技能包内容与清单不一致')
  if(trustedRuntime&&await hash(trustedRuntime)!==sha256.runtime)throw Error('该技能包需要不同版本的内核')
  const project=projectSchema.parse(JSON.parse(strFromU8(data)))
  if(!project.skills.length||m.skills?.length!==project.skills.length||
    project.skills.some(({id,name},i)=>m.skills[i]?.id!==id||m.skills[i]?.name!==name))throw Error('技能编号或名称与清单不一致')
  return {project,manifest:{...describe(project),sha256},hasChecksums:!!m.sha256}
}
