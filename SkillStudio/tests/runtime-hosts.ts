import {strict as assert} from 'node:assert'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {actorAt,emptyProject,createSkill,projectSchema,pt} from '../sdk/document.js'
import {createRuntime} from '../sdk/runtime.js'

const [, ,root,...hosts]=process.argv
if(!root)throw Error('Pass an isolated project directory')
const runtime=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
const doc=emptyProject()
doc.skills.push({...createSkill('双层冻结','sample'),count:4,stacks:2,release:.3,interval:.15,
  range:8,speed:8,radius:.12,path:'home',area:0,effect:'freeze',duration:.8,trail:.4})
doc.actors=[actorAt(1,'mage',0,-2.4,.2),{...actorAt(2,'rogue',1,2.6,1.1),velocity:pt(0,.8)},
  {...actorAt(3,'knight',1,3.1,-1.15),immune:true}]
const scene=projectSchema.parse(doc)
const ref=Array.from({length:scene.fps*3+1},(_,index)=>{
  const f=runtime.sample(scene.skills[0],scene.actors,index/scene.fps,{x:-2.25,y:1.35,z:.35},scene.aim)
  const p=f.shots[0]?.pos??pt(0,0)
  const m=f.motion![1]
  return [index,f.shots.length,f.tails?.length??0,f.contacts.length,f.contacts.filter(a=>a.immune).length,
    f.statuses.length,f.statuses.reduce((sum,s)=>sum+s.stacks,0),f.statuses.filter(s=>s.active).length,
    p.x,p.y,p.z,f.contacts[0]?.time??0,f.statuses[0]?.end??0,m.pos.z,m.velocity.z,m.distance]
})
assert.equal(ref.at(-1)![3],4)
assert.equal(ref.at(-1)![4],2)
assert.equal(ref.at(-1)![5],0)
assert.ok(ref.some(row=>row[6]===1)&&ref.some(row=>row[7]===1))
const frozen=ref.filter(r=>r[7]===1)
assert.ok(frozen.every(row=>Math.abs(row[13]-frozen[0][13])<1e-9&&row[14]===0))
assert.ok(ref.at(-1)![14]>0)
if(!hosts.length){
  const before=structuredClone(scene)
  Object.assign(before.skills[0],{name:'待编辑的招式',count:1,effect:'none'})
  await writeFile(join(root,'input.json'),JSON.stringify(before,null,2),{flag:'wx'})
  await writeFile(join(root,'project.json'),JSON.stringify(scene,null,2),{flag:'wx'})
  await writeFile(join(root,'wasm.csv'),ref.map(row=>row.join(',')).join('\n')+'\n',{flag:'wx'})
  console.log('WASM',ref.length,'frames, frozen',ref.filter(r=>r[7]===1).map(r=>r[0]))
}
for(const host of hosts){
  const csv=await readFile(join(root,host,host.toLowerCase()+'.csv'),'utf8')
  const rows=csv.trim().split(/\r?\n/).map(line=>line.split(',').map(Number))
  assert.equal(rows.length,ref.length)
  let maxError=0
  rows.forEach((row,i)=>{
    assert.equal(row.length,ref[i].length)
    row.forEach((v,j)=>{
      const diff=Math.abs(v-ref[i][j])
      assert.ok(diff<1e-6,host+' frame '+i+' field '+j+' '+v+' vs '+ref[i][j])
      maxError=Math.max(maxError,diff)
    })
  })
  console.log(host,rows.length,'frames, 16 fields, max absolute difference',maxError)
}
