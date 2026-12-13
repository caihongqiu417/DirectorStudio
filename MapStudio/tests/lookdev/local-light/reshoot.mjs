import assert from 'node:assert/strict'
import { copyFile, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright-core'
import { serve } from './serve.mjs'

const base=resolve(process.argv[2]??join(homedir(),'Documents','ZaojingReview','LocalLighting-20261212','take-9G7Xcq'))
const root=join(homedir(),'Documents','ZaojingReview','LocalLighting-20261212')
const out=await mkdtemp(join(root,'sightlines-'))
console.log('比较目录',out)
process.env.TMP=process.env.TEMP=process.env.TMPDIR=out
const source=join(out,'gallery-before.zaojing')
await copyFile(join(base,'gallery-before.zaojing'),source)
const previous=join(out,'previous.zaojing')
await copyFile(join(base,'gallery-lit.zaojing'),previous)
const decoded=async path=>JSON.parse(Buffer.from(unzipSync(await readFile(path))['world.json']))
const world=await decoded(source),cameras=world.cameras.map(c=>c.view)
const opposite={eye:[-2.51,1.93,3.75],target:[0,1.48,-.25],aspect:cameras[0].aspect,fov:cameras[0].fov}
const oldImageReport=JSON.parse(await readFile(join(base,'pixel-report.json')))
const result={original:base,output:out,requestedText:'把刷过的位置调亮，偏暖',plans:[],views:[...cameras,opposite]}
const errors=[]
const {server,url}=await serve()
let ctx
try{
  ctx=await chromium.launchPersistentContext(join(out,'profile'),{
    headless:true,executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    viewport:{width:1184,height:780},downloadsPath:out,deviceScaleFactor:1,
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking']})
  const page=ctx.pages()[0]
  page.setDefaultTimeout(180000);page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.goto(url);await page.waitForFunction(()=>window.localStudy)
  const device=await page.evaluate(()=>{
    const v=window.localStudy.studio.viewport
    v.paused=true
    const gl=v.gl.getContext()
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  })
  assert.match(device,/SwiftShader/i);result.renderer=device
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#ll-prompt').disabled)
  const act=async key=>{await page.locator('[data-action='+key+']').click();await ready()}
  const load=async file=>{await page.locator('input[type=file]').setInputFiles(file);await ready()}
  const shot=async view=>{await page.evaluate(view=>{const v=window.localStudy.studio.viewport;v.look(view);v.draw()},view)}
  async function picture(stem,view){
    await shot(view)
    const f=await page.evaluate(()=>window.localStudy.picture('figure'))
    for(const [key,suffix] of [['beauty',''],['mask','-mask']])
      await writeFile(join(out,stem+suffix+'.png'),Buffer.from(f[key].split(',')[1],'base64'))
  }
  for(const [scenario,start] of [['gallery',cameras[0]],['opposite',opposite]]){
    await load(source);await shot(start)
    await page.locator('#ll-provider').selectOption('local')
    await page.locator('#ll-mode').selectOption('brush')
    await page.locator('#ll-radius').fill('22')
    const rect=await page.evaluate(()=>window.localStudy.targetRect('figure')),box=await page.locator('#ll-canvas').boundingBox()
    const points=[[.5,.36],[.56,.48],[.48,.58]].map(([x,y])=>[box.x+box.width*(rect.left+(rect.right-rect.left)*x),
      box.y+box.height*(rect.top+(rect.bottom-rect.top)*y)])
    await page.mouse.move(...points[0]);await page.mouse.down()
    for(const [x,y] of points.slice(1))await page.mouse.move(x,y,{steps:5})
    await page.mouse.up()
    await page.locator('#ll-prompt').fill(result.requestedText)
    await page.screenshot({path:join(out,scenario+'-brush.png')})
    const startMs=performance.now();await act('plan')
    const detail={scenario,rect,points,elapsedSeconds:(performance.now()-startMs)/1000,
      feedback:await page.locator('#ll-metrics').innerText(),status:await page.locator('#ll-status').innerText()}
    console.log(detail.status,detail.feedback)
    const staged=await page.evaluate(()=>window.localStudy.studio.session.preview?.world)
    result.plans.push({...detail,staged:!!staged})
    // A refused candidate is evidence. Never approve a no-op or silently
    // change the input in order to obtain a nicer comparison.
    if(!staged)continue
    assert.deepEqual(staged.nodes.filter(n=>n.body.kind!=='light'),world.nodes)
    assert.deepEqual({...staged,nodes:world.nodes},world)
    for(const [i,v] of [...cameras,opposite].entries()){
      await act('before');await picture(scenario+'-'+i+'-before',v)
      await act('after');await picture(scenario+'-'+i+'-after',v)
    }
    await act('approve')
    const download=page.waitForEvent('download');await act('save')
    const file=join(out,scenario+'-lit.zaojing')
    await (await download).saveAs(file);assert.deepEqual(await decoded(file),staged)
    await load(file);assert.deepEqual(await page.evaluate(()=>window.localStudy.studio.session.world),staged)
    result.plans.at(-1).lamps=staged.nodes.filter(n=>n.body.kind==='light')
  }
  execFileSync('python',[fileURLToPath(new URL('image-review.py',import.meta.url)),out,'--pixels-only'],{stdio:'inherit',windowsHide:true})
  result.oldPixels=oldImageReport.filter(row=>row.shot.startsWith('gallery-'))
  result.newPixels=JSON.parse(await readFile(join(out,'pixel-report.json')))
  assert.deepEqual(errors,[])
}finally{
  await writeFile(join(out,'sightline-comparison.json'),JSON.stringify({...result,errors},null,2))
  await ctx?.close();server.close();server.closeAllConnections()
}
