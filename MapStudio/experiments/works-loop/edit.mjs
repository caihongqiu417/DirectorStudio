import {session} from './browser.mjs'
import {review} from './run.mjs'
import {join} from 'node:path'
import {writeFile,mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
await session(async({page,shot,errors,picture})=>{
  page.setDefaultTimeout(90000)
  const log=[],store=join(review,'ui')
  await mkdir(store,{recursive:true})
  const cdp=await page.context().newCDPSession(page),frames=[]
  let writes=[]
  cdp.on('Page.screencastFrame',event=>{
    const file=String(frames.length).padStart(5,'0')+'.jpg'
    frames.push({file,time:event.metadata.timestamp})
    writes.push(writeFile(join(store,file),Buffer.from(event.data,'base64')))
    void cdp.send('Page.screencastFrameAck',{sessionId:event.sessionId})
  })
  const pause=ms=>page.waitForTimeout(ms)
  const press=async(id,t=450)=>{await page.click('#'+id,{timeout:20000});await pause(t)}
  const note=async name=>{
    const x=await page.evaluate(()=>{
      const s=window.editor().session
      return {text:document.querySelector('#msg').textContent,rev:s.revision,nodes:s.world.nodes.length,diff:s.preview?.diff,graph:window.editor().data().graph}
    });console.log(name,x.text,x.rev,x.nodes);log.push({name,...x})
    await shot(name)
  }
  const save=async name=>{
    const [d]=await Promise.all([page.waitForEvent('download',{timeout:20000}),press('save')])
    const failure=await d.failure(),file=join(review,name+'.zaojing')
    console.log('download',d.suggestedFilename(),failure)
    if(failure)await writeFile(file,Buffer.from(await page.evaluate(()=>window.receipt),'base64'))
    else await d.saveAs(file)
  }
  const at=async(x,z)=>page.evaluate(([x,z])=>{
    const p=new DOMPoint(560+x*20,315+z*20).matrixTransform(document.querySelector('#ink').getScreenCTM())
    return [p.x,p.y]
  },[x,z])
  const place=async(i,x,z)=>{await press('add'+i,670);await page.mouse.click(...await at(x,z));await pause(470)}
  const drag=async(a,b)=>{
    await page.mouse.move(...await at(...a));await page.mouse.down()
    const start=await at(...a),end=await at(...b)
    for(let i=1;i<=27;i++){
      await page.mouse.move(start[0]+(end[0]-start[0])*i/27,start[1]+(end[1]-start[1])*i/27)
      await pause(36)
    }
    await pause(250);await page.mouse.up();await pause(610)
  }
  const accept=async()=>press('accept',550)
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:91,everyNthFrame:1})
  await note('00-blank');await pause(800);await press('terrain',740);await accept()
  await note('01-yard')
  await place(0,-16,6);await note('02-place');await accept()
  await place(1,15,-7);await note('03-receive');await accept()
  await drag([-12,6],[11,-7]);await note('04-line');await press('compare');await press('compare');await accept()
  await save('before')
  await drag([-.5,-.5],[-2,-.5]);await note('05-shift');await press('compare');await note('06-before');await press('compare');await accept()
  await note('07-after');await save('scene')
  await pause(700)
  await cdp.send('Page.stopScreencast');await Promise.all(writes)
  await writeFile(join(store,'timing.json'),JSON.stringify(frames))
  await press('undo');await accept();await note('08-undo')
  await press('redo');await accept();await note('09-redo')
  await press('cut');await note('10-cut');await press('discard')
  await save('kept')
  assert.equal(log.at(-2).graph.links[0].via[0][0],-2)
  assert.equal(log.at(-3).graph.links[0].via[0][0],-.5)
  await page.setInputFiles('#file',join(review,'scene.zaojing'));await pause(700)
  await note('11-open');await accept()
  await press('start',300)
  await page.waitForFunction(()=>document.querySelector('#meter').textContent.includes('带速'),null,{timeout:80000})
  await pause(3450);await note('12-moving')
  await page.waitForFunction(()=>document.querySelector('#meter').textContent.includes('送达 6'),null,{timeout:35000})
  await note('13-delivery')
  const trial=await page.textContent('#meter')
  assert.match(trial,/送达 6 \/ 6/)
  await page.setInputFiles('#file',join(review,'before.zaojing'))
  await page.waitForSelector('#accept:visible')
  await accept()
  await page.evaluate(async()=>{
    const e=window.editor()
    await window.stage.show(e.session.world,e.media,window.views[0].view,2048)
  })
  await picture('original')
  const output={log,errors,frames:frames.length,seconds:frames.at(-1).time-frames[0].time,trial}
  await writeFile(join(review,'edit-log.json'),JSON.stringify(output,null,2))
  console.log(errors,output.trial,output.frames)
})
