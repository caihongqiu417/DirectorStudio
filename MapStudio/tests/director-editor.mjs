// From MapStudio run npm run build, npm --prefix physics run build:studio,
// then node tests/director-editor.mjs.
// Keep the host and editors in separate realms, including a hidden iframe.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { unzipSync, zipSync, strFromU8 } from 'fflate'
import { start } from './driver.mjs'
import { root, web } from '../server/dist.mjs'

const sample=name=>readFile(join(root,'../StudioKit/showcase',name))
const mountain=unzipSync(await sample('mountain.zaojing'))
mountain['navigation.json']=await sample('navigation.json')
const bundle=zipSync(mountain)
const json=bytes=>JSON.parse(strFromU8(bytes))
const {page,browser,errors}=await start()
try {
  await page.route('**/*',async route=>{
    const {pathname,search}=new URL(route.request().url())
    if(pathname==='/')return route.fulfill({contentType:'text/html',body:
      '<iframe name="editor" style="display:none;width:1280px;height:780px" src="/studio/'+search.slice(1)+'/"></iframe>'})
    if(pathname==='/api/status')return route.fulfill({json:{ready:false}})
    if(pathname==='/embed.js')return route.fulfill({contentType:'text/javascript',body:'window.__directorStudio=true'})
    const match=pathname.match(/^\/studio\/(map|physics|take)\/([\w./-]*)$/)
    if(!match||match[2].includes('..'))return route.fulfill({status:404})
    const physics=match[1]==='physics'
    if(!physics&&match[2].startsWith('data/'))return route.fulfill({path:join(root,match[2])})
    const file=match[1]==='take'?join(root,'physics/dist/studio.html')
      :join(physics?join(root,'physics/cloth'):web,match[2]||(physics?'workbench.html':'index.html'))
    if(file.endsWith('.html')){
      const flag=search==='?standalone'?'':'<script src="/embed.js"></script>'
      const body=(await readFile(file,'utf8')).replace('</title>','</title>'+flag)
      return route.fulfill({contentType:'text/html; charset=utf-8',body})
    }
    return route.fulfill({path:file,contentType:file.endsWith('.css')?'text/css':'text/javascript'})
  })
  const frame=page.frameLocator('iframe')
  const status=()=>page.evaluate(()=>frames.editor.directorEditor.status())
  const clean={busy:false,pending:false,edited:false}
  const load=async name=>{
    await page.goto('http://127.0.0.1/?'+name)
    await page.waitForFunction(()=>!!frames.editor.directorEditor)
    assert.deepEqual(await status(),clean)
    if(name!=='take')assert.equal(await save(),null)
  }
  const reveal=()=>page.locator('iframe').evaluate(el=>el.style.display='block')
  const pauseOnHide=async()=>{
    await frame.locator('#play').click()
    assert.equal(await frame.locator('#play').innerText(),'暂停')
    await page.evaluate(()=>frames.editor.postMessage('director-hide',location.origin))
    await frame.locator('#play').filter({hasText:'播放'}).waitFor()
  }
  const save=()=>page.evaluate(async()=>{
    const data=await frames.editor.directorEditor.save()
    return data&&Array.from(data)
  }).then(data=>data&&Uint8Array.from(data))
  const open=bytes=>page.evaluate(async data=>{
    // Use a view of a larger parent buffer to catch byteOffset mistakes.
    const bytes=Uint8Array.from([0,...data,0])
    await frames.editor.directorEditor.open(bytes.subarray(1,-1))
  },[...bytes])
  const protect=async bytes=>{
    assert.ok((await status()).pending)
    await assert.rejects(save(),/预览/)
    await assert.rejects(open(bytes),/预览/)
  }
  await load('map')
  await open(bundle)
  assert.deepEqual(await status(),clean)
  const roundtrip=unzipSync(await save())
  for(const [name,data] of Object.entries(mountain)){
    if(name==='world.json')assert.deepEqual(json(roundtrip[name]),json(data))
    else assert.deepEqual(roundtrip[name],Uint8Array.from(data))
  }
  await assert.rejects(open([80,75]))
  assert.deepEqual(json(unzipSync(await save())['world.json']),json(mountain['world.json']))
  await reveal()
  const play=await page.evaluate(()=>{
    const editor=frames.editor.directorEditor,stage=editor.stage()
    const {canvas,camera,scene,THREE}=stage
    const {x,z,yaw}=stage.spawn(),y=stage.ground(x,z)
    const dx=Math.sin(yaw),dz=Math.cos(yaw)
    const avatar=new THREE.Object3D()
    stage.begin()
    try{
      scene.add(avatar)
      avatar.position.set(x,y+1,z)
      camera.position.set(x-dx*4,y+2.5,z-dz*4)
      camera.lookAt(avatar.position)
      stage.render()
      const to=stage.move(x,z,dx*8,dz*8)
      return {aspect:camera.aspect,ratio:canvas.clientWidth/canvas.clientHeight,
        full:canvas.clientWidth===frames.editor.innerWidth,distance:Math.hypot(to.x-x,to.z-z)}
    }finally{scene.remove(avatar);stage.end()}
  })
  assert.ok(play.full&&play.aspect===play.ratio&&play.distance>7.9)
  assert.deepEqual(await status(),clean)
  await frame.locator('button[title="新建工程"]').click()
  await frame.locator('.review').waitFor()
  await protect(bundle)
  await frame.locator('button[title="放弃预览"]').click()
  await frame.locator('.review').waitFor({state:'detached'})
  const world=await sample('world.json')
  await open(world)
  assert.equal(json(unzipSync(await save())['world.json']).id,json(world).id)
  console.log('PASS map archive, media, navigation, JSON, pending preview and invalid input')

  await load('physics')
  const legacy=await sample('reopened.json')
  await open(legacy)
  assert.deepEqual(json(await save()),json(legacy))
  await assert.rejects(open(await sample('physics.take.json')))
  assert.deepEqual(json(await save()),json(legacy))
  await reveal()
  await pauseOnHide()
  await frame.locator('#example').click()
  await frame.locator('#apply:enabled').waitFor()
  await protect(legacy)
  await frame.locator('#apply').click()
  await frame.locator('#value').fill('0.145')
  await frame.locator('#preview').click()
  await frame.locator('#apply:enabled').waitFor()
  await frame.locator('#apply').click()
  const edited=await save()
  assert.ok((await status()).edited)
  assert.equal(json(edited).shots.length,4)
  assert.equal(json(edited).shots[0].sweep,0.145)
  await open(legacy)
  await open(edited)
  assert.deepEqual(json(await save()),json(edited))
  assert.deepEqual(await status(),clean)
  assert.ok(await frame.locator('#undo').isDisabled())
  console.log('PASS physics two and four shots, approved edit, pending preview and history isolation')

  const take=await sample('physics.take.json')
  await load('take')
  assert.deepEqual(json(await save()),json(take))
  await open(take)
  await assert.rejects(open(legacy))
  await assert.rejects(open(Buffer.from(JSON.stringify({...json(take),fps:0}))),/fps/)
  assert.deepEqual(json(await save()),json(take))
  await reveal()
  await pauseOnHide()
  await frame.locator('#v0').fill('3')
  await frame.locator('#preview').click()
  await frame.locator('#approve:enabled').waitFor()
  await protect(take)
  const approve=async()=>{
    await frame.locator('#approve:enabled').click()
    await frame.locator('#save:enabled').waitFor()
  }
  await approve()
  const moved=await save()
  assert.ok((await status()).edited)
  assert.notDeepEqual(json(moved).frames,json(take).frames)
  await frame.locator('#undo').click()
  await approve()
  assert.deepEqual(await status(),clean)
  assert.deepEqual(json(await save()),json(take))
  await frame.locator('#redo').click()
  await approve()
  assert.deepEqual(await save(),moved)
  await assert.rejects(page.evaluate(async()=>{
    const child=frames.editor,editor=child.directorEditor
    const opening=editor.open(await editor.save())
    if(!editor.status().busy)throw Error('Worker is not busy')
    child.document.getElementById('discard').click()
    await opening
  }),/放弃/)
  assert.deepEqual(await save(),moved)
  await open(moved)
  assert.deepEqual(await status(),clean)
  assert.deepEqual(await save(),moved)
  assert.ok(await frame.locator('#undo').isDisabled())
  console.log('PASS physics take, Worker validation, cancellation, approved edit, undo, redo and reopen')

  for(const [studio,selector] of [['map','button[title="新建工程"]:enabled'],['physics','#apply:enabled'],['take','#save:enabled']]){
    await page.goto('http://127.0.0.1/studio/'+studio+'/?standalone')
    await page.locator(selector).waitFor()
    assert.equal(await page.evaluate(()=>window.directorEditor),undefined)
  }
  assert.deepEqual(errors,[])
  console.log('PASS standalone editors')
} finally {
  await browser.close()
}
