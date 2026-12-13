import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
// npm run build:sdk 后运行 node tests/extend-projects.mjs [工程目录]。
// 在已安装 @skillstudio/sdk 的独立目录中复制该脚本后，可加 --installed。
import {fileURLToPath} from 'node:url'
const installed=process.argv.includes('--installed')
const path=name=>installed?import.meta.resolve('@skillstudio/sdk'+(name?'/'+name:'')):
  new URL('../dist/sdk-package/'+(name||'sdk/index.js'),import.meta.url).href
const {createRuntime,projectSchema,buildSequence,nearestOpponent,planSteps,attachNode}=await import(path())
const runtime=await createRuntime(await readFile(new URL(path('runtime.wasm'))))
const dir=process.argv.slice(2).find(a=>a!=='--installed')??fileURLToPath(new URL('../examples/',import.meta.url))
const files=(await readdir(dir)).filter(name=>name.endsWith('.skillproject'))
const docs=await Promise.all(files.map(async file=>projectSchema.parse(JSON.parse(await readFile(join(dir,file),'utf8')))))
const flights=docs.map(p=>p.skills.find(s=>!s.melee&&!p.graph?.behaviors?.[s.id]&&s.target!=='self'&&s.speed>0))
function play(p){
  const s=buildSequence(runtime,p.skills,p.previewEntry??p.skills[0].id,p.actors,(_,t,actors)=>{
    const a=actors[0]
    return {origins:[{...a.pos,y:a.pos.y+a.height*.6}],aim:nearestOpponent(actors)?.pos??p.aim}
  },p.graph?.edges,p.graph?.behaviors)
  assert(s.casts.length&&Number.isFinite(s.span))
  const steps=planSteps(s.casts,p.fps)
  return {span:s.span,casts:s.casts.map(c=>[c.skill.id,c.start,c.passive]),hits:s.sample(s.span).contacts,feet:Array.from({length:1+Math.ceil(s.span*p.fps)},(_,j)=>steps(j/p.fps))}
}
let count=0
for(const [i,p] of docs.entries()){
  const original=play(p)
  const anonymous=projectSchema.parse({...p,skills:p.skills.map((s,j)=>({...s,name:'段 '+(j+1)}))})
  assert.deepEqual(play(anonymous),original)
  const last=original.casts.filter(c=>!c[2]).at(-1)[0]
  // 从同目录其他作品取一个可用的普通飞行节点，不依赖原始招名、职业或工程编号。
  const source=flights.findIndex((s,k)=>s&&k!==i)
  const flight=flights[source]
  assert(flight,'输入目录需有两份包含可借用飞行技能的工程')
  // 动作文件在来源工程中按内容编号保存。带入依赖，保留动作裁剪窗口。
  const clip=docs[source].motions?.find(m=>m.id===flight.animation?.source)
  const target=clip&&!anonymous.motions?.some(m=>m.id===clip.id)
    ?{...anonymous,motions:[...anonymous.motions??[],clip]}:anonymous
  const cross=attachNode(target,last,'finish',{skill:{...flight,id:'extra',name:'下一段'}},{wait:.13,passive:false})
  assert.equal(cross.skills.length,p.skills.length+1)
  const roundtrip=projectSchema.parse(JSON.parse(JSON.stringify(cross)))
  const extended=play(roundtrip)
  assert(extended.casts.some(c=>c[0]==='extra'),files[i])
  assert.deepEqual(play(p),original)
  console.log(files[i],original.casts.length,'=>',extended.casts.length)
  count++
}
assert(count>0)
console.log(count,'projects reopened, renamed, extended, saved and replayed')
