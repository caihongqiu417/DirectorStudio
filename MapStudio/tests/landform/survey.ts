import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {strict as assert} from 'node:assert'
import {Session,blank,rect,walk,walker,type Op,type Terrain,type XYZ,type XZ} from '../../sdk/index.js'
import {compileLandform as compile,proposeTerrainRoutes,type TerrainIntent} from '../../sdk/landform/index.js'
import {auditMesh} from './mesh.js'

const dir=join(process.env.LANDFORM_DIR!,'survey')
mkdirSync(dir,{recursive:true})
function write(key:string,data:unknown){
  writeFileSync(join(dir,key+'.json'),JSON.stringify(data,null,2))
}
const summaries:{floating:number,sunken:number,blocked:number,missing:number}[]=[]
async function run(key:string,s:Session,intent:TerrainIntent,kind?:string,maxGradeLimit=.18){
  const start=performance.now()
  const plan=proposeTerrainRoutes(compile(s.world),intent,{maxGrade:maxGradeLimit})
  const solveMs=performance.now()-start
  write(key+'-options',{intent,maxGradeLimit,plan,solveMs})
  const route=kind?plan.candidates.find(r=>r.kind===kind):plan.candidates[0]
  if(!route)throw Error(key+' 无路径 '+JSON.stringify(plan.issues.slice(0,3)))
  const check=s.propose(route.ops,route.label)
  s.discard(check.id)
  const world=s.approve(s.propose(route.ops,route.label).id)
  assert.equal(world.assets.length+world.boards.length,0)
  const data=zipSync({'world.json':strToU8(JSON.stringify(world,null,2))})
  const filename=join(dir,key+'.zaojing')
  writeFileSync(filename,data)
  const reopened=new Session(JSON.parse(strFromU8(unzipSync(readFileSync(filename))['world.json'])))
  assert.deepEqual(JSON.parse(JSON.stringify(reopened.world)),JSON.parse(JSON.stringify(world)))
  const site=compile(reopened.world)
  const foot:XYZ[]=[route.points[0]]
  for(let i=1;i<route.points.length;i++){
    const p=route.points[i],q=route.points[i-1]
    foot.push(walk(site,foot.at(-1)!,p[0]-q[0],p[2]-q[2]))
  }
  const proof=await auditMesh(site,foot,route.roadId,{source:'structure'})
  const {lengthM,maxGrade,earth,headroomM,widthM,forwardErrorM,reverseErrorM}=route
  const result={key,span:world.terrain.span,form:world.terrain.form,solutions:plan.candidates.length,
    kind:route.kind,solveMs:Math.round(solveMs),samples:foot.length,lengthM,maxGrade,earth,headroomM,widthM,
    forwardErrorM,reverseErrorM,meshHeadroomM:proof.minHeadroomM,floatM:proof.maxFloatM,sinkM:proof.maxSinkM,
    floating:proof.floating.length,sunken:proof.sunken.length,blocked:proof.blocked.length,missing:proof.missingDeck.length}
  console.log(JSON.stringify(result))
  write(key+'-walk',{walker,foot,proof})
  summaries.push(result)
  write('summary',summaries)
  return route
}
function scene(ops:Op[]){
  const s=new Session(blank('等高线试走'))
  s.approve(s.propose(ops,'场地').id)
  return s
}
const cases:[Terrain['form'],number,number,boolean][]=[
  ['hills',96,8,false],['hills',96,8,true],['ridge',64,4,false],['ridge',64,4,true],
  ['valley',160,12,false],['dunes',112,5,false]
]
for(const [form,span,relief,reverse] of cases){
  const q=span/96
  const s=scene([{op:'terrain',values:{form,span,relief}}])
  const stroke:XZ[]=[[-28*q,-8*q],[-10*q,-16*q],[24*q,-8*q]]
  if(reverse)stroke.reverse()
  await run(form+(reverse?'-reverse':''),s,{stroke,selection:rect([0,-10*q],79*q,54*q),preference:'gentle',width:2.4*q})
}
const river:Op={op:'insert',node:{id:'stream',name:'水道',locked:true,body:{kind:'path',width:4,use:'river',points:[[0,-38],[0,38]]}}}
await run('span',scene([river]),{stroke:[[-18,0],[18,0]]},'bridge')
await run('shoreline',scene([river]),{stroke:[[-4,-20],[-4,20]]},'follow')
const upper:Op={op:'insert',node:{id:'deck',name:'桥',position:[0,2,0],body:{kind:'path',use:'bridge',points:[[-11,0],[11,0]],width:3.2}}}
await run('lower',scene([upper]),{stroke:[[-2.75,0,-10],[-2.75,0,10]],width:1.5},'follow')
const blocked=proposeTerrainRoutes(compile(scene([upper]).world),{stroke:[[.41,-10],[.41,10]],width:1.5},
  {allowBridge:false,maxDeviationM:0})
assert.equal(blocked.candidates.length,0)
write('pier-failure',blocked)
const terrace=scene([{op:'insert',node:{id:'terrace',name:'高台',body:{
  kind:'patch',mode:'raise',amount:7,fade:16,area:rect([31,0],34,85)}}}])
const climb:TerrainIntent={stroke:[[-22,0],[30,0]],width:2.2,preference:'gentle'}
write('grade-failure',proposeTerrainRoutes(compile(terrace.world),climb,{maxGrade:.02,allowBridge:false}))
await run('switchback',terrace,climb,'switchback',.11)
const existing=new Session(JSON.parse(strFromU8(unzipSync(readFileSync(process.argv[2]))['world.json'])))
const route=await run('port',existing,{stroke:[[-49,-25],[-45,0],[-49,26]],width:2.4,preference:'gentle'},'grade')
await run('port-second',existing,{replaceId:route.roadId,stroke:[[-49,-25],[-51,3],[-49,26]],preference:'stroke'},'grade')
assert.ok(summaries.every(row=>{
  const {floating,sunken,blocked,missing}=row
  return floating+sunken+blocked+missing===0
}),'请复查正式网格中的异常足点。')
