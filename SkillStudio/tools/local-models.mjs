// 本机安装工具，只复制推理所需文件与本机许可。请勿向分发包写入私有路径或凭据。
import {readFile,readdir,mkdir,copyFile,writeFile,constants} from 'node:fs/promises'
import {join,resolve,dirname,basename} from 'node:path'
const [from,to]=process.argv.slice(2)
if(!from||!to)throw Error('用法 node tools/local-models.mjs <本地模型 JSON 路径> <新建的模型目录>')
const input=JSON.parse(await readFile(from,'utf8'))
if(input.url||!input.weights||!input.server)throw Error('请提供本机 llama.cpp 路径和模型文件')
const base=dirname(dirname(resolve(from)))
const runtime=resolve(base,input.server)
const dest=resolve(to)
await mkdir(dest,{recursive:false})
const copy=async path=>{
  const target=join(dest,basename(path))
  await copyFile(path,target,constants.COPYFILE_EXCL)
  return target
}
for(const entry of await readdir(dirname(runtime),{withFileTypes:true})){
  if(entry.isFile()&&(/\.dll$/i.test(entry.name)||entry.name===basename(runtime)||entry.name.startsWith('LICENSE')))
    await copy(join(dirname(runtime),entry.name))
}
const model=async c=>({weights:await copy(resolve(base,c.weights)),model:c.model,
  ...c.projector?{projector:await copy(resolve(base,c.projector))}:{}})
const settings={server:join(dest,basename(runtime)),...await model(input),...input.vision?{vision:await model(input.vision)}:{}}
await writeFile(join(dest,'model.json'),JSON.stringify(settings,null,2),{flag:'wx'})
console.log('已创建独立模型目录',dest,settings.model,settings.vision?.model)
