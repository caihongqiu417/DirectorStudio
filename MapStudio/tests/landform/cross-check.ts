import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {zipSync,unzipSync,strFromU8} from 'fflate'
import {blank,compile,Session,walk,type Compiled,type Op,type XYZ} from '../../sdk/index.js'
import {compileLandform} from '../../sdk/landform/index.js'
import {evaluatePlaySpace,type PlayRules} from '../../sdk/playability/index.js'
import {auditMesh} from './mesh.js'

const root=process.env.LANDFORM_DIR
if(!root)throw Error('指定 LANDFORM_DIR 并先运行 bridge-survey.ts。')
const out=join(root,'cross')
mkdirSync(out,{recursive:true})
const json=(data:unknown)=>JSON.stringify(data,null,2)
function save(file:string,data:unknown){
  writeFileSync(join(out,file),json(data),{flag:'wx'})
}
const traversal={height:1.75,radius:.28,step:.48,drop:1.15,resolution:.125,wade:0}
function measure(site:Compiled,rules:PlayRules){
  return evaluatePlaySpace(site,rules).routes.map(r=>({
    id:r.id,ok:r.ok,issues:r.issues,headroomM:r.journey?.minHeadroom??null,
    directFailure:r.directFailure,walk:r.walk
  }))
}
function attempt(site:Compiled,points:XYZ[]){
  let foot=points[0]
  for(let i=1;i<points.length;i++){
    const goal=points[i],a=points[i-1]
    foot=walk(site,foot,goal[0]-a[0],goal[2]-a[2],traversal.radius,traversal.step,traversal)
    if(Math.hypot(foot[0]-goal[0],foot[1]-goal[1],foot[2]-goal[2])>1e-6)return {index:i,foot,goal}
  }
  return null
}
const manifest=[]
// Reuse only the original, forward survey input. Reverse just the upper
// centreline, holding both lower markers and the lower path itself fixed.
for(const [name,reachable,headroomM] of [
  ['rolled',true,2.774],['rolled-low',false,1.694],['pier',false,null]
] as const){
  const data=JSON.parse(readFileSync(join(root,'bridge',name+'.json'),'utf8'))
  const points:XYZ[]=data.legacy.details.map((d:{at:XYZ})=>d.at)
  for(const reverse of [false,true]){
    const key=name+(reverse?'-reverse':'')
    const ops:Op[]=structuredClone(data.ops)
    const upper=ops.find(o=>o.op==='insert'&&o.node.id==='upper')
    assert.ok(upper?.op==='insert'&&upper.node.body.kind==='path')
    if(reverse)upper.node.body.points.reverse()
    const session=new Session(blank('桥梁实测',347,'bridge'))
    const proposal=session.propose(ops,'核对桥下路线')
    const approved=session.approve(proposal.id)
    const worldFile=key+'.world.json',project=key+'.zaojing',ruleFile=key+'.rules.json'
    save(worldFile,approved)
    const bytes=readFileSync(join(out,worldFile))
    writeFileSync(join(out,project),zipSync({'world.json':bytes}),{flag:'wx'})
    const world=new Session(JSON.parse(strFromU8(unzipSync(readFileSync(join(out,project)))['world.json']))).world
    assert.deepEqual(JSON.parse(json(world)),JSON.parse(json(approved)))
    const rules:PlayRules={
      data:{worldId:world.id,markers:[{id:'a',path:'lower',t:0},{id:'b',path:'lower',t:1}]},
      traversal,routes:[{id:'out',from:'a',to:'b'},{id:'back',from:'b',to:'a'}]
    }
    save(ruleFile,rules)
    const shared=compile(world),site=compileLandform(shared)
    const raw=measure(shared,rules),routes=measure(site,rules)
    const stopped=[attempt(site,points),attempt(site,points.slice().reverse())]
    const proof=await auditMesh(site,points,'lower',{source:'structure',details:true})
    save(key+'.mesh.json',proof)
    const row={key,worldFile,project,ruleFile,sha256:createHash('sha256').update(bytes).digest('hex'),
      expected:{reachable,headroomM},meshM:proof.minHeadroomM,blocked:proof.blocked.length,
      stopped,raw,routes}
    console.log(json(row))
    for(const [i,r] of routes.entries()){
      assert.equal(r.ok,reachable)
      assert.equal(stopped[i]===null,reachable)
      if(reachable){
        assert.ok(r.walk&&r.walk.maxError!==undefined&&r.walk.maxError<1e-6)
        assert.ok(r.headroomM!==null&&r.headroomM>=traversal.height&&r.headroomM<=proof.minHeadroomM!+1e-6)
      }else assert.equal(r.directFailure?.blocker,'upper')
    }
    assert.equal(proof.blocked.length===0,reachable)
    if(headroomM!==null)assert.ok(Math.abs(proof.minHeadroomM!-headroomM)<.001)
    if(reverse){
      const prev:typeof row=manifest.at(-1)!
      assert.ok(Math.abs(prev.meshM!-row.meshM!)<1e-5)
      assert.equal(prev.blocked,row.blocked)
    }
    manifest.push(row)
  }
}
save('manifest.json',manifest)
