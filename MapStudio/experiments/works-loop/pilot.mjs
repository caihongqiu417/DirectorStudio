import {session} from './browser.mjs'
await session(async({page,picture})=>{
  await page.evaluate(()=>window.pilot())
  await picture('pilot2')
  for(const [index,name] of [[1,'back'],[2,'belt'],[5,'other'],[3,'dispatch'],[4,'receive']]){
    await page.evaluate(i=>window.stage.shoot(window.views[i].view),index)
    await picture('pilot2-'+name)
  }
})
