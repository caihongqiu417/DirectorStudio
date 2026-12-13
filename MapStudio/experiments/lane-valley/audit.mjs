import { valley,depot } from './content.ts'
import { compose,disconnect } from './plan.ts'
import { survey } from './measure.ts'
import { Session } from '../../sdk/index.ts'
import { unzipSync,strFromU8 } from 'fflate'
import { join } from 'node:path'
import { readFileSync,writeFileSync,existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const out=process.env.LANE_OUT, mode=process.argv.includes('--fine')?'fine':process.argv.includes('--field')?'field':'roads'
const tests=[
  {p:valley,name:'scene',edge:'cross',spawns:['west','east'],
    paired:[['west_n','east_n'],['west_s','east_s'],['east_n','west_n'],['east_s','west_s']],
    neutral:['npoint','spoint'],crossing:[[-13,0],[13,0]],
    sights:[[[-17,0],[17,0]],[[-27,0],[-27,20]],[[27,0],[27,20]],[[-12,0],[-12,22]]],
    window:[[-44,-30],[44,30]],spacing:2},
  {p:depot,name:'yard',edge:'deck',spawns:['a','b'],paired:[],neutral:['ncell','scell'],crossing:[[0,-10],[0,10]],
    sights:[[[0,-12],[0,12]],[[0,0],[10,0]],[[0,0],[-10,0]]],window:[[-14,-18],[14,18]],spacing:1}
]
const read=file=>new Session(JSON.parse(strFromU8(unzipSync(readFileSync(file))['world.json'])))
const records=[],problems=[]
for(const item of tests){
  const {p,name,edge,spacing,window}=item
  for(const scale of mode==='roads'?[.78,1,1.24]:[1]){
    const built=compose(p,scale)
    for(const {ops,label} of built.steps)built.session.approve(built.session.propose(ops,label).id)
    const session=scale===1?read(join(out,name+'.zaojing')):built.session
    assert.deepEqual(session.world,built.session.world)
    const nav=scale===1?JSON.parse(readFileSync(join(out,name+'-nav.json'))):built.navigation
    const data={...item,sights:item.sights.map(r=>r.map(p=>p.map(x=>x*scale))),crossing:item.crossing.map(p=>p.map(x=>x*scale))}
    const rules={radius:.28,height:1.75,step:.48,drop:1.15,wade:0,slope:45,resolution:.24,
      ...mode==='roads'?{mode:'paths'}:{mode:'square',window,spacing:mode==='fine'?spacing/2:spacing}}
    const inspect=phase=>{
      const result=survey(session.world,nav,data,rules)
      const routes=[result.forward,result.swapped,...result.approaches]
      const maxEnd=Math.max(...routes.map(r=>r?.playback.endError??Infinity))
      console.log(name,scale,phase,'m',result.forward?.length,result.swapped?.length,
        'end',maxEnd,'pair',Math.max(...result.equalPairs.map(r=>r.error??Infinity)),
        'blocked',result.straight.crossError,'sight',result.visibility.map(v=>v.hit?.id??v.hit?.kind??'open'),Math.round(result.ms)+'ms')
      const check=(ok,label)=>{if(!ok)problems.push({name,scale,phase,label})}
      check(maxEnd<.025,'步行终点')
      check(routes.every(r=>r&&r.drift<.0001&&r.unsupported<.0001),'实际落脚面与水平漂移')
      check(result.visibility[0].hit===null&&result.visibility.slice(1).every(v=>v.hit),'遮挡')
      check(phase==='closed'?result.straight.crossError>1:result.straight.crossError<.01,'直接穿越')
      if(mode==='roads'){
        check(result.rejections===0,'道路采样')
        check(result.equalPairs.every(r=>r.error!==null&&r.error<.01),'同类目标距离')
        check(routes.every(r=>r&&r.playback.maxError<.041),'累计偏差在两层路面高差内')
      }
      records.push({name,phase,scale,rules,...result})
      writeFileSync(join(out,mode+'.json'),JSON.stringify({records,problems},null,2))
      return result
    }
    const before=session.world
    const base=inspect('open')
    const preview=disconnect(session,edge)
    assert.equal(session.world,before)
    session.approve(preview.id)
    if(scale===1)assert.deepEqual(session.world,read(join(out,name+'-closed.zaojing')).world)
    const bypass=inspect('closed')
    assert(bypass.forward.length>base.forward.length)
    const undo=session.undo()
    session.approve(undo.id)
    assert.deepEqual(session.world,before)
    if(mode==='roads')assert.equal(inspect('reopened').forward.length,base.forward.length)
    session.approve(session.propose([{op:'lock',id:edge,value:true}]).id)
    assert.throws(()=>disconnect(session,edge),/锁定/)
  }
}
// Foreign project read-only. Work only on an in-memory Session, never on
// the source file. Preserve every pre-existing node, board and asset.
const file=process.env.LANE_REFERENCE
if(file&&existsSync(file)&&mode==='roads'){
  const digest=()=>createHash('sha256').update(readFileSync(file)).digest('hex')
  const prior=digest(),test=read(file),orig=test.world
  const edges=orig.nodes.filter(n=>n.visible&&n.body.kind==='path'&&!n.locked)
  const candidate=edges.find(n=>!orig.nodes.some(x=>x.anchor?.path===n.id))
  if(!candidate)throw Error('未找到可单独撤销的路径')
  const pending=disconnect(test,candidate.id)
  assert.equal(test.world,orig)
  test.discard(pending.id)
  test.approve(disconnect(test,candidate.id).id)
  assert.deepEqual(test.world.nodes,orig.nodes.filter(n=>n!==candidate))
  test.approve(test.undo().id)
  assert.deepEqual(test.world,orig)
  assert.equal(prior,digest())
  writeFileSync(join(out,'external.json'),JSON.stringify({file,sha256:prior,node:candidate.id,count:orig.nodes.length,restored:true},null,2))
}
assert.deepEqual(problems,[])
