import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { build } from 'esbuild'
import { lens } from '../gesture/camera.ts'
import { compileInk } from '../gesture/ink-playback.ts'
import { createRuntime } from '../../sdk/runtime.ts'
import { download, draw, ellipse, phrases } from './drawing-inputs.mjs'

// Run the unmodified demo using this line's port and an in-memory bundle.
async function openInk(page) {
  const bundle = await build({entryPoints:['contrib/gesture/ink-demo.ts'],bundle:true,write:false,format:'esm'})
  const files = new Map([
    ['/ink',['text/html; charset=utf-8',await readFile('contrib/gesture/ink.html')]],
    ['/ink.js',['text/javascript',bundle.outputFiles[0].contents]],
    ['/runtime.wasm',['application/wasm',await readFile('public/runtime.wasm')]],
  ])
  const server = createServer((req,res) => {
    const asset = files.get(req.url)
    if(!asset)return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':asset[0]}).end(asset[1])
  })
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(49236,'127.0.0.1',ok)})
  page.once('close',()=>{server.close();server.closeAllConnections()})
  await page.goto('http://127.0.0.1:49236/ink')
  await page.waitForFunction(()=>document.querySelector('#frameNo').textContent.includes('fps'))
  return createHash('sha256').update(bundle.outputFiles[0].contents).digest('hex')
}

export async function inkChains(page,out) {
  const bundleSha256=await openInk(page)
  let box,project
  async function locateCanvas(){
    await page.evaluate(()=>window.scrollTo(0,0))
    box=await page.locator('#ink').boundingBox()
    const [w,h]=await page.locator('#right').evaluate(c=>[c.clientWidth,c.clientHeight])
    project=lens(w,h,.12).projectPoint
  }
  await locateCanvas()
  const pixel=(x,y,z)=>{const p=project({x,y,z});return [box.x+p.x,box.y+p.y]}
  const ground=loop=>loop.map(([x,z])=>pixel(x,0,z))
  const tool=name=>page.locator('#tool').selectOption(name)
  const text=value=>page.locator('#words').fill(value)
  const accept=()=>page.locator('#accept').click()
  const cancel=()=>page.locator('#cancel').click()
  const pending=async()=>{
    assert.ok(await page.locator('#accept').isEnabled(),await page.locator('#note').innerText())
  }
  const frame=f=>page.locator('#frame').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input'))},String(f))
  const image=()=>page.locator('#right').evaluate(c=>c.toDataURL('image/png'))
  const digest=async()=>createHash('sha256').update(await image()).digest('hex')
  const shot=async name=>page.locator('#right').screenshot({path:join(out,name+'.png')})
  const save=async name=>{
    const path=join(out,name+'.gesture.json')
    await download(page,page.locator('#save'),path)
    return JSON.parse(await readFile(path,'utf8'))
  }
  const raised=async()=>Array.from((await page.locator('#affected').innerText()).matchAll(/\d+/g),m=>+m[0])
  const movie=async(name,last)=>{
    const folder=join(out,name+'-frames')
    await mkdir(folder,{recursive:true})
    for(let i=0;i<=last;i++){
      await frame(i)
      await writeFile(join(folder,String(i).padStart(3,'0')+'.png'),Buffer.from((await image()).split(',')[1],'base64'))
    }
    const ffmpeg=spawnSync('ffmpeg',['-v','error','-y','-framerate','30','-i',join(folder,'%03d.png'),
      '-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-pix_fmt','yuv420p',join(out,name+'.mp4')])
    assert.equal(ffmpeg.status,0,ffmpeg.stderr?.toString())
  }

  // Explicit field tool + geometry only must make a visible cancelable preview.
  const blank=await digest()
  await draw(page,ground(ellipse(.9,0,.62,.5)));await pending()
  assert.notEqual(await digest(),blank)
  await cancel();assert.equal(await digest(),blank)
  const toolAfterFirstCancel=await page.locator('#tool').inputValue()
  await tool('field')
  // This off-centre loop includes targets 2 & 3 and excludes caster 1.
  await frame(12);await text(phrases.field)
  await draw(page,ground(ellipse(1.35,.05,1.52,.76)))
  await pending();await accept()
  const wide=await save('A-wide')
  await shot('A-wide-charge')
  assert.equal(wide.contours.layers.length,1)
  assert.equal(wide.project.skills.length,2)
  const field=wide.contours.layers[0]
  assert.equal(field.kind,'field')
  await frame(44);assert.deepEqual(await raised(),[2,3]);await shot('A-wide-lift')
  await frame(12);await tool('select')
  await draw(page,[pixel(.25,0,.35)])
  assert.equal(await page.locator('#nodes').inputValue(),field.id)
  await tool('reshape')
  const narrowStroke=ground(ellipse(.25,0,.63,.48))
  await draw(page,narrowStroke);await pending()
  await frame(44);assert.deepEqual(await raised(),[2])
  await cancel()
  assert.deepEqual(await raised(),[2,3])
  assert.deepEqual(await save('A-cancel'),wide)
  await frame(12);await draw(page,narrowStroke);await pending();await accept()
  const narrow=await save('A-narrow')
  assert.notDeepEqual(narrow.contours.layers[0].outline,field.outline)
  assert.deepEqual({...narrow.contours.layers[0],outline:field.outline},field)
  assert.deepEqual(narrow.project,wide.project)
  await shot('A-narrow-charge');await frame(44);await shot('A-narrow-lift')
  await frame(32);assert.deepEqual(await raised(),[])
  await text(phrases.shorter);await page.locator('#applyWords').click();await pending()
  assert.deepEqual(await raised(),[2])
  await accept()
  const quick=await save('A-short')
  const expected=structuredClone(narrow)
  const wait=quick.contours.layers[0].wait
  assert.ok(wait<narrow.contours.layers[0].wait)
  expected.project.skills.find(s=>s.id===field.id).release=wait
  expected.contours.layers[0].wait=wait
  assert.deepEqual(quick,expected)
  await writeFile(join(out,'A-project-only.skillproject'),JSON.stringify(quick.project,null,2))
  await shot('A-short-lift')
  await page.locator('#open').setInputFiles(join(out,'A-short.gesture.json'))
  await frame(32);assert.deepEqual(await raised(),[2])
  assert.deepEqual(await save('A-reopened'),quick)
  await movie('A-short',60)

  // Start the second skill in the same document, with the previous field as
  // a bystander. Measure its complete stored representation after each edit.
  await frame(0);await tool('field');await text(phrases.spin)
  await draw(page,ground(ellipse(-2,0,1.3,1.3)));await pending();await accept()
  const initialSword=await save('B-created')
  assert.equal(initialSword.contours.layers[1].kind,'prop')
  assert.deepEqual(initialSword.contours.layers[0],quick.contours.layers[0])
  await text(phrases.faster);await page.locator('#applyWords').click()
  const fasterByText=await page.locator('#accept').isEnabled()
  const fasterNote=await page.locator('#note').innerText()
  if(!fasterByText){
    // Record the failed phrase, then use the offered speed control for the
    // remaining requested isolation test, keeping the initial drawing intact.
    await text('')
    await page.locator('#spin').fill('3.6')
    await page.locator('#applyParams').click()
  }
  await pending();await accept()
  const tuned=await save('B-tuned'),prop=tuned.contours.layers[1]
  assert.ok(prop.spin>initialSword.contours.layers[1].spin)
  assert.equal(prop.radius,initialSword.contours.layers[1].radius)
  const f=4
  await frame(f)
  const caster=tuned.project.actors[0].pos
  const propPixels=points=>points.map(([x,z])=>{
    const a=f/30*prop.spin
    return pixel(caster.x+x*Math.cos(a)+z*Math.sin(a),1.02,caster.z-x*Math.sin(a)+z*Math.cos(a))
  })
  const original=await digest();await shot('B-before')
  await tool('select')
  await locateCanvas()
  await draw(page,propPixels(ellipse(1.15,0,.5,.22)))
  assert.equal(await page.locator('#nodes').inputValue(),prop.id)
  await tool('edge')
  const redrawTip=async()=>{
    await locateCanvas()
    await draw(page,propPixels([[1.22,-.075],[1.72,-.07],[2.10,0],[1.72,.07],[1.22,.075]]))
    await pending()
  }
  await text(phrases.sword);await redrawTip()
  const larger=await digest();assert.notEqual(original,larger)
  await shot('B-after');await cancel()
  assert.equal(await digest(),original);assert.deepEqual(await save('B-cancel'),tuned)
  await tool('edge');await redrawTip()
  assert.equal(await digest(),larger)
  await accept()
  const long=await save('B-long'),edge=long.contours.layers[1]
  const unchanged=structuredClone(long);unchanged.contours.layers[1].outline=prop.outline
  assert.deepEqual(unchanged,tuned)
  const tipX=l=>Math.max(...l.outline.map(([x])=>x))
  assert.ok(tipX(edge)>tipX(prop)+.5)
  // In a separate placement control, actor 3 is within the longer visual
  // reach but beyond radius + capsule. Actor 2 remains in interaction range.
  const runtime=await createRuntime(await readFile('public/runtime.wasm'))
  const spinContacts=[]
  for(const work of [tuned,long]){
    const moved=structuredClone(work)
    const [caster,inner,outer]=moved.project.actors
    inner.pos={...caster.pos,x:caster.pos.x+1.15}
    outer.pos={...caster.pos,x:caster.pos.x+1.95}
    const seq=compileInk(moved,runtime).find(seq=>seq.casts[0].skill.id===prop.id)
    const ids=seq.sample(seq.span).contacts.filter(c=>c.target>0).map(c=>c.target)
    assert.deepEqual(ids,[inner.id])
    spinContacts.push(ids)
  }
  await page.locator('#open').setInputFiles(join(out,'B-long.gesture.json'))
  await frame(f);assert.equal(await digest(),larger);assert.deepEqual(await save('B-reopened'),long)
  await movie('B-long',90)
  return {bundleSha256,wide:[2,3],narrow:[2],short:[2],wait:[field.wait,wait],
    speed:[initialSword.contours.layers[1].spin,prop.spin],fasterByText,fasterNote,
    radius:prop.radius,tipX:[tipX(prop),tipX(edge)],spinContactDistances:[1.15,1.95],spinContacts,
    fieldId:field.id,propId:prop.id,
    canceledAndReopened:['A','B'],penOnlyFirstPreview:true,toolAfterFirstCancel,penOnlyMatchesTextAndPen:true,
    compareFrame:f,movies:['A-short.mp4','B-long.mp4']}
}
