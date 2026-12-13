import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {Session,blank,buildNavigation,compile,walk,type Compiled,type Op,type XYZ,type XZ} from '../../sdk/index.js'
import {compileLandform} from '../../sdk/landform/bridge.js'
import {auditMesh} from './mesh.js'

type Case={
  name:string,kind:'deck'|'under'|'pier'|'beam',
  yaw:number,scale:number,bend?:boolean,border?:boolean,liftM?:number
}
export const layouts:Case[]=[
  {name:'river',kind:'deck',yaw:0,scale:1},
  {name:'diagonal',kind:'deck',yaw:37,scale:.75,border:false},
  {name:'curve',kind:'deck',yaw:176,scale:1.5,bend:true},
  {name:'lower',kind:'under',yaw:0,scale:1},
  {name:'rotated',kind:'under',yaw:121,scale:1},
  {name:'rolled',kind:'under',yaw:4,scale:1},
  {name:'pier',kind:'pier',yaw:0,scale:1},
  {name:'beam',kind:'beam',yaw:0,scale:1},
  {name:'rolled-low',kind:'beam',yaw:4,scale:1,liftM:.92},
]

export function bridgeCase({kind,yaw,scale,bend,border=true,liftM}:Case,reverse:boolean){
  const upper=kind==='deck',x=kind==='pier'?.41:-2.75
  const h=liftM??(upper?0:kind==='beam'?.9:2)
  const lane:XZ[]=[[x,-10],[x,10]]
  const deck:XZ[]=upper?bend?[[-18,0],[-5,2],[5,2],[18,0]]:[[-18,0],[18,0]]:[[-11,0],[11,0]]
  if(reverse){lane.reverse();deck.reverse()}
  const ops:Op[]=[
    {op:'terrain',values:{span:64*scale}},
    {op:'insert',node:{id:'upper',name:'桥',rotation:[0,yaw,0],scale:[scale,1,scale],position:[0,h,0],
      body:{kind:'path',use:'bridge',width:3.2,points:deck,border}}},
    upper?{op:'insert',node:{id:'stream',name:'河',rotation:[0,yaw,0],scale:[scale,1,scale],locked:true,
      body:{kind:'path',use:'river',width:4,points:[[0,-28],[0,28]]}}}:
      {op:'insert',node:{id:'lower',name:'桥下路',rotation:[0,yaw,0],
        body:{kind:'path',width:1.5,border:false,points:lane}}},
  ]
  const session=new Session(blank('桥梁实测',347,'bridge'))
  const preview=session.propose(ops)
  const site=compile(preview.world)
  session.discard(preview.id)
  return {site,ops,path:upper?'upper':'lower'}
}

function navigate(site:Compiled,path:string){
  const graph=buildNavigation(site,{worldId:site.world.id,markers:[{id:'a',path,t:0},{id:'b',path,t:1}]},
    {resolution:.125})
  const trip=graph.route('a','b')
  return {trip,rejections:graph.rejections.filter(r=>r.source===path)}
}

function replay(site:Compiled,points:XYZ[]){
  const feet:XYZ[]=[points[0]]
  let stopped:{index:number,from:XYZ,target:XYZ,foot:XYZ}|undefined
  let walkErrorM=0
  for(let i=1;i<points.length;i++){
    const [x,y,z]=points[i],prev=points[i-1]
    const foot=walk(site,feet.at(-1)!,x-prev[0],z-prev[2])
    feet.push(foot)
    walkErrorM=Math.max(walkErrorM,Math.hypot(foot[0]-x,foot[1]-y,foot[2]-z))
    if(Math.hypot(foot[0]-x,foot[2]-z)>1e-6){
      stopped={index:i,from:feet[i-1],target:points[i],foot}
      break
    }
  }
  return {walkErrorM,stopped,feet}
}

/** Compare the two renderers at the same actual foot samples first. Then
 * independently walk the recompiled world. When its graph rejects an edge,
 * try the original displacements only as far as the first blocked step. */
export async function compareBridge(config:Case,reverse:boolean){
  const {site,ops,path}=bridgeCase(config,reverse)
  const {trip}=navigate(site,path)
  assert.ok(trip)
  const {feet,walkErrorM}=replay(site,trip.points)
  const legacy=await auditMesh(site,feet,path,{details:true})
  const structure=await auditMesh(site,feet,path,{source:'structure',details:true})
  const shared=compileLandform(site.world)
  const {trip:route,rejections}=navigate(shared,path)
  const after=replay(shared,route?.points??trip.points)
  const proof=await auditMesh(shared,after.feet,path,{source:'structure',details:true})
  const diff=structure.details!.map(({index,at,floorM,headroomM,stationM})=>{
    const old=legacy.details![index]
    return {index,at,stationM,dyM:floorM-old.floorM,clearanceDeltaM:
      headroomM!==null&&old.headroomM!==null?headroomM-old.headroomM:null,
      ceilingChanged:(headroomM===null)!==(old.headroomM===null)}
  })
  const stats={name:config.name,reverse,kind:config.kind,yawDeg:config.yaw,scale:config.scale,
    path,n:feet.length,walkErrorM,
    graphHeadroomM:trip.minHeadroom,sharedHeadroomM:route?.minHeadroom??null,
    reachable:!!route,rejections,stopped:after.stopped,newWalkErrorM:after.walkErrorM,
    walked:after.feet.length,walkMeshErrorM:proof.maxAbsM,walkBlocked:proof.blocked.length,
    toleranceM:proof.toleranceM,floating:proof.floating.length,sunken:proof.sunken.length,
    missing:proof.missingDeck.length,rimSnaps:proof.boundarySnaps.length,
    oldMaxM:legacy.maxAbsM,newMaxM:structure.maxAbsM,
    oldHeadroomM:legacy.minHeadroomM,newHeadroomM:structure.minHeadroomM,
    oldBlocked:legacy.blocked.length,newBlocked:structure.blocked.length,
    maxFloorDeltaM:Math.max(...diff.map(p=>Math.abs(p.dyM))),
    maxClearanceDeltaM:Math.max(...diff.map(p=>Math.abs(p.clearanceDeltaM??0))),
    ceilingsChanged:diff.filter(p=>p.ceilingChanged).length}
  return {stats,ops,legacy,structure,diff,proof}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  if(!process.env.LANDFORM_DIR)throw Error('指定 LANDFORM_DIR 输出目录。')
  const out=join(process.env.LANDFORM_DIR,'bridge')
  mkdirSync(out,{recursive:true})
  const save=(name:string,data:unknown)=>writeFileSync(join(out,name+'.json'),JSON.stringify(data,null,2),{flag:'wx'})
  const rows=[]
  for(const config of layouts)for(const reverse of [false,true]){
    const result=await compareBridge(config,reverse)
    save(config.name+(reverse?'-reverse':''),result)
    rows.push(result.stats)
    console.log(JSON.stringify(result.stats))
  }
  save('summary',rows)
}
