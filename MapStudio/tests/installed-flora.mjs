/** Run inside both clean npm consumers. Never import the checked-out SDK. */
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {unzipSync,strFromU8} from 'fflate'
import assert from 'node:assert/strict'
const root=process.env.MAP_REPORTS
assert.ok(root)
const results=[]
const reader=bytes=>JSON.parse(strFromU8(bytes))
const load=async path=>unzipSync(await readFile(join(root,path)))
for(const kind of ['core-client','full-client']){
  const folder=join(root,'sdk',kind)
  const local=createRequire(join(folder,'package.json')).resolve('@director-studio/world-sdk')
  assert.ok(local.startsWith(join(folder,'node_modules')))
  const {compile,Session,buildNavigation,replayWalk,interpret}=await import(pathToFileURL(local).href)
  const checks=[]
  for(const name of ['flora-spring1','flora-ridge1','flora-start2','flora-autumn1']){
    const doc=reader((await load(name+'/reopened.zaojing'))['world.json'])
    const bundle=await load(name+'/garden.zip')
    assert.deepEqual(doc,reader(bundle['world.json']))
    const session=new Session(doc),site=compile(session.world)
    const ids=doc.nodes.filter(n=>n.body.grove).map(n=>n.id)
    const samples=site.objects.filter(n=>n.sample!==undefined&&ids.includes(n.sourceId))
    const manifest=reader(bundle['manifest.json'])
    const exported=new Map(manifest.nodes.map(n=>[n.id,n]))
    let peakPositionDeltaMetres=0
    for(const n of samples){
      const node=exported.get(n.id)
      assert.equal(node.sourceId,n.sourceId)
      assert.equal(node.sample,n.sample)
      // Browser and Node math libraries can differ by a few ULPs on the
      // continuous terrain. Keep identity exact and bound the metric error.
      peakPositionDeltaMetres=Math.max(peakPositionDeltaMetres,Math.hypot(...node.translation.map((v,i)=>v-n.position[i])))
      assert.ok(peakPositionDeltaMetres<1e-9)
      assert.equal(site.ground.height([n.position[0],n.position[2]]),n.position[1])
    }
    const path=site.ground.decks[0].node.id,rules={mode:'paths'}
    const graph=buildNavigation(site,{worldId:doc.id,markers:[{id:'a',path,t:.1},{id:'b',path,t:.9}]},rules)
    const trips=[]
    for(const [a,b] of [['a','b'],['b','a']]){
      const trip=graph.route(a,b)
      assert.ok(trip)
      const {maxError}=replayWalk(site,trip,rules)
      assert.ok(maxError<.05)
      trips.push({from:a,to:b,length:trip.length,points:trip.points.length,maxError})
    }
    const op=interpret(site,{summary:'试调',actions:[{action:'edit',target:'selection',abundance:.22}]},{scope:'selected',selection:{ids:[ids[0]]}})
    const p=session.propose(op)
    const subset=compile(p.world).objects.filter(n=>n.sourceId===ids[0])
    assert.ok(subset.length&&subset.length<samples.filter(n=>n.sourceId===ids[0]).length)
    for(const n of subset)assert.deepEqual(n,site.byId.get(n.id))
    session.discard(p.id)
    assert.deepEqual(doc,session.world)
    checks.push({name,peakPositionDeltaMetres,instances:samples.length,layers:ids.length,trips})
  }
  results.push({kind,checks})
  console.log(kind,checks.map(c=>[c.name,c.instances,c.trips[0].length,c.trips[0].maxError]))
}
assert.deepEqual(results[0].checks,results[1].checks)
await writeFile(join(root,'checks/installed-flora.json'),JSON.stringify(results,null,2))
