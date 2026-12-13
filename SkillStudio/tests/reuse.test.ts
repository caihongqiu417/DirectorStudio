import {test} from 'node:test'
import assert from 'node:assert/strict'
import {attachNode,borrowSkill,createSkill,emptyProject,graphOf,projectSchema,Session} from '../sdk/index.js'

const solo=()=>({...emptyProject(),skills:[createSkill('同名','a')]})
function source(){
  let p=attachNode(solo(),'a','start',{skill:createSkill('前移','b'),
    behavior:{kind:'dash',duration:.4,distance:1,height:0}},{wait:.23})
  p=attachNode(p,'a','miss',{skill:createSkill('再来一次','c')},{wait:.4})
  p=attachNode(p,'b','finish',{skill:createSkill('余波','d')})
  p.skills[0].animation={source:'anim',index:0,start:.3,end:.8,speed:1.2}
  p.motions=[{id:'anim',data:'YWJj',filename:'motion.glb'},{id:'other',data:'eHl6',filename:'else.bvh'}]
  p.ink=[{skillId:'d',part:'area',time:.6,strokes:[{points:[{x:.2,y:.6}]}]}]
  p.locks=[{id:'b',part:'casting'}]
  p.fps=60
  p.scene='grove'
  return projectSchema.parse(p)
}
test('只借一段保留动作裁剪和文件，重复借入时按编号去重',()=>{
  const p=solo(),src=source()
  const a=borrowSkill(p,{from:'a',when:'start',wait:.1},src,'a')
  const b=borrowSkill(a.project,{from:'a',when:'miss'},src,'a')
  const q=b.project
  assert.equal(q.motions?.length,1)
  assert.deepEqual(q.motions?.[0],src.motions?.[0])
  assert.notEqual(a.entry,b.entry)
  assert.equal(q.skills.length,3)
  assert.equal(q.ink,undefined)
  assert.equal(q.graph?.edges[0].passive,true)
  assert.deepEqual(q.skills[1].animation,src.skills[0].animation)
  assert.equal(q.scene,p.scene)
  assert.equal(q.fps,p.fps)
  assert.deepEqual(q.actors,p.actors)
})
test('整支复制重映射行为、锁和可编辑笔迹，采用与撤销对原作品无影响',()=>{
  const p=solo(),src=source(),base=structuredClone(src)
  const session=new Session(p)
  let n=0
  const {project,entry,mapping}=borrowSkill(p,{from:'a',when:'contact'},src,'a',{branch:true,makeId:()=>String(++n)})
  assert.equal(entry,'1')
  session.propose(project);session.accept()
  const reopened=new Session(JSON.parse(JSON.stringify(session.accepted))).current
  const edges=graphOf(reopened).edges
  assert.deepEqual(edges.slice(1),graphOf(src).edges.map(e=>({...e,from:mapping.get(e.from),to:mapping.get(e.to)})))
  assert.deepEqual(reopened.ink?.[0],{...src.ink![0],skillId:mapping.get('d')})
  assert.deepEqual(reopened.locks,[{id:mapping.get('b'),part:'casting'}])
  assert.deepEqual(reopened.graph?.behaviors?.[mapping.get('b')!],src.graph?.behaviors?.b)
  assert.throws(()=>attachNode(reopened,mapping.get('b')!,'start',{skill:createSkill()}),/锁定/)
  session.undo();assert.deepEqual(session.current,p)
  assert.deepEqual(src,base)
})
test('从中间借起不会带出兄弟节点和无关附件，保留原稿锁和容量限制',()=>{
  const src=source()
  const p=solo()
  const branch=borrowSkill(p,{from:'a',when:'miss'},src,'b',{branch:true})
  assert.equal(branch.project.skills.length,3)
  assert.equal(branch.project.motions,undefined)
  assert.equal(branch.project.ink?.length,1)
  assert.throws(()=>borrowSkill({...p,locks:[{id:'a',part:'casting'}]},{from:'a',when:'start'},src,'a'),/锁定/)
  assert.throws(()=>borrowSkill({...p,motions:[{id:'anim',filename:'x.glb',data:'YWJm'}]},{from:'a',when:'start'},src,'a'),/动作内容不同/)
  assert.throws(()=>borrowSkill(p,{from:'a',when:'start'},src,'a',{makeId:()=>'a'}),/重复/)
  const full={...p,skills:[...p.skills,...Array.from({length:14},()=>createSkill())]}
  assert.throws(()=>borrowSkill(full,{from:'a',when:'contact'},src,'b',{branch:true}),/16 段/)
  src.graph!.edges.push({from:'d',to:'a',when:'finish',wait:0,passive:false})
  assert.throws(()=>borrowSkill(p,{from:'a',when:'miss'},src,'a',{branch:true}),/循环/)
})
