/** Read installed ESM clients, never the checkout's dist. */
import {readFile,writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {strict as assert} from 'node:assert'
import {unzipSync,strFromU8} from 'fflate'
const root=process.env.MAP_REPORTS
if(!root)throw Error('请选择存放复测工程的目录')
const data=async file=>JSON.parse(await readFile(join(root,file),'utf8'))
const world=async dir=>JSON.parse(strFromU8(unzipSync(await readFile(join(root,dir,'reopened.zaojing')))['world.json']))
const latest=new Map((await data('道路全程-宽门.json')).map(x=>[x.id,x]))
const nav=await data('dock-export02/passage.json')
const results=[]
for(const name of ['core-client','full-client']){
  const client=createRequire(join(root,'sdk',name,'package.json'))
  const entry=client.resolve('@director-studio/world-sdk')
  assert.ok(entry.startsWith(join(root,'sdk',name,'node_modules')))
  const {Session,compile,opening,buildNavigation,replayWalk}=await import(pathToFileURL(entry).href)
  const site=compile(new Session(await world('dock-shift01')).world)
  assert.equal(site.world.id,nav.data.worldId)
  const graph=buildNavigation(site,nav.data)
  const walks=['A','B'].map((a,i)=>{
    const path=graph.route(a,i?'A':'B')
    assert.ok(path)
    const result=replayWalk(site,path)
    assert.ok(result.endError<.01)
    return {points:path.points.length,metres:path.length,endError:result.endError}
  })
  const halls=site.objects.filter(n=>n.body.kind==='building'&&n.body.frame==='portal').map(n=>{
    const frame=opening(n.body)
    return {id:n.id,clear:frame.clear*n.scale[0],height:frame.clearance*n.scale[1]}
  })
  assert.ok(halls.length)
  const roads=[]
  for(const {id,batch,roads:measured} of latest.values()){
    const map=compile(new Session(await world(join(batch,id))).world)
    for(const r of measured){
      const deck=map.ground.roads.get(r.id)
      assert.equal(map.ground.streetMargin(deck),r.edgeMargin)
      const points=Array.from({length:r.steps+1},(_,i)=>{
        const t=i/r.steps,[x,z]=deck.curve.at(t).point
        return [x,map.ground.roadHeight(deck,t),z]
      })
      const replay=p=>replayWalk(map,{points:p,segments:[]},{radius:.28,height:1.75,step:.48,drop:1.15,wade:0})
      assert.deepEqual(replay(points),r.forward)
      assert.deepEqual(replay(points.reverse()),r.backward)
      roads.push({id,batch,road:r.id,edgeMargin:r.edgeMargin,pass:r.pass})
    }
  }
  assert.equal(latest.size,9)
  assert.equal(roads.length,13)
  assert.ok(roads.every(r=>r.pass))
  results.push({halls,walks,roads})
  console.log(name,halls,walks,roads.length)
}
assert.deepEqual(results[0],results[1])
await writeFile(join(root,'checks','installed-hall-proof.json'),JSON.stringify({packages:await data('sdk/audit.json'),equal:true,...results[0]},null,2))
