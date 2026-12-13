import {run,output} from './browser.mjs'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
await run('tests/lookdev/stage.ts',640,360,async page=>{
  const list=await page.evaluate(()=>window.lab.scenes)
  for(const scene of list){
    const start=Date.now()
    const sky=scene.id==='yard'?'sunset':'clear'
    const p=await page.evaluate(([id,sky])=>window.lab.preview(id,sky),[scene.id,sky])
    console.log('preview',scene.id,p.sky,Date.now()-start)
    await page.evaluate(id=>window.lab.confirm(id),p.id)
    for(const [name,view] of Object.entries({front:scene.view,...scene.extra})){
      for(const mode of ['old','all']){
        const {ms,png}=await page.evaluate(({mode,view})=>({ms:window.lab.pose(view,1.25,mode),png:window.lab.png()}),{mode,view})
        console.log(scene.id,name,mode,ms)
        await writeFile(join(output,[scene.id,name,mode].join('-')+'.png'),Buffer.from(png,'base64'))
      }
    }
  }
})
