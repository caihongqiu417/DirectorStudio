import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright-core'
import { serve } from './serve.mjs'

const out=resolve(process.argv[2]),profile=await mkdtemp(join(out,'manual-profile-'))
process.env.TMP=process.env.TEMP=process.env.TMPDIR=out
const {server,url}=await serve()
let ctx
try{
  ctx=await chromium.launchPersistentContext(profile,{executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless:true,viewport:{width:1184,height:780},downloadsPath:out,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking']})
  const page=ctx.pages()[0]
  page.setDefaultTimeout(180000);await page.goto(url);await page.waitForFunction(()=>window.localStudy)
  await page.evaluate(()=>{window.localStudy.studio.viewport.paused=true})
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#ll-prompt').disabled)
  const act=async key=>{await page.locator('[data-action='+key+']').click();await ready()}
  const worlds=()=>page.evaluate(()=>{const s=window.localStudy.studio.session;return {head:s.world,candidate:s.preview?.world}})
  const upload=async file=>{await page.locator('input[type=file]').setInputFiles(file);await ready()}
  await upload(join(out,'gallery-lit.zaojing'))
  const {head:original}=await worlds()
  const view=await page.locator('#ll-canvas').boundingBox()
  const hit=await page.evaluate(()=>{
    const {studio,targetRect}=window.localStudy,r=targetRect('figure')
    for(let y=.12;y<=.88;y+=.12)for(let x=.28;x<=.72;x+=.11){
      const uv=[r.left+(r.right-r.left)*x,r.top+(r.bottom-r.top)*y]
      if(studio.viewport.pick(uv)?.id==='figure')return uv
    }
    throw Error('当前保存机位没有可点选的石像像素')
  })
  await page.mouse.click(view.x+view.width*hit[0],view.y+view.height*hit[1])
  assert.match(await page.locator('#ll-selection').textContent(),/石像/)
  await page.getByText('编辑灯具',{exact:true}).click()
  const stand=original.nodes.find(n=>n.body.kind==='light'&&JSON.parse(n.note).kind==='stand')
  if(stand)await page.locator('#ll-lamps').selectOption(stand.id)
  const id=await page.locator('#ll-lamps').inputValue()
  const old=original.nodes.find(n=>n.id===id)
  const next={...old,position:[old.position[0]+.06,...old.position.slice(1)],rotation:[old.rotation[0],old.rotation[1]+3,old.rotation[2]],
    body:{...old.body,cone:old.body.cone+3,power:old.body.power*.82,color:'#d7efff',distance:old.body.distance+.4}}
  async function adjust(){
    for(const k of ['cone','power','color','distance'])await page.locator('#ll-'+k).fill(String(next.body[k]))
    await page.locator('#ll-p0').fill(String(next.position[0]))
    await page.locator('#ll-r1').fill(String(next.rotation[1]))
    await act('fixture')
    const states=await worlds()
    assert.deepEqual(states.head,original)
    assert.ok(states.candidate,await page.locator('#ll-status').innerText())
    assert.deepEqual(states.candidate.nodes.find(n=>n.id===id),next)
  }
  await adjust();await page.screenshot({path:join(out,'manual-preview.png')});await act('discard')
  assert.deepEqual((await worlds()).head,original)
  await adjust();await act('approve')
  const changed=(await worlds()).head
  assert.deepEqual(changed.nodes.filter(n=>n.id!==id),original.nodes.filter(n=>n.id!==id))
  const download=page.waitForEvent('download');await act('save')
  const output=join(out,'gallery-manual.zaojing');await (await download).saveAs(output)
  const saved=JSON.parse(Buffer.from(unzipSync(await readFile(output))['world.json']).toString())
  assert.deepEqual(saved,changed)
  await upload(output);assert.deepEqual((await worlds()).head,changed)
  await writeFile(join(out,'manual-edit.json'),JSON.stringify({pickedUV:hit,id,before:old,after:next,reopened:true},null,2))
}finally{await ctx?.close();server.close();server.closeAllConnections()}
