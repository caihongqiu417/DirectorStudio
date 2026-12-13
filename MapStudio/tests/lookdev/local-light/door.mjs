import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { serve } from './serve.mjs'

/** Look out through the open loading door in the archived supplier project.
 * Keep this shot outside the saved World. Never add a QA camera to a player's work. */
const out=resolve(process.argv[2]),profile=await mkdtemp(join(out,'opening-profile-'))
process.env.TMP=process.env.TEMP=process.env.TMPDIR=out
const {server,url}=await serve()
let ctx
try{
  ctx=await chromium.launchPersistentContext(profile,{executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless:true,viewport:{width:1184,height:780},args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking']})
  const page=ctx.pages()[0]
  page.setDefaultTimeout(180000)
  await page.goto(url);await page.waitForFunction(()=>window.localStudy)
  await page.evaluate(()=>{window.localStudy.studio.viewport.paused=true})
  const views=[]
  for(const [project,suffix] of [['dock-input','before'],['dock-lit','after']]){
    await page.locator('input[type=file]').setInputFiles(join(out,project+'.zaojing'))
    await page.waitForFunction(()=>!document.querySelector('#ll-prompt').disabled)
    const result=await page.evaluate(()=>{
      const {studio,picture}=window.localStudy,v=studio.viewport
      const entry=v.active.parts.find(p=>p.node.body.kind==='building'&&p.node.body.frame==='portal')
      const loc=(x,y,z)=>entry.root.localToWorld(entry.root.position.clone().set(x,y,z)).toArray()
      v.look({eye:loc(.35,2.12,-1.55),target:loc(-.7,1.85,5.8),aspect:v.view().aspect,fov:55})
      v.draw()
      const target=studio.session.world.nodes.find(n=>n.name==='收发台').id
      return picture(target)
    })
    views.push(result.view)
    for(const [k,s] of [['beauty',''],['mask','-mask']]){
      await writeFile(join(out,'dock-3-'+suffix+s+'.png'),Buffer.from(result[k].split(',')[1],'base64'))
    }
  }
  assert.ok(views[0].eye.every((n,i)=>Math.abs(n-views[1].eye[i])<1e-8))
  await writeFile(join(out,'door-camera.json'),JSON.stringify(views[0],null,2))
}finally{await ctx?.close();server.close();server.closeAllConnections()}
