// Short calibration pass. Use the same contact segment and original mass,
// force, torque and gait in every pass. Confirm candidates on the entire take.
import {readFile,mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {drivePreview} from './index.mjs'
import {audit} from './audit.mjs'

const [root,input,n]=process.argv.slice(2)
if(!root||!input)throw Error('需要独立输出目录和带原始骨架的镜头')
const take=JSON.parse(await readFile(input,'utf8'))
if(n){
  if(!Number.isSafeInteger(+n)||+n<=0||+n>take.frames.length)throw Error('无效帧数')
  take.frames.length=+n
  take.metadata.grade.supports=take.metadata.grade.supports.filter(w=>w.end<+n)
}
const {id}=take.metadata.grade
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'sweep-'))
console.log(out)
const runs=[]
const rates=[...new Set([take.systems.rigid.hz,...[8,10,12].map(k=>take.fps*k)])]
for(const hz of rates)for(const recoveryRate of [36,60,90]){
  const {project}=drivePreview(take,{id,recoveryRate,friction:.15})
  project.systems.rigid.hz=hz
  const {result}=audit(project,{reverse:false})
  runs.push({hz,recoveryRate,result})
  await writeFile(join(out,'sweep.json'),JSON.stringify(runs))
  const {heelError,targetSole,targetShin,stance,boxTravel}=result
  console.log(hz,recoveryRate,[heelError.value,targetSole.value,targetShin.value,stance.heelDrift,stance.toeDrift,boxTravel].map(x=>x.toFixed(2)))
}
