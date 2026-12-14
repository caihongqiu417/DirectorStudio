// Isolate torque allocation, response rate and sensitivity on a short take.
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {audit} from '../drive/audit.mjs'
import {feedbackPreview} from './index.mjs'

const [root,input,limit]=process.argv.slice(2)
if(!root||!input)throw Error('需要输出目录和复合脚掌镜头')
const take=JSON.parse(await readFile(input,'utf8'))
if(limit){
  if(!Number.isSafeInteger(+limit)||+limit<1||+limit>take.frames.length)throw Error('无效帧数')
  take.frames.length=+limit
  take.metadata.grade.supports=take.metadata.grade.supports.filter(w=>w.end<+limit)
}
const {id}=take.metadata.grade
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'contrast-'))
console.log(out)
const rows=[]
for(const [shinShare,shinRate] of [[.5,90],[.7,90],[.5,300],[.7,300],[.7,270],[.7,330]]){
  const {project}=feedbackPreview(take,{id,shinShare,shinRate})
  const {result:r}=audit(project,{reverse:false})
  rows.push({shinShare,shinRate,result:r})
  await writeFile(join(out,'contrast.json'),JSON.stringify(rows))
  console.log(shinShare,shinRate,r.targetShin.value,r.heelError.value,r.stance.toeDrift,r.boxTravel)
}
