/** Audit actual browser downloads through the two installed npm clients. */
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {unzipSync,strFromU8} from 'fflate'
import assert from 'node:assert/strict'

const root=process.env.MAP_REPORTS
assert.ok(root)
const cases=process.argv.slice(2)
assert.ok(cases.length,'Pass folders containing the saved UI projects')
const read=async (dir,name)=>unzipSync(await readFile(join(root,dir,name)))
const json=bytes=>JSON.parse(strFromU8(bytes))
const results=[]
for(const kind of ['core-client','full-client']){
  const folder=join(root,'sdk',kind)
  const local=createRequire(join(folder,'package.json')).resolve('@director-studio/world-sdk')
  assert.ok(local.startsWith(join(folder,'node_modules')))
  const {compile,Session,interpret,readExchange,restImpact,checkRest,buildNavigation,replayWalk,toSupport}=await import(pathToFileURL(local).href)
  const checks=[]
  for(const dir of cases){
    const saved=json((await read(dir,'reopened.zaojing'))['world.json'])
    const bundle=await read(dir,saved.assets.length?'exchange.zip':'room.zip')
    assert.deepEqual(saved,json(bundle['world.json']))
    const manifest=readExchange(json(bundle['manifest.json']))
    const exported=new Map(manifest.nodes.map(n=>[n.id,n]))
    const s=new Session(saved),site=compile(s.world)
    const children=s.world.nodes.filter(n=>n.rest)
    assert.ok(children.length)
    let maxErrorMetres=0
    for(const n of children){
      const host=site.byId.get(n.rest),absolute=site.byId.get(n.id)
      const p=exported.get(n.id)
      assert.equal(p.sourceId,n.id)
      checkRest(host,n,site.library,children)
      const local=toSupport(host,absolute.position,site.library)
      for(const i of [0,1,2])maxErrorMetres=Math.max(maxErrorMetres,Math.abs(local[i]-n.position[i]),Math.abs(p.translation[i]-absolute.position[i]))
    }
    assert.ok(maxErrorMetres<1e-8)
    const selection={ids:[children[0].rest]},move=()=>interpret(compile(s.world),{summary:'转向',actions:[{action:'edit',target:'selection',yaw:55}]},{selection})
    const turn=s.propose(move())
    const following=restImpact(s.world,turn.world)
    assert.equal(following.length,children.length)
    assert.deepEqual(saved,s.world)
    s.discard(turn.id)
    const lock=s.propose([{op:'lock',id:children[0].id,value:true}])
    s.approve(lock.id)
    assert.throws(()=>s.propose(move()),/锁定/)
    const road=site.ground.decks[0]?.node
    let route
    if(road){
      const rules={mode:'paths'},path=road.id
      const graph=buildNavigation(site,{worldId:saved.id,markers:[{id:'a',path,t:.1},{id:'b',path,t:.9}]},rules)
      route=['a','b'].map((from,i)=>{
        const trip=graph.route(from,i?'a':'b')
        assert.ok(trip)
        const {maxError}=replayWalk(site,trip,rules)
        assert.ok(maxError<.05)
        return {lengthMetres:trip.length,maxError}
      })
    }
    checks.push({dir,children:children.length,maxErrorMetres,route})
  }
  results.push({kind,checks})
  console.log(kind,JSON.stringify(checks))
}
assert.deepEqual(results[0].checks,results[1].checks)
await writeFile(join(root,'checks/installed-table.json'),JSON.stringify(results,null,2))
