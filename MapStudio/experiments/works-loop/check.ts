// SDK-only tests use the asset bytes actually downloaded through the UI.
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {blank,readWorld,compile,changes,type World} from '../../sdk/index.js'
import {Editor,report,bend} from './author.js'
import {audit,shipment,port,type Graph,type Station,type V} from './flow.js'
import {example,rules,stockCount,stockTime} from './content.js'
import type {Kit} from './kit.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {Box3,Mesh,Vector3,Raycaster} from 'three'
const root=resolve(process.env.MAP_DIST!,'..')
if(!root.endsWith('WorksLoop-1213'))throw Error('MAP_DIST')
const file=(name:string)=>resolve(root,name+'.zaojing')
function read(name:string){
  const bytes=unzipSync(readFileSync(file(name)))
  const world=readWorld(JSON.parse(strFromU8(bytes['world.json'])))
  const data=bytes['transport.json']?JSON.parse(strFromU8(bytes['transport.json'])):undefined
  return {world,bytes,data}
}
const {world,bytes,data}=read('scene'),kit:Kit=new Map()
const results:Record<string,unknown>={}
for(const a of world.assets){
  const u=Uint8Array.from(bytes['media/'+a.hash])
  assert.equal(createHash('sha256').update(u).digest('hex'),a.hash)
  const {scene}=await new GLTFLoader().parseAsync(u.buffer,'')
  kit.set(a.id.slice(3),{asset:a,mesh:scene,blob:new Blob([u])})
}
const check=(name:string,pass:boolean,info:unknown=true)=>{assert.ok(pass,name+' '+JSON.stringify(info));results[name]=info}
const measured:unknown[]=[]
const parcel=new Box3().setFromObject(kit.get('parcel')!.mesh,true).getSize(new Vector3())
const belt=new Box3().setFromObject(kit.get('belt')!.mesh,true).getSize(new Vector3())
for(const station of data.graph.stations as Station[]){
  const hall=kit.get(station.model)!.mesh
  hall.updateMatrixWorld(true)
  const cast=(p:V,dir:V)=>{
    const ray=new Raycaster(new Vector3(...p),new Vector3(...dir))
    return ray.intersectObject(hall,true)[0]?.distance??Infinity
  }
  let left=Infinity,right=Infinity,head=Infinity
  for(let j=-39;j<=39;j++){
    for(let k=0;k<=9;k++){
      const p:V=[0,station.port.deck-.6+k*.17,j*.1]
      left=Math.min(left,cast(p,[-1,0,0]));right=Math.min(right,cast(p,[1,0,0]))
      head=Math.min(head,cast([(k-4.5)*.12,station.port.deck,j*.1],[0,1,0]))
    }
  }
  const side=Math.min(left,right)-belt.x/2,top=head-parcel.y
  measured.push({id:station.id,width:left+right,clearHeight:head+station.port.deck,side,top})
  assert.ok(Math.abs(side-.6)<.001&&Math.abs(top-1.35)<.001)
}
results['GLB 实际门洞 · 每座 2370 条射线']={measured,parcel:parcel.toArray(),belt:belt.toArray()}
const graph:Graph=data.graph
const status=report(world,graph,rules,new Set(data.nodes.map((n:any)=>n.id)))
check('实际场地',!status.issues.length,{doors:status.doors,crossings:status.crossings,minBed:status.minBed,grade:status.maxGrade})
const line=status.routes[0],travel=(line.length+5*rules.spacing)/rules.speed
check('六箱到达',shipment(line,rules,travel+.001,6).delivered===6&&shipment(line,rules,travel-.001,6).delivered===5,{length:line.length,first:line.length/rules.speed,last:travel})
const moved=read('before')
const diff=changes(moved.world,world)
check('只改输送线',[...diff.added,...diff.removed,...diff.modified].every(id=>id.startsWith('wl_run_'))&&!diff.fields.length,diff)
assert.deepEqual(read('kept').world,world);assert.deepEqual(read('kept').data,data)
results['撤销重做后拆线预览放弃 · 留存工程一致']=true
if(existsSync(file('public'))){
  const publicCopy=read('public')
  assert.deepEqual(publicCopy.world,world)
  for(const [key,u] of Object.entries(bytes))if(key!=='world.json')assert.deepEqual(u,publicCopy.bytes[key])
  results['公共工作台另存 · 世界一致且所有附件逐字节相同']=true
}
const narrow=structuredClone(graph);narrow.stations[1].port.width=2.25
const low=structuredClone(graph);low.stations[0].port.height=2.52
for(const [name,g] of [['窄门',narrow],['低门',low]] as const){
  const x=audit(g,rules);check(name,x.issues.some(s=>s.includes('净空')),x.issues)
}
const station=graph.stations[0],p=port(station)
const blocked=audit(graph,rules,()=>0,[{id:'new-crate',center:[p[0],p[2]],half:[.4,.4],low:0,high:3,yaw:28}])
check('新增箱子堵门',blocked.issues.some(s=>s.includes('入口')),blocked.issues)
function crossing(rise:number){
  const g:Graph={version:'transport/1',stations:[],links:[]}
  for(const [axis,y] of [[0,0],[2,rise]]){
    for(let k=0;k<2;k++){
      const s=structuredClone(graph.stations[k])
      s.id='station'+axis+k;s.at=[0,y,0];s.at[axis]=k?16:-16;s.yaw=(axis?0:90)+k*180
      g.stations.push(s)
    }
    g.links.push({id:'cross'+axis,from:'station'+axis+0,to:'station'+axis+1,via:[]})
  }
  return audit(g,rules)
}
const collision=crossing(0),flyover=crossing(2.4)
check('同高相交拦截',collision.crossings[0].blocked,collision.crossings)
check('错层通过',!flyover.issues.length&&!flyover.crossings[0].blocked,flyover.crossings)
const wrong=structuredClone(graph);wrong.links[0].from=graph.links[0].to;wrong.links[0].to=graph.links[0].from
assert.throws(()=>audit(wrong,rules),/出货口/)
results['端口方向相反拒绝']=true
// No visual assets are scaled here. This test exercises dimensioned routing only.
for(const factor of [.72,1.6]){
  const g=structuredClone(graph)
  const mul=(v:V)=>v.map(q=>q*factor) as V
  for(const s of g.stations){
    s.at=mul(s.at);s.width*=factor;s.depth*=factor;s.height*=factor
    s.port.width*=factor;s.port.height*=factor;s.port.deck*=factor
  }
  g.links[0].via=g.links[0].via.map(mul)
  const scaled=audit(g,{...rules,width:rules.width*factor,under:rules.under*factor,lip:rules.lip*factor,cargo:mul(rules.cargo),turn:rules.turn*factor,minGap:rules.minGap*factor})
  check('比例 '+factor,!scaled.issues.length&&Math.abs(scaled.routes[0].length-line.length*factor)<1e-8,scaled.routes[0].length)
}
for(const name of ['blank','../pattern-ui03/road']){
  const base=name==='blank'?blank():read(name).world
  const e=new Editor({world:base,media:new Map()},kit,rules,stockTime,stockCount)
  const g=example()
  for(const s of g.stations){s.at[0]*=-1;s.at[1]=0;s.yaw*=-1}
  g.links[0].via=bend(g.stations[0],g.stations[1],2)
  const p=e.change(g,'反向接线')
  assert.equal(e.session.world.nodes.length,base.nodes.length)
  e.session.discard(p.p.id)
  const q=e.change(g,'换位后写入')
  e.session.approve(q.p.id)
  const out=e.project()
  assert.deepEqual(out.world.nodes.slice(0,base.nodes.length),base.nodes)
  const pack:Record<string,Uint8Array>={'world.json':strToU8(JSON.stringify(out.world)),...Object.fromEntries(out.extensions!)}
  for(const a of out.world.assets)pack['media/'+a.hash]=new Uint8Array(await out.media.get(a.hash)!.arrayBuffer())
  writeFileSync(file(name==='blank'?'mirror':'road-added'),zipSync(pack))
  results[name]={prior:base.nodes.length,after:out.world.nodes.length,line:q.test.routes[0].points}
}
const existing=read('../workshop/mountain')
const e=new Editor({world:existing.world,media:new Map()},kit,rules,stockTime,stockCount)
assert.throws(()=>e.change(example(),'落在山坡'),/平地|重叠|地面|障碍/)
assert.deepEqual(e.session.world,existing.world)
results['山路来信 · 直接套放遭到拦截，已有工程未变']=true
writeFileSync(resolve(root,'checks.json'),JSON.stringify(results,null,2))
console.log('Passed',Object.keys(results).length,measured)
