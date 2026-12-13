/**
 * The same portable project is used by browser editors and SDK consumers.
 * Slot contents are native module files. The optional environment is data-only JSON.
 */
const signature = new TextEncoder().encode('DSTUDIO1')
const encode = new TextEncoder()
const decode = new TextDecoder('utf-8', {fatal:true})
export const moduleIds = Object.freeze(['map','npc','physics','skill'])
const maxSize = 512 * 1024 * 1024
const format = 'director-studio/project@1'
const table = Uint32Array.from({length:256},(_,i)=>{
  let n=i
  for(let b=0;b<8;b++)n=(n>>>1)^((n&1)?0xedb88320:0)
  return n
})
function checksum(bytes){
  let c=-1
  for(const b of bytes)c=(c>>>8)^table[(c^b)&255]
  return (c^-1)>>>0
}
function check(value, message){
  if(!value)throw new Error(message)
}
function data(value){
  check(ArrayBuffer.isView(value)&&value.BYTES_PER_ELEMENT===1,'请传入 Uint8Array 工程数据')
  return new Uint8Array(value.buffer,value.byteOffset,value.byteLength)
}
function metadata({title='未命名工程',fps=30,active='map',format:version=format}){
  check(version===format,'无法识别此版本的工程')
  check(typeof title==='string'&&title.trim().length>0&&title.length<=96,'工程名称需要 1 到 96 个字符')
  check(Number.isFinite(fps)&&fps>=1&&fps<=240,'工程帧率应为 1–240 fps')
  check(moduleIds.includes(active),'无法识别当前模块')
  return {format,title:title.trim(),fps,active}
}
/** fps is the host timeline clock. Native takes retain their own sample rates. */
export function createProject(options={}){
  const parts=options.modules??{}
  const modules={}
  let size=0
  for(const [key,source] of Object.entries(parts)){
    check(moduleIds.includes(key),'未知模块 '+key)
    if(source==null)continue
    const bytes=data(source)
    check(bytes.length>0&&(size+=bytes.length)<=maxSize,'单项文件为空或工程大于 512 MiB')
    modules[key]=bytes.slice()
  }
  const project={...metadata(options),modules}
  if(options.environment!=null){
    const bytes=data(options.environment)
    check(bytes.length>0&&bytes.length<=65536&&(size+=bytes.length)<=maxSize,'环境配置过大')
    project.environment=bytes.slice()
  }
  if(options.timeline!=null){
    const take=data(options.timeline)
    check(take.length>0&&size+take.length<=maxSize,'物理镜头为空或总大小超出限制')
    project.timeline=take.slice()
  }
  return project
}
/** Return a candidate with owned byte buffers. A null module removes just that slot. */
export function previewProject(before,changes){
  return createProject({...before,...changes,modules:{...before.modules,...changes.modules}})
}
export function writeProject(project){
  const clean=createProject(project)
  const files={...clean.modules,timeline:clean.timeline,environment:clean.environment}
  const parts=Object.keys(files).filter(id=>files[id]).sort().map(id=>{
    const b=files[id]
    return {id,size:b.length,crc32:checksum(b)}
  })
  const head=encode.encode(JSON.stringify({...metadata(clean),parts}))
  const out=new Uint8Array(12+head.length+parts.reduce((n,p)=>n+p.size,0))
  out.set(signature)
  new DataView(out.buffer).setUint32(8,head.length,true)
  out.set(head,12)
  let offset=12+head.length
  for(const {id,size} of parts){out.set(files[id],offset);offset+=size}
  return out
}
export function readProject(input){
  const bytes=data(input)
  check(bytes.length>=12&&signature.every((b,i)=>b===bytes[i]),'请选择 .directorproject 工程')
  const size=new DataView(bytes.buffer,bytes.byteOffset,12).getUint32(8,true)
  let offset=12+size
  check(size<=8192&&offset<=bytes.length&&bytes.length-offset<=maxSize,'工程目录损坏或过大')
  const header=JSON.parse(decode.decode(bytes.subarray(12,offset)))
  const info=metadata(header)
  check(Array.isArray(header.parts)&&header.parts.length<=moduleIds.length+2,'工程模块清单错误')
  const modules={}
  for(const p of header.parts){
    check((moduleIds.includes(p.id)||p.id==='timeline'||p.id==='environment')&&!modules[p.id],'模块无效或重复')
    check(Number.isSafeInteger(p.size)&&p.size>0&&offset+p.size<=bytes.length,'工程内容不完整')
    const chunk=bytes.subarray(offset,offset+p.size)
    check(checksum(chunk)===p.crc32,p.id+' 文件校验失败')
    modules[p.id]=chunk.slice()
    offset+=p.size
  }
  check(offset===bytes.length,'工程包含多余数据')
  if(modules.environment){
    check(modules.environment.length<=65536,'环境配置过大')
    info.environment=modules.environment
    delete modules.environment
  }
  if(modules.timeline){
    info.timeline=modules.timeline
    delete modules.timeline
  }
  return {...info,modules}
}
