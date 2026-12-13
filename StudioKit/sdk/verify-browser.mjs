import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'

/** Bundle from the independently installed client. Only the verification tools
 * themselves come from the checkout. These renderer imports require a DOM. */
export async function verifyBrowser(client,entries) {
  const require=createRequire(new URL('../../MapStudio/package.json',import.meta.url))
  const esbuild=require('esbuild')
  const {chromium}=require('playwright-core')
  const bundle=await esbuild.build({
    stdin:{resolveDir:client,contents:
      entries.map((path,n)=>'import * as m'+n+' from '+JSON.stringify(path)).join('\n')+
      '\nglobalThis.results = [typeof m0.AssemblyView, typeof m1.gather]'},
    platform:'browser',format:'iife',target:'es2022',bundle:true,write:false
  })
  const options=process.env.STUDIO_BROWSER ? {executablePath:process.env.STUDIO_BROWSER} : {channel:'chrome'}
  const browser=await chromium.launch({headless:true,...options})
  try {
    const page=await browser.newPage()
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    assert.deepEqual(await page.evaluate(()=>globalThis.results),['function','function'])
    console.log(entries.length+' browser renderer entries loaded')
    const base=join(client,'node_modules/@director-studio/sdk')
    await page.route('https://sdk.test/**',route=>{
      const path=new URL(route.request().url()).pathname
      if(path==='/play-runtime.js'||path==='/runtime.wasm')
        return route.fulfill({path:join(base,path.slice(1)),contentType:path.endsWith('.js')?'text/javascript':'application/wasm'})
      if(path==='/')return route.fulfill({body:'<!doctype html><title>SDK</title>',contentType:'text/html'})
      return route.abort()
    })
    await page.goto('https://sdk.test/')
    const frame=await page.evaluate(async()=>{
      const {createPlayRuntime}=await import('/play-runtime.js')
      const sim=await createPlayRuntime()
      let player={x:0,y:0,z:0},targets=[{id:sim.cast[1].id,x:3,y:0,z:0}],hit=false
      for(let i=0;i<150;i++){
        const next=sim.step(1/60,{player,targets,direction:{x:1,z:0},cast:i===0?sim.skills[0].id:undefined})
        player=next.player
        targets=next.targets
        hit ||= next.hits.length>0
      }
      sim.dispose()
      return {hit,distance:targets[0].x}
    })
    assert.ok(frame.hit&&frame.distance>3)
    console.log('Browser ESM loaded both WASM runtimes and moved a target',frame)
  } finally {await browser.close()}
}
