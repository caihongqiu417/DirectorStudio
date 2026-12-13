import {session} from './browser.mjs'
import {review} from './run.mjs'
import {join} from 'node:path'
import {mkdir,writeFile} from 'node:fs/promises'
import {performance} from 'node:perf_hooks'
const frames=join(review,'transport')
const rate=24
await mkdir(frames,{recursive:true})
await session(async({page,picture,errors})=>{
  const load=async name=>{
    await page.setInputFiles('#file',join(review,name+'.zaojing'))
    await page.waitForSelector('#accept:visible',{timeout:25000})
    await page.click('#accept')
  }
  await load('scene')
  const data=await page.evaluate(async()=>{
    const e=window.editor(),stage=window.stage,line=window.summary().routes[0]
    const w=e.session.world
    window.line=line
    await stage.show(w,e.media,w.cameras[0].view,2048)
    const gl=stage.gl.getContext()
    return {renderer:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
      title:w.title,camera:w.cameras[0],nodes:w.nodes.length,expanded:stage.active.site.objects.length,
      length:line.length,time:(line.length+window.rules.spacing*5)/window.rules.speed}
  })
  console.log('scene',data)
  await picture('cover')
  const shoot=async(index,name,clay=false)=>{
    await page.evaluate(([i,block])=>window.stage.shoot(window.views[i].view,block),[index,clay])
    await picture(name)
    console.log('shot',name)
  }
  await shoot(1,'reverse');await shoot(2,'incline');await shoot(3,'dispatch');await shoot(4,'receive')
  await shoot(0,'white',true)
  if(process.argv.includes('--still'))return
  await page.evaluate(async()=>{
    const e=window.editor()
    await window.stage.show(e.session.world,e.media,window.views[0].view,1280,true)
  })
  const start=performance.now(),log=[],count=Math.ceil(data.time*rate)+15
  for(let i=0;i<count;i++){
    const result=await page.evaluate(t=>{
      const state=window.stage.frame(window.line,window.rules,t,6)
      return {...state,bytes:window.stage.gl.domElement.toDataURL('image/jpeg',.934).split(',')[1]}
    },i/rate)
    const {bytes,...state}=result
    log.push({frame:i,t:i/rate,...state})
    await writeFile(join(frames,String(i).padStart(4,'0')+'.jpg'),Buffer.from(bytes,'base64'))
    if(i%48===0)console.log('frame',i,result.delivered)
  }
  const seconds=(performance.now()-start)/1000
  await writeFile(join(review,'transport.json'),JSON.stringify({...data,rate,count,seconds,errors,log},null,2))
  await load('before')
  await page.evaluate(async()=>{
    const e=window.editor()
    await window.stage.show(e.session.world,e.media,window.views[0].view,2048)
  })
  await picture('original')
  console.log(count,seconds,errors)
})
