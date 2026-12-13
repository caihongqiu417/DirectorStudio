import test from 'node:test'
import assert from 'node:assert/strict'
import {Session,blank,compile,dist,interpret,walk,walker,type XZ} from '../../sdk/index.js'
import {AssemblyBook,buildAssembly,inspectAssembly,replacePiece,reviseAssembly,revisionSchema,snapCorner,worldPoints,
  type AssemblyResult, type AssemblyParameters,type AssemblySketch} from '../../sdk/assembly/index.js'

const wall:AssemblySketch={points:[[-8,0],[8,0],[8,6]]}
const opening={edge:'p0',t:.5,width:1.4,height:2.2}
function accept(book:AssemblyBook,result:AssemblyResult){
  const staged=book.stage(result,'检查')
  return compile(book.session.approve(staged.id))
}
test('复制后只改一个子件，重开后继续改高，拆开和换 GLB 支持历史回退',()=>{
  const book=new AssemblyBook(blank()),s=book.session
  const source=buildAssembly(compile(s.world),wall,{openings:[opening]})
  const a=accept(book,source)
  const copy=reviseAssembly(a,source.recipe,{copy:[-4,0,14]})
  assert.notEqual(source.recipe.id,copy.recipe.id)
  assert.deepEqual(copy.recipe.sketch.points,source.recipe.sketch.points)
  const b=accept(book,copy)
  const key=Object.keys(copy.children)[0],id=copy.children[key].id
  const changed=reviseAssembly(b,copy.recipe,{parameters:{finishes:{[key]:'cement'}}})
  const proposal=book.stage(changed,'单件')
  assert.deepEqual(proposal.diff.modified,[id])
  assert.throws(()=>book.save())
  assert.deepEqual(s.world,b.world)
  s.discard(proposal.id)
  assert.deepEqual(book.recipes[1].parameters.finishes,{})
  assert.throws(()=>s.approve(proposal.id))
  accept(book,changed)
  const {world,manifest}=JSON.parse(JSON.stringify(book.save()))
  const reopened=new AssemblyBook(world,manifest)
  assert.deepEqual(reopened.session.world,s.world)
  assert.deepEqual(reopened.recipes,book.recipes)
  const session=reopened.session
  const taller=reviseAssembly(compile(session.world),reopened.recipes[1],{parameters:{height:4.5}})
  const c=accept(reopened,taller)
  assert.deepEqual(taller.children,copy.children)
  assert.deepEqual(c.world.nodes.slice(0,a.world.nodes.length),a.world.nodes)
  assert.deepEqual(taller.recipe.parameters.openings,[opening])
  assert.equal(taller.recipe.parameters.finishes[key],'cement')
  const d=accept(reopened,reviseAssembly(c,taller.recipe,{split:true}))
  assert.equal(reopened.recipes.length,1)
  assert.equal(d.byId.get(id)?.group,'')
  session.approve(reopened.stage(replacePiece(d,id,{asset:'bench'}),'修改模型').id)
  assert.equal(compile(session.world).byId.get(id)?.body.kind,'prop')
  const undo=session.undo()
  assert.equal(session.world.nodes.find(n=>n.id===id)?.body.kind,'prop')
  session.approve(undo.id);session.approve(session.undo().id)
  assert.deepEqual(session.world,c.world)
  assert.deepEqual(reopened.recipes[1],taller.recipe)
  session.approve(session.redo().id)
  assert.equal(reopened.recipes.length,1)
})
test('吸附已有端点后延长，保留相同转角与原边身份',()=>{
  const book=new AssemblyBook(blank())
  const a=buildAssembly(compile(book.session.world),wall)
  const b=accept(book,a)
  const {keys,points}=a.recipe.sketch
  assert.deepEqual(snapCorner([7.8,6.1],worldPoints(a.recipe)),[8,6])
  assert.deepEqual(snapCorner([7.4,6.1],worldPoints(a.recipe)),[7.4,6.1])
  const next=reviseAssembly(b,a.recipe,{sketch:{points:[...points,[-8,3]],keys:[...keys,'extra']}})
  assert.deepEqual(a.children.p0_w0_0,next.children.p0_w0_0)
  assert.ok(next.ops.some(o=>o.op==='insert'))
  assert.deepEqual(worldPoints(next.recipe).slice(0,3),wall.points)
  const site=accept(book,next)
  assert.throws(()=>reviseAssembly(site,a.recipe,{parameters:{height:5}}))
})
test('已有工程的原生语言操作不被覆盖，锁定和外部手改会被拦截',()=>{
  const book=new AssemblyBook(blank()),s=book.session
  const ops=interpret(compile(s.world),{summary:'已有内容',actions:[{action:'place',name:'路灯',at:[80,80],asset:'lamp'}]})
  s.approve(book.stage(ops,'已有').id)
  const old=s.world.nodes[0]
  const r=buildAssembly(compile(s.world),wall)
  const a=accept(book,r)
  assert.deepEqual(s.world.nodes[0],old)
  const id=r.nodes[0].id
  s.approve(book.stage([{op:'lock',id,value:true}],'锁住').id)
  const b=reviseAssembly(compile(s.world),r.recipe,{parameters:{height:4}})
  assert.throws(()=>book.stage(b,'改动'),/锁定/)
  const external=new Session(a.world)
  external.approve(external.propose([{op:'replace',node:{...r.nodes[0],name:'他人修改'}}]).id)
  assert.throws(()=>inspectAssembly(compile(external.world),r.recipe),/不一致/)
})
test('在门后摆实体与架空的假门不能算作走通',()=>{
  const s=new Session(blank())
  s.approve(s.propose([{op:'insert',node:{name:'遮挡',id:'stop',position:[0,0,.5],body:{kind:'shape',width:1,height:3,depth:.6}}}]).id)
  assert.throws(()=>buildAssembly(compile(s.world),wall,{openings:[opening]}),/挡住/)
  assert.throws(()=>buildAssembly(compile(blank()),wall,{openings:[opening],lift:3}),/挡住/)
})
test('交叉、回折和过窄转弯给出可操作的失败原因',()=>{
  const site=compile(blank())
  assert.throws(()=>buildAssembly(site,{points:[[-4,0],[4,0],[4,-4],[0,-4],[0,4]]}),/相交/)
  assert.throws(()=>buildAssembly(site,{points:[[-5,0],[2,0],[-3,1]]}),/转角太尖/)
  assert.throws(()=>buildAssembly(site,{points:[[-5,0],[0,0],[0,.3]]},{kind:'corridor'}),/放不下/)
})
test('语言工具只提交高度也不会把其余字段填成默认值',()=>{
  const patch={parameters:{height:5}}
  assert.deepEqual(revisionSchema.parse(patch),patch)
})
test('拆开后单独换面材再重开仍能走在斜面上',()=>{
  const book=new AssemblyBook(blank())
  const a=buildAssembly(compile(book.session.world),{points:[[0,0],[10,0]]},{kind:'deck',lift:3,rise:1,roof:false})
  const b=accept(book,a)
  const c=accept(book,reviseAssembly(b,a.recipe,{split:true}))
  const id=Object.values(a.children).find(m=>m.walkable)!.id
  book.session.approve(book.stage(replacePiece(c,id,{surface:'metal'}),'换材质').id)
  const {world,manifest}=book.save()
  const restored=new AssemblyBook(world,manifest)
  assert.equal(restored.recipes.length,0)
  const [x,y]=walk(restored.walking(),[0,3,0],10,0)
  assert.ok(Math.abs(x-10)<1e-5&&Math.abs(y-4)<1e-5)
})
test('凹形实体不堵住实际凹槽，进深尽头仍然挡住行人',()=>{
  const b=new AssemblyBook(blank())
  accept(b,buildAssembly(compile(b.session.world),{points:[[-4,-3],[4,-3],[4,3],[1,3],[1,0],[-1,0],[-1,3],[-4,3]],closed:true},{kind:'solid'}))
  const end=walk(b.walking(),[0,0,4],0,-6)
  assert.ok(end[2]<.6&&end[2]>=walker.radius-1e-6)
})
const cases:[string,AssemblySketch,AssemblyParameters][]=[
  ['短末段均分',{points:[[0,0],[5.01,0]]},{bay:2.5,roof:false}],
  ['凹形实体',{points:[[-6,2],[-6,-4],[0,-4],[0,0],[4,0],[4,2]],closed:true},{kind:'solid',levels:3}],
  ['院落闭合',{points:[[-5,3],[5,3],[5,-4],[-5,-4],[-5,3]]},{openings:[opening]}],
  ['镜像院落',{points:[[5,3],[-5,3],[-5,-4],[5,-4]],closed:true},{openings:[opening],levels:2}],
  ['转角连坡',{points:[[-10,0],[0,0],[0,12]]},{kind:'deck',lift:2,rise:2.2}],
  ['架空连廊',{points:[[-6,0],[8,2]]},{kind:'corridor',lift:4,width:4}],
  ['弯曲回廊',{points:[[-16,0],[0,0],[0,-16]]},{kind:'corridor',smooth:1}],
  ['S 形',{points:[[-14,-4],[-4,1],[4,-2],[14,1]]},{kind:'deck',smooth:.8}],
  ['闭环弧墙',{points:[[-6,4],[6,4],[6,-6],[-6,-6]],closed:true},{smooth:.7,openings:[opening]}],
  ['角度与局部坐标',{origin:[10,0,-12],points:[[-5,0],[5,0]],yaw:53},{height:4,levels:2,openings:[opening]}],
  ['连续双开口',{points:[[-12,0],[0,0],[12,0]]},{openings:[opening,{...opening,edge:'p1'}]}],
  ['沿崖栈道',{points:[[-12,0],[-2,-1],[9,3]]},{kind:'deck',lift:3,roof:false,smooth:1}]
]
for(const [name,sketch,params] of cases)test(name+' · 子件身份与重建一致',()=>{
  const book=new AssemblyBook(blank())
  const s=book.session
  if(name==='沿崖栈道')s.approve(book.stage([{op:'insert',node:{id:'scarp',name:'陡坡',body:{
    kind:'patch',area:[[-20,-20],[20,-20],[20,-2],[-20,-2]],mode:'raise',amount:7,fade:1.6
  }}}],'形成崖岸').id)
  const r=buildAssembly(compile(s.world),sketch,params)
  const site=accept(book,r)
  assert.deepEqual(inspectAssembly(site,r.recipe).children,r.children)
  assert.equal(r.nodes.length,new Set(r.nodes.map(n=>n.id)).size)
  assert.ok(r.nodes.every(n=>n.position.every(Number.isFinite)))
  if(name==='短末段均分'){
    const widths=r.nodes.flatMap(n=>n.body.kind==='shape'?[n.body.width]:[])
    assert.equal(widths.length,6)
    assert.ok(widths.every(w=>Math.abs(w-1.67)<1e-6))
  }
  if(name==='院落闭合'){
    const end=walk(site,[0,0,5],0,-4,walker.radius)
    assert.ok(dist([end[0],end[2]],[0,1])<1e-6)
  }
})
