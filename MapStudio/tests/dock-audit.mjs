/** Offline verification of downloaded UI projects. Standalone use:
 * node tests/dock-audit.mjs <recording-directory> */
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {unzipSync,strFromU8} from 'fflate'
import {compile,readWorld,worldXZ,dist,walk} from '../dist/sdk/index.js'

const read=async p=>readWorld(JSON.parse(strFromU8(unzipSync(await readFile(p))['world.json'])))
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]
const mul=(a,k)=>a.map(t=>t*k)
const sub=(a,b)=>a.map((t,i)=>t-b[i])
const axes=yaw=>{
  const t=yaw*Math.PI/180
  return [[Math.cos(t),-Math.sin(t)],[Math.sin(t),Math.cos(t)]]
}
const project=(box,axis)=>box.axes.reduce((v,d,i)=>v+box.half[i]*Math.abs(dot(d,axis)),0)
const gap=(a,b)=>Math.max(...[...a.axes,...b.axes].map(d=>Math.abs(dot(sub(a.c,b.c),d))-project(a,d)-project(b,d)))
const points=box=>[-1,1].flatMap(i=>[-1,1].map(j=>sub(sub(box.c,mul(box.axes[0],box.half[0]*i)),mul(box.axes[1],box.half[1]*j))))
function traverse(site,a,b){
  let feet=[a[0],site.ground.floor(a),a[1]],maxError=0
  const count=Math.ceil(dist(a,b)/.08),s=mul(sub(b,a),1/count)
  for(let i=1;i<=count;i++){
    feet=walk(site,feet,...s)
    maxError=Math.max(maxError,dist([feet[0],feet[2]],sub(a,mul(s,-i))))
  }
  return {a,b,count,maxError,feet}
}
export async function verify(dir,data){
  const json=async file=>JSON.parse(await readFile(join(dir,file)))
  const {src,placements,assets,frame}=data||await json('receipt.json')
  const source=await read(src),saved=await read(join(dir,'dressed.zaojing')),world=await read(join(dir,'reopened.zaojing'))
  const graded=await read(join(dir,'graded.zaojing'))
  assert.deepEqual(graded,{...source,terrain:{...source.terrain,gradeEntries:true}})
  assert.deepEqual(world.terrain,graded.terrain)
  assert.deepEqual(await read(join(dir,'discarded.zaojing')),graded)
  assert.deepEqual(world,saved)
  assert.equal(world.nodes.length,source.nodes.length+placements.length)
  const site=compile(world)
  const house=site.objects.filter(n=>n.body.kind==='building'&&n.anchor).sort((a,b)=>b.anchor.t-a.anchor.t)[0]
  assert.equal(house.body.frame,frame)
  const unchanged=[]
  for(const original of source.nodes){
    const n=world.nodes.find(m=>m.id===original.id)
    if(house.id===n.id){
      for(const k of ['anchor','position','scale','rotation'])assert.deepEqual(n[k],original[k])
    }else{assert.deepEqual(n,original);unchanged.push(n.id)}
  }
  const measures=[]
  for(const name of ['passage','road']){
    const {from,to,data,rules,forward,reverse}=await json(name+'.json')
    assert.equal(data.worldId,world.id)
    assert.equal(rules.mode,name==='road'?'paths':'links')
    for(const leg of [forward,reverse])assert.ok(leg&&leg.walk.maxError<.001)
    measures.push({name,mode:rules.mode,from,to,length:forward.length,samples:forward.points.length,forward:forward.walk.maxError,reverse:reverse.walk.maxError})
  }
  const deck=site.ground.decks.find(d=>d.node.id===house.anchor.path),center=deck.curve.at(house.anchor.t).point
  const walks=[]
  for(const offset of [-2,-1,0,1,2]){
    const ax=axes(house.rotation[1])[0],a=sub(center,mul(ax,-offset)),b=worldXZ(house,[offset/house.scale[0],-11])
    walks.push({offset,out:traverse(site,a,b),back:traverse(site,b,a)})
  }
  const walls=site.obstacles.filter(o=>o.id===house.id&&o.low<=house.position[1]+.36*house.scale[1]).map(o=>({axes:axes(o.yaw),c:o.center,half:o.half}))
  const footprint=[],visible=new Set()
  for(const p of placements){
    const n=site.objects.find(obj=>obj.name===p.name)
    assert.ok(n&&n.visible&&!n.locked&&n.note===p.note)
    assert.equal(n.rotation[1],p.yaw)
    assert.ok(n.position.every((x,i)=>Math.abs(x-p.spot[i])<1e-6))
    visible.add(n.id)
    if(p.asset==='light'){assert.equal(n.body.kind,'light');continue}
    assert.equal(n.body.asset,p.asset)
    const item=assets.find(a=>a.id===p.asset)
    const [x,y,z]=n.position
    const box={name:n.name,id:n.id,asset:p.asset,c:[x,z],axes:axes(p.yaw),half:[item.width*n.scale[0]/2,item.depth*n.scale[2]/2],low:y,high:y+item.height*n.scale[1]}
    box.wallGap=Math.min(...walls.map(o=>gap(box,o)))
    const corners=points(box)
    box.edgeGroundGaps=corners.map(q=>box.low-site.ground.height(q))
    if(!p.lift)box.floorError=Math.max(...corners.map(q=>Math.abs(box.low-site.ground.floor(q))))
    else{
      const desk=footprint.find(f=>f.asset==='desk')
      box.floorError=Math.abs(desk.high-y)
      box.tableMargin=Math.min(...corners.flatMap(q=>desk.axes.map((axis,i)=>desk.half[i]-Math.abs(dot(sub(q,desk.c),axis)))))
      assert.ok(box.tableMargin>0)
    }
    footprint.push(box)
  }
  assert.equal(visible.size,placements.length)
  const gaps=footprint.flatMap((a,i)=>footprint.slice(i+1).filter(b=>Math.min(a.high,b.high)-Math.max(a.low,b.low)>.001)
    .map(b=>({a:a.name,b:b.name,axisGap:gap(a,b)}))).sort((a,b)=>a.axisGap-b.axisGap)
  const result={worldId:world.id,terrain:graded.terrain,unchanged,verifiedObjects:[...visible],cameraCount:world.cameras.length,measures,walks,footprint,gaps}
  await writeFile(join(dir,'audit.json'),JSON.stringify(result,null,2))
  assert.ok(walks.every(t=>t.out.maxError<.001&&t.back.maxError<.001))
  assert.ok(footprint.every(t=>t.floorError<.001&&t.wallGap>0&&t.edgeGroundGaps.every(g=>g>0)))
  assert.ok(gaps.every(g=>g.axisGap>0))
  return result
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const {measures,walks,footprint,gaps}=await verify(process.argv[2])
  console.log(measures,walks.map(t=>t.out.maxError),footprint.map(b=>[b.name,b.wallGap,b.floorError]),gaps.slice(0,3))
}
