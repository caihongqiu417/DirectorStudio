import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
import {join,resolve,relative,sep} from 'node:path'
import {readFile,copyFile,mkdir,cp,writeFile,readdir} from 'node:fs/promises'
import {zipSync} from 'fflate'
import {createHash} from 'node:crypto'
import {projectSchema} from '../dist/server/document.js'

const root=fileURLToPath(new URL('..',import.meta.url))
const dest=resolve(process.argv[2])
const resources=join(dest,'resources')
const at=(...p)=>join(resources,...p)
await mkdir(at('dist'),{recursive:true})
// 公开工程只从示例目录收录，使用与桌面端同一次构建的文档规则检查。
const exampleDir=join(root,'examples')
const examples=(await readdir(exampleDir,{withFileTypes:true})).filter(e=>e.isFile()&&/\.skillproject$/i.test(e.name))
if(!examples.length)throw new Error('没有找到可分发的示例工程')
await mkdir(join(dest,'示例工程'))
for(const {name} of examples){
  const bytes=await readFile(join(exampleDir,name))
  const project=projectSchema.parse(JSON.parse(bytes.toString('utf8')))
  if(!project.skills.length||bytes.length>8000000)throw new Error('空白或超出导入大小限制的示例工程 '+name)
  await writeFile(join(dest,'示例工程',name),bytes)
}
for(const file of ['index.html','main.css','main.js'])await copyFile(join(root,'dist',file),at('dist',file))
await cp(join(root,'public'),at('public'),{recursive:true,filter:p=>!p.split(/[\\/]/).some(el=>el==='.local')})
if(!WebAssembly.validate(await readFile(at('public','runtime.wasm'))))throw new Error('runtime.wasm 无效')
// 许可、权重与加载器一起交付。权重不能替代运行库，二者的 NOTICE 也分别保留。
const motion={model:'https://huggingface.co/SegerEnd/SprongMotion-14M',runtime:'https://github.com/SegerEnd/sprongmotion-runtime'}
for(const file of ['LICENSE','NOTICE-model','NOTICE-runtime','sprongmotion.js','sprongmotion.wasm','sprongmotion.bin']){
  const bytes=await readFile(at('public','models',file))
  if(!bytes.length)throw new Error('缺少动作组件 '+file)
  motion[file]={size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
}
await writeFile(join(dest,'licenses','motion.json'),JSON.stringify(motion,null,2))
for(const file of ['LICENSE.txt','Quaternius.txt','ranger-sources.json','README.md']){
  if(!(await readFile(at('public','actors',file))).length)throw new Error('缺少角色来源 '+file)
}
for(const file of ['boot.mjs','verify.js'])await copyFile(join(root,'delivery',file),at(file))

// 使用现成工作台产物。在同样的目录深度打包后端，保留 import.meta.url 与静态文件的相对关系。
await build({absWorkingDir:root,entryPoints:['server/start.mjs'],target:'node22',platform:'node',
  charset:'utf8',bundle:true,legalComments:'eof',format:'esm',outfile:at('server','start.mjs')})

const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'))
const lock=JSON.parse(await readFile(join(root,'package-lock.json'),'utf8'))
const seen=new Set()
const sources=[]
async function credits(name){
  if(seen.has(name))return
  seen.add(name)
  const folder=join(root,'node_modules',name)
  const info=lock.packages['node_modules/'+name]
  const file=name.replaceAll('/','_')+'.txt'
  const license=(await readdir(folder)).find(n=>/^licen[sc]e(?:\.md|\.txt)?$/i.test(n))
  if(!license)throw Error('缺少随包许可 '+name)
  await copyFile(join(folder,license),join(dest,'licenses',file))
  if(info.license==='MPL-2.0'){
    // 同包提供 npm 发布的对应源码及许可，不要求玩家再次联网查找。
    const source={[license]:await readFile(join(folder,license)),'package.json':await readFile(join(folder,'package.json'))}
    for(const entry of await readdir(join(folder,'src'),{recursive:true,withFileTypes:true})){
      if(!entry.isFile())continue
      const path=join(entry.parentPath,entry.name)
      source[relative(folder,path).split(sep).join('/')]=await readFile(path)
    }
    await writeFile(join(dest,'licenses',file.replace('.txt','-source.zip')),zipSync(source,{level:6}))
  }
  sources.push({name,version:info.version,license:info.license,source:info.resolved,integrity:info.integrity})
  for(const dep of Object.keys(info.dependencies||{}))await credits(dep)
}
for(const dep of Object.keys(pkg.dependencies))await credits(dep)
await writeFile(join(dest,'licenses','modules.json'),JSON.stringify(sources,null,2))
