import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import path from 'node:path'
import {unzipSync,strFromU8,strToU8,zipSync} from 'fflate'
import {compile} from '../../sdk/compiler.js'
import {Session,readWorld} from '../../sdk/session.js'
import {Editor,layout,readBoard} from './build.js'
import {makeKit} from './models.js'
import {example} from './content.js'
import {reach,blankLike,validate,stamp,adjacent,index,point,gridSize,endpoints,type Board} from './grid.js'
import {defaultProfile,rules} from './rules.js'

const out=path.dirname(process.env.MAP_DIST!)
const kit=await makeKit(),log=[]
const review=(b:Board,reverse=false,width=defaultProfile.width)=>{
 const [s,g]=endpoints(b,rules)
 const {cost,path,metres,resources,range}=reach(b,rules,reverse?g:s,reverse?s:g,{...defaultProfile,width})
 return {cost,steps:path.length-1,metres,range:range.length,resources:resources.length}
}
for(const geometry of ['hex','square'] as const)for(const scale of [6,9]){
 const original=validate(example(geometry,scale),rules)
 const ed=new Editor(kit,blankLike(original,'_'))
 for(let i=0;i<gridSize(original);i++){
  const [x,y]=point(original,i)
  for(const j of adjacent(original,i)){
   if(j===-1)continue
   const [u,v]=point(original,j)
   assert.ok(Math.abs(Math.hypot(x-u,y-v)-1)<1e-7)
   assert.ok(adjacent(original,j).includes(i))
  }
 }
 const a=ed.preview(original)
 assert.equal(ed.project().world.nodes.length,0)
 ed.session.approve(a.id)
 const open=review(original),back=review(original,true),mirror=review({...original,rows:[...original.rows].reverse()})
 assert.deepEqual(open,mirror);assert.equal(open.cost,back.cost)
 const ids=[8,13,4].map(y=>index(original,12,y))
 const blocked=stamp(original,[ids[0]],['_']),cut=stamp(blocked,[ids[1]],['_']),closed=stamp(cut,[ids[2]],['^'])
 const detour=review(blocked),north=review(cut),all=review(closed)
 assert.ok(detour.cost>open.cost&&detour.range<open.range)
 assert.equal(all.cost,Infinity)
 assert.equal(review(original,false,.27*scale).cost,Infinity)
 const red=stamp(original,[ids[0]],['L']),blue=stamp(original,[ids[0]],['R'])
 const claim={red:review(red),blue:review(red,true),flippedRed:review(blue),flippedBlue:review(blue,true)}
 assert.deepEqual(claim.red,open);assert.deepEqual(claim.flippedBlue,back)
 assert.equal(claim.blue.cost,detour.cost);assert.deepEqual(claim.flippedRed,detour)
 const p=ed.preview(blocked)
 assert.deepEqual(ed.grid,original)
 ed.session.discard(p.id)
 assert.throws(()=>ed.session.approve(p.id))
 ed.session.approve(ed.preview(blocked).id)
 ed.session.approve(ed.session.undo().id)
 assert.deepEqual(ed.grid,original)
 ed.session.approve(ed.session.redo().id)
 assert.deepEqual(ed.grid,blocked)
 ed.session.approve(ed.session.undo().id)
 const doc=ed.project(),site=compile(doc.world)
 assert.equal(site.objects.length,doc.world.nodes.length)
 const raw:Record<string,Uint8Array>={'world.json':strToU8(JSON.stringify(doc.world)),...Object.fromEntries(doc.extensions!)}
 for(const a of doc.world.assets)raw['media/'+a.hash]=new Uint8Array(await doc.media.get(a.hash)!.arrayBuffer())
 const archive=zipSync(raw)
 if(scale===6)writeFileSync(path.join(out,'sdk-'+geometry+'.zaojing'),archive)
 const files=unzipSync(archive)
 const reopened={...doc,world:readWorld(JSON.parse(strFromU8(files['world.json'])))}
 const source=readBoard(reopened)
 assert.deepEqual(ed.grid,source)
 const pub=new Session(reopened.world)
 const obj=pub.world.nodes.find(n=>n.id==='fg_4_8_prop0')!
 pub.approve(pub.propose([{op:'replace',node:{...obj,name:'保留我'}}]).id)
 const edit=await Editor.open(kit,{...reopened,world:pub.world})
 assert.throws(()=>edit.preview(stamp(original,[index(original,4,8)],['.'])),/外部改动/)
 const delta=edit.preview(blocked)
 assert.equal(delta.world.nodes.find(n=>n.id===obj.id)?.name,'保留我')
 assert.equal(delta.diff.modified.length,0)
 log.push({geometry,scale,nodes:site.objects.length,assets:doc.world.assets.length,open,back,mirror,detour,north,claim,
  severed:!isFinite(all.cost),change:delta.diff,bytes:archive.length})
}
console.log(JSON.stringify(log,null,2))
writeFileSync(path.join(out,'metrics.json'),JSON.stringify(log,null,2))
