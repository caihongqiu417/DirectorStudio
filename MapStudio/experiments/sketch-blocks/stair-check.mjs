import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {strFromU8,unzipSync} from 'fflate'
import {Group,Mesh,Vector3,Raycaster} from 'three'
import {Palette,TextureBank} from '../../renderer/kit.ts'
import {primitive} from '../../renderer/routes.ts'
import {blank,horizontal,rect,deg,nodeSchema,walker,walk,makeId} from '../../sdk/index.ts'
import {buildAssembly,compileAssembly,AssemblyBook} from '../../sdk/assembly-query.ts'
import {cover,Desk,checkDoors} from './blocks.ts'
import {standard,roofOf} from './roof.ts'
import {steps,stairTrips} from './stair-walk.ts'
import {fitNewStorey,RidgeHeight} from './mass.ts'
import {bevel} from './bevel.ts'

const dir=process.argv[2]
const m=(x,z,w,d,h=3.6,kind='hip',stairs='auto')=>({points:rect([x,z],w,d),height:h,kind,stairs})
const ellipse=(w,d,n)=>Array.from({length:n},(_,i)=>[w*Math.cos(i*2*Math.PI/n),d*Math.sin(i*2*Math.PI/n)])
const lShape=[[-8,-6],[8,-6],[8,0],[1,0],[1,6],[-8,6]]
const hShape=[[-8,-6],[-4,-6],[-4,-2],[4,-2],[4,-6],[8,-6],[8,6],[4,6],[4,2],[-4,2],[-4,6],[-8,6]]
const groups=[
  ['simple',[m(0,0,7,5)]],
  ['turn',[m(0,0,5,4,3.1,'vault','turn')]],
  ['double',[m(-5.3,0,2.6,7.4,4.2,'gable'),m(5.3,0,2.6,7.4,4.2,'hip')],[rect([0,0],6,5.2)],'hip'],
  ['side',[m(-3,0,6,5),m(3,0,6,5)]],
  ['third',[m(0,0,11,9),m(.5,.5,4,5)]],
  ['broad',[m(0,0,6,7,4,'dome')],[rect([-6,0],3,4),rect([6,0],3,4)]],
  ['two',[m(-1.5,-.35,7,5.9),m(5.15,-.35,3.1,4.9)]],
  ['ellipse',[{points:ellipse(5,4,10),height:3.9,kind:'spire',stairs:'auto'}],[],'dome',ellipse(9,7,14)],
  ['trapezoid',[{points:[[-5,-3],[4,-3],[3.2,3],[-3,4]],height:3.2,kind:'swept',stairs:'auto'}],
    [],'vault',[[-9,-6],[9,-6],[7,6],[-6,6]]],
  ['triangle',[m(0,-2,5,4,4,'flat')],[],'gable',[[-10,-6],[10,-6],[0,9]]],
  ['elbow',[m(-3.5,.5,5,7,3.5,'vault')],[],'swept',lShape],
  ['deep',[m(-6,0,2.6,8,3.8,'gable')],[],'spire',hShape],
  ['curvedCourt',[m(4.8,0,4,6,3.6,'dome')],[rect([-3,0],4,5)],'vault'],
]

const results=[],archives=[]
const round=v=>+v.toFixed(6)
const delta=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
function verify(d,r,info){
 const snap=d.book.save()
 const start=performance.now()
 const original=compileAssembly(new AssemblyBook(snap.world,snap.manifest))
 const site=d.original.site
 const trips=stairTrips(site,r)
 const doors=checkDoors(d.original,r.id)
 assert(doors.length&&doors.every(d=>d.test.pass))
 if(!trips.length)return {...info,stairs:0,doors:doors.length}
 const g=new Group(),palette=new Palette(snap.world,new TextureBank())
 for(const n of snap.world.nodes){
   if(n.body.kind!=='shape'||!(n.id.includes('_roof_tread')||n.name==='楼板'))continue
   const obj=primitive(n.body,palette)
   obj.position.fromArray(n.position);obj.scale.fromArray(n.scale)
   obj.rotation.set(0,n.rotation[1]*deg,n.rotation[2]*deg,'YXZ')
   g.add(obj)
 }
 g.updateMatrixWorld(true)
 const dir=new Vector3(0,-1,0)
 let rays=0,maxGap=0,maxDy=0,clearance=Infinity,maxError=0,samples=0
 for(const t of trips){
   assert(t.fromDoor)
   for(const [k,path] of [t.anchors,t.anchors.slice().reverse()].entries()){
     const first=steps(original,path,.127)
     assert(first,'SDK replay failed '+JSON.stringify(info))
     const second=steps(site,path,.127)
     assert(second)
     assert.deepEqual(first.points,second.points)
     const trace=first.points
     assert(delta(trace.at(-1),path.at(-1))<.00005)
     clearance=Math.min(clearance,first.clearance)
     let feet=trace[0]
     for(const [i,p] of trace.entries()){
       if(i){
         const a=trace[i-1]
         feet=walk(original,feet,p[0]-a[0],p[2]-a[2])
         maxError=Math.max(maxError,delta(feet,p))
         maxDy=Math.max(maxDy,Math.abs(p[1]-a[1]))
       }
       samples++
       if(p[1]<.01||k)continue
       // Shoot toward the rendered surface from just above the standing point.
       const hit=new Raycaster(new Vector3(p[0],p[1]+.05,p[2]),dir,0,.13).intersectObject(g,true)[0]
       assert(hit,'No physical step under foot '+p)
       rays++
       maxGap=Math.max(maxGap,Math.abs(p[1]-hit.point.y))
     }
   }
 }
 g.traverse(o=>{if(o instanceof Mesh)o.geometry.dispose()});palette.dispose()
 assert(maxError<1e-5&&clearance>=walker.height&&maxDy<.24&&rays>0&&maxGap<.0001)
 return {...info,doors:doors.length,stairs:trips.length,modes:trips.map(t=>t.flight.mode),
   heights:trips.map(t=>t.flight.top),rays,maxGap,maxDy:round(maxDy),clearance:round(clearance),maxError,samples,ms:round(performance.now()-start)}
}
for(const [name,masses,holes=[],kind='flat',outline=rect([0,0],18,13)] of groups)for(const [yaw,scale] of [[0,1],[38,-1],[-23,-1.06]]){
 const d=new Desk(blank()),morph=loop=>loop.map(([x,z])=>[x*scale,z*Math.abs(scale)])
 const {points,sources,count}=bevel(morph(outline),true,.24)
 const z=buildAssembly(d.original.site,{points,yaw,origin:[yaw?5:0,0,yaw?-6:0],closed:true},{height:3.2,kind:'wall',roof:false,thickness:.24,openings:[{edge:'p'+sources.indexOf(0),t:.5,width:1.6,height:2.3}]})
 const r=z.recipe
 const spec={...standard,kind,masses:masses.map(m=>({...m,points:morph(m.points)})),holes:holes.map(morph)}
 const preview=height=>d.stage({...cover(r,{...spec,masses:spec.masses.map((m,i)=>i?m:{...m,height})}),value:z})
 const initial=masses[0].height
 const {height,value:draft}=fitNewStorey(1,initial,preview)
 assert.equal(d.session.world.nodes.length,0)
 d.session.approve(draft.id)
 const stats=verify(d,r,{name,yaw,scale,initial,height,bevels:count})
 assert(stats.stairs===masses.length)
 console.log(name,yaw,stats.samples,stats.clearance)
 results.push(stats)
 const before=d.book.save()
 if(height>initial){
   assert.throws(()=>d.stage(cover(r,spec)),RidgeHeight)
   assert.deepEqual(d.book.save(),before)
 }
 if(name==='simple'){
   const trip=stairTrips(d.original.site,r)[0]
   const p=trip.up.find(q=>q[1]>1.6)
   const stop=nodeSchema.parse({id:makeId('block'),name:'临时挡板',position:p,snap:'absolute',body:{kind:'shape',width:1,depth:1,height:2}})
   assert.throws(()=>d.stage({id:stop.id,title:'阻塞梯段',detail:'',points:[],closed:false,value:[{op:'insert',node:stop}]}))
   assert.deepEqual(d.book.save(),before)
 }
 d.session.approve(d.session.undo().id)
 assert.equal(d.session.world.nodes.length,0)
 d.session.approve(d.session.redo().id)
 assert.deepEqual(d.book.save(),before)
}
if(dir)for(const file of readdirSync(dir).filter(f=>f.endsWith('.zaojing'))){
 const zip=unzipSync(readFileSync(join(dir,file)))
 const read=k=>JSON.parse(strFromU8(zip[k+'.json']))
 const d=new Desk(read('world'),read('assemblies')),r=d.book.recipes[0]
 const stats=verify(d,r,{file,kind:roofOf(d.session.world,r.id)?.kind})
 archives.push(stats)
}
const totals=items=>({cases:items.length,stairs:items.reduce((n,d)=>n+d.stairs,0),
 directions:items.reduce((n,d)=>n+2*d.stairs,0),rays:items.reduce((n,d)=>n+(d.rays||0),0),
 samples:items.reduce((n,d)=>n+(d.samples||0),0),gap:Math.max(...items.map(d=>d.maxGap||0)),
 clearance:Math.min(...items.map(d=>d.clearance||Infinity)),step:Math.max(...items.map(d=>d.maxDy||0)),
 replay:Math.max(...items.map(d=>d.maxError||0))})
const summary={generated:totals(results),reopened:totals(archives)}
console.log(summary)
if(dir)writeFileSync(join(dir,'stair-check.json'),JSON.stringify({summary,results,archives},null,2))
