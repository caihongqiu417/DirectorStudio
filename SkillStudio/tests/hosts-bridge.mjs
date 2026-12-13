// Exercise the actual host clients and local service. This test deliberately
// substitutes a programmatic round trip for the interactive browser window.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {strict as assert} from 'node:assert'
import {fileURLToPath} from 'node:url'
const [directory,...args]=process.argv.slice(2)
if(!directory)throw Error('Pass a fresh review directory and Unity / Unreal options')
const root=resolve(directory)
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const hosts=['Unity','Unreal'].filter(h=>args.includes(h==='Unity'?'-Unity':'-UnrealEngine'))
assert.ok(hosts.length)
const port=process.env.SKILL_PORT||'48944'
const service='http://127.0.0.1:'+port
const env={...process.env,SKILL_PORT:port}
const server=spawn(process.execPath,['server/start.mjs'],{env,windowsHide:true,stdio:['ignore','pipe','inherit']})
try{
  const launch=await Promise.race([once(server.stdout,'data'),once(server,'exit')])
  if(!String(launch[0]).includes(service))throw Error('Choose another SKILL_PORT for this test')
  const review=spawn('pwsh.exe',['-File','tests/runtime-hosts.ps1','-Bridge','-Output',root,...args],
    {env,windowsHide:true,stdio:'inherit'})
  const finished=once(review,'exit')
  const sessions=[]
  for(const host of hosts){
    const dir=join(root,host)
    let url
    while(!url && review.exitCode===null){
      await delay(300)
      url=await readFile(join(dir,'session.url'),'utf8').catch(()=>null)
    }
    if(!url)throw Error(host+' did not create a session')
    const route=new URL(url.trim())
    assert.equal(route.origin,service)
    const endpoint=service+'/api/sessions/'+route.searchParams.get('session')
    sessions.push(endpoint)
    const initial=JSON.parse(await readFile(join(root,'input.json'),'utf8'))
    const expected=JSON.parse(await readFile(join(root,'project.json'),'utf8'))
    assert.deepEqual(await (await fetch(endpoint)).json(),{ready:false,project:initial})
    const reply=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Origin:service},
      body:JSON.stringify(expected)})
    assert.equal(reply.status,200)
    console.log(host,'initial single shot received. Returned four shots with a two-stack status.')
  }
  const [code]=await finished
  assert.equal(code,0)
  const expected=JSON.parse(await readFile(join(root,'project.json'),'utf8'))
  for(const [i,host] of hosts.entries()){
    const received=JSON.parse((await readFile(join(root,host,'project.json'),'utf8')).replace(/^\uFEFF/,''))
    assert.deepEqual(received,expected)
    assert.equal((await fetch(sessions[i])).status,404)
    console.log(host,'project round trip and session release OK')
  }
}finally{server.kill()}
