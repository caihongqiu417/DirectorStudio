/** CPU 回归。从 MapStudio 运行
 * node --import tsx tests/shop-walk.mts 小店.zaojing 输出目录 [已发布的shop-walk.zaojing]
 * 仅针对本组茶桌、木凳、单门小店的验收。保留旧工程的室外版本。
 */
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import * as sdk from '../sdk/index.js'
import {openProject,saveProject} from '../app/files.js'
import {shopContacts} from './shop-contact.js'

const {opening,entrySlabs}=sdk
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex')
async function project(name:string,folder:string){
 const blob=readFileSync(path.join(folder,name+'.zaojing'))
 const doc=await openProject(new File([Uint8Array.from(blob)],name+'.zaojing'))
 return {...doc,sha:sha(blob)}
}

assert.ok(process.argv[2]&&process.argv[3],'从 MapStudio 运行 node --import tsx tests/shop-walk.mts 工程.zaojing 输出目录')
const src=path.resolve(process.argv[2]),dir=path.resolve(process.argv[3])
assert.equal(path.extname(src),'.zaojing')
assert.notEqual(src.toLowerCase(),path.join(dir,'shop-walk.zaojing').toLowerCase())
mkdirSync(dir,{recursive:true})
const raw=await project(path.basename(src,'.zaojing'),path.dirname(src))
const site=sdk.compile(raw.world),nodes=site.objects
const rules={mode:'links',slope:35} as const
const home=nodes.find(n=>n.body.kind==='building')
const table=nodes.find(n=>n.body.kind==='prop'&&n.body.asset==='teatable')
const seats=nodes.filter(n=>n.body.kind==='prop'&&n.body.asset==='stool').sort((a,b)=>a.position[0]-b.position[0])
assert(home&&home.body.kind==='building'&&table,'请提供小店及茶桌的测试工程。')
const {width,depth}=home.body, half=width/2, front=depth/2
const m=(id:string,tag:string,x:number,z:number,n:sdk.PlacedNode=home!)=>({id,object:n.id,offset:[x,z] as sdk.XZ,tags:[tag]})
const markers=[
 m('room','屋内',0,0),m('threshold','门里',0,front-.92),m('yard','门外',0,front+2.3),
 m('wFront','西檐前',-half-2,front+2.3),m('wBack','西檐后',-half-2,-front-2),
 m('eFront','东檐前',half+2,front+2.3),m('eBack','东檐后',half+2,-front-2),
 m('left','西边木凳',-2,0,table),m('right','东边木凳',2,0,table),
 m('near','朝门的桌边',0,-1.28,table),m('far','向山的桌边',0,1.28,table),
 m('loopW','桌边西侧转角',-2,1.28,table),m('loopE','桌边东侧转角',2,1.28,table),
 m('viaW','桌前西侧转角',-2,-1.28,table),m('viaE','桌前东侧转角',2,-1.28,table),
 m('rear','屋后',0,-front-2)]
const links:NonNullable<sdk.NavigationInput['links']>=[]
function chain(...a:string[]){for(let i=1;i<a.length;i++)links.push({id:a[i-1]+'_'+a[i],from:a[i-1],to:a[i],twoWay:true})}
chain('room','threshold','yard')
chain('yard','wFront','wBack','rear','eBack','eFront','yard')
chain('yard','viaW','left','loopW','far','loopE','right','viaE','near','viaW')
chain('yard','near')
chain('viaE','eFront')

const desk=nodes.find(n=>n.body.kind==='prop'&&n.body.asset==='desk')
let deskArrival
if(desk){
 const area=sdk.placeFootprint(site,desk)
 const targets=[]
 for(const sign of [1,-1]){
  for(const axis of [1,0])for(const free of [.65,.85,1.05,1.25]){
   const size=axis===1?area.depth:area.width
   const p:sdk.XZ=[0,0];p[axis]=sign*(size*.5+free)/desk.scale[axis?2:0]
   const marker=m('journal','窗边书桌',p[0],p[1],desk)
   const at=sdk.worldXZ(desk,p)
   const g=sdk.buildNavigation(site,{worldId:site.world.id,markers:[markers[0],marker],links:[{id:'deskProbe',from:'room',to:'journal',twoWay:true}]},{...rules,resolution:.025})
   if(g.rejections.length)continue
   const route=g.route('room','journal')
   if(!route||route.length<.2||route.minWidth===null)continue
   const r=sdk.replayWalk(site,route,rules)
   if(r.maxError===undefined||!(r.maxError<1e-7))continue
   targets.push({at,marker,length:route.length,minWidth:route.minWidth,score:(axis?0:1)+free+Math.max(0,1-route.minWidth)})
  }
 }
 targets.sort((a,b)=>a.score-b.score)
 deskArrival=targets[0]
 if(deskArrival){markers.splice(1,0,deskArrival.marker);chain('room','journal')}
 console.log('书桌',deskArrival||'未找到无遮挡的直达点')
}
const route=sdk.navigationSchema.parse({worldId:site.world.id,markers,links})

const footprints=await shopContacts(site,home,[table,...seats])
writeFileSync(path.join(dir,'contacts.json'),JSON.stringify(footprints,null,2))
function grouped(area:'inside'|'outside'){
 const pieces=footprints.filter(v=>v.area===area)
 const gaps=pieces.flatMap(v=>v.perFoot.map(p=>p.faceMin.gap*1000))
 return {objects:pieces.map(v=>v.id),feet:gaps.length,gapsMM:gaps,within2mm:gaps.every(v=>Math.abs(v)<=2)}
}
const inside=grouped('inside'),outside=grouped('outside')
assert.equal(outside.feet,12)
assert.equal(inside.feet,desk?4:0)

function measure(graph:sdk.NavigationGraph,a:string,b:string,cfg:sdk.Traversal) {
 const r=graph.route(a,b)
 assert(r&&r.minWidth!==null,a+' → '+b)
 const result=sdk.replayWalk(site,r,cfg)
 assert.ok(result.maxError!==undefined&&result.endError!==undefined&&result.maxError<1e-7&&result.endError<1e-7,JSON.stringify({a,b,result}))
 return {a,b,distance:r.length,cost:r.cost,minWidth:r.minWidth,head:r.minHeadroom,maxSlope:r.maxSlope,
 ascent:r.ascent,descent:r.descent,samples:r.points.length,via:r.segments.map(o=>o.source),...result,maxError:result.maxError}
}

type Trip=ReturnType<typeof measure>&{side?:string}
function probe(name:string,from:sdk.XZ,to:sdk.XZ,settings:sdk.Traversal={},expected=false,reverse=expected){
 const cfg={...rules,resolution:.025,...settings}
 const data:sdk.NavigationInput={worldId:site.world.id,markers:[{id:'a',at:from},{id:'b',at:to}],links:[{id:'probe',from:'a',to:'b',twoWay:true}]}
 const graph=sdk.buildNavigation(site,data,cfg)
 const out={name,from,to,cfg,pass:!!graph.route('a','b'),back:!!graph.route('b','a'),blocked:graph.rejections.map(k=>({...k,name:site.byId.get(k.blocker??'')?.name}))}

 return {...out,matchesBaseline:out.pass===expected&&out.back===reverse}
}

const report={source:src,hash:raw.sha,bldg:home.id,table:table.id,geometry:opening(home.body),slabs:entrySlabs(home.body),nodes:route.markers.length,links:route.links.length,
 profiles:[] as {cfg:sdk.Traversal,errors:sdk.NavigationGraph['rejections'],points:sdk.NavigationGraph['vertices'],samples:number,paths:Trip[]}[],
 blocked:[] as ReturnType<typeof probe>[],allPairs:{cfg:sdk.traversalSchema.parse({mode:'links'}),results:[] as Trip[]}}

for(const resolution of [.28,.20,.14,.10,.05,.025,.0125]){
 const cfg=sdk.traversalSchema.parse({...rules,resolution})
 const graph=sdk.buildNavigation(site,route,cfg)
 const profile={cfg,errors:graph.rejections,points:graph.vertices,samples:graph.samples,paths:[] as Trip[]}
 report.profiles.push(profile)
 writeFileSync(path.join(dir,'routes.json'),JSON.stringify(report,null,2))
 assert.deepEqual(graph.rejections,[])
 for(const [a,b] of [['room','rear'],['room','left'],['room','right'],['room','near'],['room','far'],['right','left'],['yard','far']]){
  for(const [f,t] of [[a,b],[b,a]])profile.paths.push(measure(graph,f,t,cfg))
 }
 for(const [via,closed] of [['west','eBack_eFront'],['east','wFront_wBack']]){
  const one={...cfg,closedLinks:[closed]},restricted=sdk.buildNavigation(site,route,one)
  for(const [a,b] of [['room','rear'],['rear','room']]){
    const trip=measure(restricted,a,b,one)
    assert.ok(trip.via.includes(via==='west'?'wFront_wBack':'eBack_eFront'))
    profile.paths.push({...trip,side:via})
  }
 }
 if(resolution===.28)console.log('默认步距',profile.paths.filter(t=>t.a==='room').map(t=>[t.b,t.side??'',+t.distance.toFixed(4),+t.minWidth.toFixed(4)]))
}
const publicCfg=report.allPairs.cfg
const publicGraph=sdk.buildNavigation(site,route,publicCfg)
assert.deepEqual(publicGraph.rejections,[])
for(const a of markers)for(const b of markers)if(a.id!==b.id){
 report.allPairs.results.push(measure(publicGraph,a.id,b.id,publicCfg))
}

report.blocked.push(probe('直穿后墙',[0,0],[0,-7]))
report.blocked.push(probe('偏离门中线 50 厘米',[.5,7.3],[.5,4],{},true))
report.blocked.push(probe('偏离门中线 51 厘米',[.51,7.3],[.51,4]))
report.blocked.push(probe('身高 2.52 米',[0,7.3],[0,4],{height:2.52}))
report.blocked.push(probe('台阶上限 13 厘米',[0,7.3],[0,4],{step:.13},false,true))
report.blocked.push(probe('台阶上限 14 厘米',[0,7.3],[0,4],{step:.14},true))
for(const [name,off] of [['西侧',-0.75],['东侧',.75]] as const){
 const a=sdk.worldXZ(table,[off,-1.28]),b=sdk.worldXZ(table,[off,1.28])
 report.blocked.push(probe('桌凳之间'+name,a,b))
}
report.blocked.push(probe('直接穿桌',sdk.worldXZ(table,[0,-1.28]),sdk.worldXZ(table,[0,1.28])))
const trips=[...report.profiles.flatMap(p=>p.paths),...report.allPairs.results]
assert.equal(report.allPairs.results.length,markers.length*(markers.length-1))
assert.equal(report.blocked.length,9)
writeFileSync(path.join(dir,'routes.json'),JSON.stringify(report,null,2))

assert.ok(!desk||deskArrival,'书桌在场但未找到可行直达点，需复审')
const ext=new Map(raw.extensions)
const navigation=Buffer.from(JSON.stringify(route,null,2))
if(process.argv[4]){
 const file=path.resolve(process.argv[4])
 assert.notEqual(file.toLowerCase(),path.join(dir,'shop-walk.zaojing').toLowerCase())
 const baseline=await project(path.basename(file,'.zaojing'),path.dirname(file))
 assert.deepEqual(baseline.extensions?.get('navigation.json'),Uint8Array.from(navigation),'导航与发布版不一致')
}
if(ext.has('navigation.json'))writeFileSync(path.join(dir,'previous-navigation.json'),ext.get('navigation.json')!)
writeFileSync(path.join(dir,'navigation.json'),navigation)
ext.set('navigation.json',Uint8Array.from(navigation))
const blob=await saveProject(raw.world,raw.media,ext)
writeFileSync(path.join(dir,'shop-walk.zaojing'),new Uint8Array(await blob.arrayBuffer()))
const reread=await project('shop-walk',dir)
assert.deepEqual(reread.world,raw.world);assert.deepEqual(reread.extensions,ext)
for(const [key,file] of raw.media)assert.deepEqual(new Uint8Array(await file.arrayBuffer()),new Uint8Array(await reread.media.get(key)!.arrayBuffer()))
const footGapsMM=footprints.flatMap(v=>v.perFoot.map(f=>f.faceMin.gap*1000))
assert.ok(footprints.every(v=>v.perFoot.length===4))
const summary={
 originalHash:raw.sha,outputHash:reread.sha,
 world:site.world.id,nodes:site.world.nodes.length,models:reread.media.size,
 desk:deskArrival,markers:markers.length,links:links.length,replayed:trips.length,
 allOrderedPairs:report.allPairs.results.length,heightM:report.allPairs.cfg.height,radiusM:report.allPairs.cfg.radius,
 resolutionsM:report.profiles.map(p=>p.cfg.resolution),
 maxReplayErrorM:Math.max(...trips.map(t=>t.maxError)),
 minWidthM:Math.min(...trips.map(t=>t.minWidth)),maxSlopeDeg:Math.max(...trips.map(t=>t.maxSlope)),
 primary:report.allPairs.results.filter(q=>q.a==='room'&&['journal','rear','left','right','near','far'].includes(q.b)).map(t=>({id:t.b,m:t.distance})),
 navigationHash:sha(navigation),inside,outside,
 gapMinMM:Math.min(...footGapsMM),gapMaxMM:Math.max(...footGapsMM),within2mm:footGapsMM.every(v=>Math.abs(v)<=2),
 sideTestsDifferentFromOriginal:report.blocked.filter(t=>!t.matchesBaseline).map(t=>t.name)
}
assert.equal(sha(readFileSync(src)),raw.sha)
writeFileSync(path.join(dir,'summary.json'),JSON.stringify(summary,null,2))
console.log(summary)

assert.deepEqual(summary.sideTestsDifferentFromOriginal,[])
assert(summary.within2mm,"本例要求四足距实际承托面在 2 毫米以内")
