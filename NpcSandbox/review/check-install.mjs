// Check the actual npm exports and asset paths from a source checkout, the
// standalone workbench archive or an installation with hoisted dependencies.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {fileURLToPath} from 'node:url'
import {Stage,validate} from 'npc-stage'
import {Stage as Player} from 'npc-stage/stage'
import {choreograph} from 'npc-stage/sdk/director.mjs'
import take from 'npc-stage/examples/eclipse.take.json' with {type:'json'}

assert.equal(Stage,Player)
assert.equal(choreograph(validate(take),0).poses.length,take.cast.length)
const portProbe=createServer()
portProbe.listen(0,'127.0.0.1')
await once(portProbe,'listening')
const {port}=portProbe.address()
await new Promise(resolve=>portProbe.close(resolve))
const child=spawn(process.execPath,[fileURLToPath(new URL('../server.mjs',import.meta.url))],{
  env:{...process.env,NPC_PORT:String(port)},windowsHide:true,stdio:['ignore','pipe','inherit']
})
const ended=once(child,'exit')
try{
  await Promise.race([once(child.stdout,'data',{signal:AbortSignal.timeout(30000)}),
    ended.then(()=>{throw Error('工作台没有启动')})])
  async function get(path){
    const res=await fetch('http://127.0.0.1:'+port+path,{signal:AbortSignal.timeout(10000)})
    assert.equal(res.status,200,path)
    return res
  }
  const status=await (await get('/api/status')).json()
  assert.equal(status.service,'npc-stage')
  const paths=['/','/app/main.mjs','/app/export.mjs','/sdk/stage.mjs',
    '/node_modules/three/build/three.module.js','/node_modules/three/build/three.core.js',
    ...['loaders/GLTFLoader','utils/SkeletonUtils','utils/BufferGeometryUtils','geometries/RoundedBoxGeometry']
      .map(name=>'/node_modules/three/examples/jsm/'+name+'.js'),
    '/node_modules/mediabunny/dist/bundles/mediabunny.min.mjs',
    ...['diff','nor_gl'].map(name=>'/app/sanctum/rock_04_'+name+'_1k.jpg'),
    ...['Azurite','Cinnabar'].map(name=>'/app/hero/'+name+'.glb'),
    ...['HarborScholar','HarborPilot'].map(name=>'/app/humans/'+name+'.glb'),
    ...['Barbarian','Knight','Mage','Rogue_Hooded'].map(name=>'/app/cast/'+name+'.glb'),
    '/app/humans/conversation.json']
  for(const path of paths)assert.ok((await (await get(path)).arrayBuffer()).byteLength>0,path)
  const samples=['eclipse','ferry','ferry-ai','storm','afterbell','friday','dinner','letter','moonlight']
  if(status.eclipseAI)samples.push('eclipse-ai')
  for(const name of samples)validate(await (await get('/examples/'+name+'.take.json')).json())
  console.log('工作台与 npm 入口正常，静态资源',paths.length,'项，可播放作品',samples.length,'项')
}finally{
  if(child.exitCode===null)child.kill()
  await ended
}
