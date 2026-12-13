/** External clients, no imports from the checkout's SDK or renderer. */
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {strict as assert} from 'node:assert'
import {strFromU8,unzipSync} from 'fflate'
const root=process.env.MAP_REPORTS
if(!root)throw Error('请指定包含 sdk 和工作台记录的目录')
const dir=process.argv[2]||'roadbed-take02',retry=process.argv[3]||'grade-focus'
const load=async f=>readFile(join(root,f))
const json=async f=>JSON.parse(await load(f+'.json'))
const project=async f=>JSON.parse(strFromU8(unzipSync(await load(f+'.zaojing'))['world.json']))
const outputs=[]
for(const kind of ['core-client','full-client']){
  const folder=join(root,'sdk',kind)
  const entry=createRequire(join(folder,'package.json')).resolve('@director-studio/world-sdk')
  assert.ok(entry.startsWith(join(folder,'node_modules')))
  const {compile,buildNavigation,replayWalk,Session,RoadGradeAlternative}=await import(pathToFileURL(entry).href)
  const tests=[]
  for(const [name,doc,walk] of [['before',dir+'/original',dir+'/before-walk'],['after',dir+'/reopened',dir+'/after-walk'],
    ['fresh','grade-coast/port/reopened','grade-coast/port/walk']]){
    const w=await json(walk)
    const site=compile(new Session(await project(doc)).world)
    const graph=buildNavigation(site,w.data,w.rules)
    const [id]=w.forward.roads,road=site.ground.roads.get(id)
    const report=site.ground.roadbeds?.reports.get(id)
    if(name==='before')assert.equal(report,undefined)
    else assert.ok(report.peakGrade<=road.route.gradeLimit+1e-6)
    const legs=['forward','reverse'].map((leg,i)=>{
      const r=graph.route(i?'B':'A',i?'A':'B')
      assert.ok(r)
      const ref=w[leg]
      assert.equal(r.points.length,ref.points.length)
      let error=0
      for(const [j,pt] of r.points.entries())for(let k=0;k<3;k++)
        error=Math.max(error,Math.abs(pt[k]-ref.points[j][k]))
      assert.ok(error<1e-9)
      const replay=replayWalk(site,r,w.rules)
      for(const k of ['maxError','endError'])assert.ok(Math.abs(replay[k]-ref.walk[k])<1e-9)
      assert.ok(replay.feet.every((v,j)=>Math.abs(v-ref.walk.feet[j])<1e-9))
      return {maxCoordinateError:error,points:r.points.length,length:r.length,endError:replay.endError,maxError:replay.maxError}
    })
    const {point}=road.curve.at(.5)
    const ground=site.ground.height(point),foot=site.ground.floor(point)
    assert.ok(Number.isFinite(ground)&&Number.isFinite(foot))
    tests.push({name,id,worldId:site.world.id,ground,foot,report,legs})
  }
  const coast=new Session(await project('grade-coast/port/unchanged'))
  const path=coast.world.nodes.find(n=>n.body.kind==='path'&&n.body.use==='road')
  assert.throws(()=>coast.propose([{op:'replace',node:{...path,body:{...path.body,gradeLimit:.18}}}]),/离水太近/)
  assert.ok(coast.revision===0&&!coast.preview)
  const session=new Session(await project(retry+'/discarded'))
  const expected=await project(retry+'/reopened')
  const n=session.world.nodes.find(n=>n.body.kind==='path'&&n.body.gradeLimit)
  const body=expected.nodes.find(x=>x.id===n.id).body
  const input={op:'replace',node:{...n,body:{...n.body,width:body.width}}}
  const option=(()=>{try{session.propose([input])}catch(e){return e}})()
  assert.ok(option instanceof RoadGradeAlternative)
  assert.equal(session.preview,undefined)
  const p=session.propose([option.op],'验证备选',option.base)
  assert.equal(session.revision,0)
  assert.deepEqual(session.approve(p.id),expected)
  outputs.push({tests,retryPercent:option.percent})
  console.log(kind,tests.map(t=>[t.name,t.legs[0].points,t.legs[0].maxError]),option.percent)
}
assert.deepEqual(outputs[0],outputs[1])
await writeFile(join(root,'checks','installed-grade.json'),JSON.stringify({packages:await json('sdk/audit'),equal:true,...outputs[0]},null,2))
