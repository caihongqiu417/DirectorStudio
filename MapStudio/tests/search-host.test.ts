import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {fork,spawnSync} from 'node:child_process'
import {EventEmitter,once} from 'node:events'
import {PassThrough} from 'node:stream'
import {copyFile,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve,dirname,basename} from 'node:path'
import {setImmediate as next} from 'node:timers/promises'

const {LocalSearch}=await import(new URL('../server/search.mjs',import.meta.url).href)
const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR9kAAAAASUVORK5CYII='
// For the bridge we only need container headers. The Python reader decodes pixels.
const jpeg='data:image/jpeg;base64,/9j/4AAQSkZJRg=='
const webp='data:image/webp;base64,UklGRiIAAABXRUJQ'
const tile={id:'item_1',files:[image,image,image,image]}
const box=[0,0,999,999]
const candidate={id:'item_1',variant:0,score:.93,sha256:'a'.repeat(64)}
const reply=(n=1)=>({matches:Array.from({length:n},()=>[candidate]),model:'相似度',elapsedMs:2.3})

async function folder(t:TestContext){
  const base=resolve(tmpdir()),dir=await mkdtemp(join(base,'zaojing-search-'))
  t.after(async()=>{
    assert.equal(dirname(dir),base)
    assert.match(basename(dir),/^zaojing-search-[a-z0-9]+$/i)
    await rm(dir,{recursive:true,force:true})
  })
  return dir
}
async function assets(home:string){
  await mkdir(home,{recursive:true})
  for(const file of ['catalog.npz','dinov2-small.onnx'])await writeFile(join(home,file),'test')
}

class Pipe extends EventEmitter{
  stdin=new PassThrough()
  stdout=new PassThrough()
  stderr=new PassThrough()
  sent:string[]=[]
  killed=false
  constructor(){
    super()
    this.stdin.on('data',bytes=>this.sent.push(bytes.toString()))
  }
  answer(value:unknown){this.stdout.write(JSON.stringify(value)+'\r\n')}
  kill(){
    this.killed=true
    setImmediate(()=>this.emit('close'))
    return true
  }
}
async function fixture(t:TestContext,timeoutMs=2000){
  const root=await folder(t),home=join(root,'vision index')
  await assets(home)
  const workers:Pipe[]=[],commands:{exe:string,args:string[],env:NodeJS.ProcessEnv}[]=[]
  const start=(exe:string,args:string[],{env}:{env:NodeJS.ProcessEnv})=>{
    const pipe=new Pipe()
    workers.push(pipe)
    commands.push({exe,args,env})
    return pipe
  }
  const host=new LocalSearch(root,home,{start,timeoutMs})
  t.after(()=>host.close())
  return {host,workers,commands,root,home}
}

test('local search checks both files lazily and validates requests before spawning',async t=>{
  const {host,workers,home}=await fixture(t)
  assert.equal(host.enabled,true)
  assert.equal(workers.length,0)
  await rm(join(home,'catalog.npz'))
  assert.equal(host.enabled,false)
  await assert.rejects(host.search({image}),{status:503})
  await assets(home)
  for(const req of [
    null,{}, {image:'https://example.invalid/a.png'},{image:'data:image/png;base64,AA=='},
    {image:image+'\n'},{image,script:'other.py'},{image,boxes:[]},{image,boxes:null},
    {image,boxes:Array(33).fill(box)},{image,boxes:[[0,0,0,1]]},{image,boxes:[[0,0,4,1000]]},
    {image,boxes:[[2,4,5,4]]},{image,boxes:[[-1,1,3,4]]},{image,boxes:[[0,0,1.1,5]]},
    {image,custom:null},{image,custom:[tile,tile]},{image,custom:[{...tile,id:'../x'}]},
    {image,custom:[{...tile,files:[image,image,image]}]},{image,custom:[{...tile,files:[image,image,image,jpeg]}]},
    {image,custom:Array.from({length:17},(_,i)=>({...tile,id:'x'+i}))},
  ])await assert.rejects(host.search(req),{status:400})
  await assert.rejects(host.search({image},AbortSignal.abort()),{name:'AbortError'})
  assert.equal(workers.length,0)
})

test('one persistent CPU request at a time, bounded queue, cropped and custom query replies',async t=>{
  const {host,workers,commands,root,home}=await fixture(t)
  const req={image:jpeg,boxes:Array(32).fill(box),custom:Array.from({length:16},(_,i)=>({...tile,id:'x'+i}))}
  const a=host.search(req),pending=new AbortController()
  const b=host.search({image},pending.signal)
  const c=host.search({image:webp}),d=host.search({image})
  await assert.rejects(host.search({image}),{status:429})
  pending.abort()
  await assert.rejects(b,{name:'AbortError'})
  const e=host.search({image})
  const worker=workers[0]
  assert.equal(commands.length,1)
  assert.deepEqual(commands[0].args,['-P','-u','-X','utf8',join(root,'tools','visual_index.py'),'--serve','--home',home])
  assert.ok(!Object.keys(commands[0].env).some(k=>k.toUpperCase()==='PYTHONPATH'))
  assert.deepEqual(worker.sent,[JSON.stringify(req)+'\n'])
  const bytes=Buffer.from(JSON.stringify(reply(32))+'\n')
  worker.stdout.write(bytes.subarray(0,-18))
  assert.equal(worker.sent.length,1)
  worker.stdout.write(bytes.subarray(-18))
  assert.deepEqual(await a,reply(32))
  assert.deepEqual(JSON.parse(worker.sent[1]),{image:webp})
  worker.answer({error:'无法识别图片'})
  await assert.rejects(c,/无法识别图片/)
  worker.answer(reply())
  assert.deepEqual(await d,reply())
  worker.answer(reply())
  assert.deepEqual(await e,reply())
  assert.equal(worker.sent.length,4)
  assert.equal(workers.length,1)
  assert.equal(worker.killed,false)
})

test('active abortion discards stale output, close rejects running and queued requests',async t=>{
  const {host,workers}=await fixture(t)
  const c=new AbortController()
  const a=host.search({image},c.signal),b=host.search({image})
  c.abort()
  await assert.rejects(a,{name:'AbortError'})
  assert.equal(workers[0].killed,true)
  workers[0].answer({error:'stale'})
  await next()
  assert.equal(workers.length,2)
  workers[0].emit('exit')
  workers[1].answer(reply())
  assert.deepEqual(await b,reply())
  const x=host.search({image}),y=host.search({image})
  host.close()
  await Promise.all([assert.rejects(x,/关闭/),assert.rejects(y,/关闭/),assert.rejects(host.search({image}),/关闭/)])
  assert.ok(workers[1].killed)
})

test('search timeouts, malformed NDJSON and unexpected exits cannot poison later work',async t=>{
  const {host,workers}=await fixture(t,60)
  await assert.rejects(host.search({image}),{status:504})
  assert.ok(workers[0].killed)
  await next()
  for(const fault of ['parse','count','digest','exit','pipe']){
    const work=host.search({image})
    const pipe=workers.at(-1)!
    if(fault==='parse')pipe.stdout.write('oops\n')
    if(fault==='count')pipe.answer(reply(2))
    if(fault==='digest')pipe.answer({...reply(),matches:[[{...candidate,sha256:'wrong'}]]})
    if(fault==='exit')pipe.emit('exit')
    if(fault==='pipe')pipe.stdin.emit('error',Error('EPIPE'))
    await assert.rejects(work,{status:fault==='exit'||fault==='pipe'?503:502})
    assert.ok(pipe.killed)
    await next()
  }
  const work=host.search({image})
  workers.at(-1)!.answer(reply())
  assert.deepEqual(await work,reply())
})

test('isolated loopback HTTP origin, status, no-store and Python pipe',async t=>{
  // The fork listens on a disposable OS port in a temporary copy. It never
  // contacts the running editor, production model, or a remote service.
  const root=await folder(t),home=join(root,'Zaojing','vision')
  const server=join(root,'server')
  await mkdir(server);await mkdir(join(root,'tools'))
  for(const name of ['start','dist','inference','video','search'])
    await copyFile(new URL('../server/'+name+'.mjs',import.meta.url),join(server,name+'.mjs'))
  await writeFile(join(root,'tools','visual_index.py'),[
    'import json, os, sys',
    'assert sys.flags.safe_path and sys.flags.utf8_mode',
    'assert "PYTHONPATH" not in os.environ',
    'assert sys.argv[1:3] == ["--serve", "--home"]',
    'for line in sys.stdin:',
    '    assert "image" in json.loads(line)',
    '    print(json.dumps(dict(matches=[[]], model="CPU", elapsedMs=1)))',
  ].join('\n'))
  const exe=process.platform==='win32'?'python':'python3'
  const python=spawnSync(exe,['-P','-c','import sys; assert sys.flags.safe_path'],{windowsHide:true,timeout:5000}).status===0
  const child=fork(join(server,'start.mjs'),[],{cwd:root,execArgv:[],silent:true,
    env:{...process.env,MAP_DIST:'',ZAOJING_PORT:'0',ZAOJING_SEARCH_HOME:'',LOCALAPPDATA:root,ZAOJING_SEARCH_PYTHON:exe,
        ZAOJING_VIDEO_HOME:'',ZAOJING_STREAM_WEIGHTS:'',ZAOJING_WORKS:'',ZAOJING_CHAT_URL:'',ZAOJING_ASSET_URL:'',PYTHONPATH:'must-be-unset'}})
  child.stdout?.resume();child.stderr?.resume()
  try{
    const [{url}]=await once(child,'message',{signal:AbortSignal.timeout(10000)})
    const origin=new URL(url).origin
    const post=(body:unknown,source=origin,type='application/json')=>fetch(url+'api/search',{
      method:'POST',body:JSON.stringify(body),headers:{origin:source,'content-type':type},signal:AbortSignal.timeout(10000)})
    const status=async()=>{
      const response=await fetch(url+'api/status')
      assert.equal(response.headers.get('cache-control'),'no-store')
      return (await response.json()).search
    }
    assert.equal(await status(),false)
    assert.equal((await post({image})).status,503)
    await assets(home)
    assert.equal(await status(),true)
    for(const res of [await fetch(url+'api/search'),await post({image},'http://example.invalid'),
      await post({image},''),await post({image},origin,'text/plain')]){
      assert.equal(res.status,403)
      assert.equal(res.headers.get('cache-control'),'no-store')
    }
    assert.equal((await post({image,boxes:[[0,0,3,0]]})).status,400)
    if(python){
      const response=await post({image})
      assert.equal(response.status,200)
      assert.equal(response.headers.get('cache-control'),'no-store')
      assert.deepEqual(await response.json(),{matches:[[]],model:'CPU',elapsedMs:1})
    }else t.diagnostic('Python 3.11+ unavailable. HTTP checks and simulated workers ran without it.')
  }finally{
    if(child.exitCode===null&&child.signalCode===null){
      const exit=once(child,'exit',{signal:AbortSignal.timeout(5000)})
      if(child.connected)child.disconnect()
      try{await exit}finally{if(child.exitCode===null)child.kill()}
    }
  }
})
