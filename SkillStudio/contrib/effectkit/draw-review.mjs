import {serve} from './server.mjs'
import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
const out=join(homedir(),'Documents','SkillStudioDev','contrib','effectkit','ink')
await mkdir(out,{recursive:true})
const server=await serve()
const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1260,height:980}})
  const errors=[]
  page.on('pageerror',e=>{console.log(e);errors.push(e.message)})
  await page.goto('http://127.0.0.1:49334/draw')
  const $=s=>page.locator('#'+s)
  const click=s=>$(s).click()
  await page.waitForSelector('[data-ready="yes"]')
  const state=async()=>JSON.parse(await $('ink').getAttribute('data-report'))
  const box=await $('ink').boundingBox(),summary=[]
  const stroke=async(mode,points,text='',height=0)=>{
    await $('mode').selectOption(mode)
    await $('text').fill(text)
    const l=Math.hypot(5.22,8)
    const mouse=([x,z])=>page.mouse.move(box.x+box.width*(.5+x/8),box.y+box.height*(.5+(5.22*z-8*(height-.78))/l/4.5))
    await mouse(points[0]);await page.mouse.down()
    for(const p of points.slice(1))await mouse(p)
    await page.mouse.up()
    const r=await state()
    console.log(await $('status').textContent(),r.skill?.area,r.targets,r.skill?.spin,r.skill?.propScale)
    return r
  }
  const circle=(x,z,r)=>Array.from({length:49},(_,i)=>[x+r*Math.cos(i*Math.PI/24),z+r*Math.sin(i*Math.PI/24)])
  const seek=async n=>page.evaluate(n=>{
    const tick=document.getElementById('tick');tick.value=n;tick.dispatchEvent(new Event('input'))
    return JSON.parse(document.getElementById('ink').dataset.report)
  },n)
  async function save(name){
    for(const [id,ext] of [['save','ink.json'],['project','skillproject']]){
      const dl=page.waitForEvent('download')
      await click(id);await (await dl).saveAs(join(out,name+'.'+ext))
    }
    await page.screenshot({path:join(out,name+'.png')})
  }
  const movie=async (name,view='front',show=true)=>{
    await $('view').selectOption(view);await $('show').setChecked(show)
    const dir=join(out,name);await mkdir(dir,{recursive:true})
    const frames=[]
    for(let n=0;n<=90;n++){
      const r=await seek(n)
      frames.push({n,lifts:r.lifts,selected:r.selected,targets:r.targets,commands:r.commands})
      const img=await page.evaluate(()=>document.getElementById('scene').toDataURL().split(',')[1])
      await writeFile(join(dir,String(n).padStart(3,'0')+'.png'),Buffer.from(img,'base64'))
    }
    const enc=spawnSync('ffmpeg',['-loglevel','error','-y','-framerate','30','-i',join(dir,'%03d.png'),'-threads','3','-pix_fmt','yuv420p','-crf','15',dir+'.mp4'])
    assert.equal(enc.status,0,enc.stderr.toString())
    await writeFile(dir+'.json',JSON.stringify(frames))
    const result={name,targets:frames[0].targets,peak:[0,1,2].map(i=>Math.max(...frames.map(f=>f.lifts[i]))),
      lift:frames.find(f=>f.lifts[1]>0)?.n,first:frames.find(f=>f.commands.includes('outline:0:0'))?.n,
      lightEnds:frames.find(f=>!f.commands.includes('light:0:0'))?.n}
    console.log(result)
    summary.push(result)
    await $('view').selectOption('front');await $('show').check()
    return result
  }
  const reopen=async name=>{
    const prev=await seek(25)
    await click('new');await click('ok')
    await $('open').setInputFiles(join(out,name+'.ink.json'))
    await page.waitForFunction(()=>document.getElementById('status').textContent.includes('重开'))
    await click('ok')
    const next=await seek(25)
    assert.deepEqual(next.skill,prev.skill);assert.deepEqual(next.ink,prev.ink)
    assert.deepEqual(next.outline,prev.outline);assert.deepEqual(next.targets,prev.targets)
  }
  const wide=await stroke('auto',circle(.8,0,1.83),'蓄力的时候就亮这块，蓄完让里面的人飞一点')
  assert.deepEqual(wide.targets,[2,3]);assert.ok(Math.abs(wide.skill.area-1.83)<.02)
  await page.screenshot({path:join(out,'A-edit.png')})
  const each=async (name,targets,release)=>{
    const result=await movie(name)
    assert.deepEqual(result.targets,targets)
    assert.equal(result.lightEnds,Math.round(release*30))
    assert.equal(result.lift,Math.floor(release*30)+1)
    assert.ok(result.peak[1]>.45)
    if(targets.length===1)assert.equal(result.peak[2],0)
  }
  await movie('A-off','front',false)
  await each('A-wide',[2,3],1.5)
  await seek(12)
  const small=await stroke('auto',circle(.8,0,.61))
  assert.deepEqual(small.targets,[2])
  await each('A-small',[2],1.5)
  await seek(12)
  await $('text').fill('蓄力太久了');await click('try')
  const short=await state()
  assert.deepEqual(short.skill,{...small.skill,release:1.05});assert.deepEqual(short.ink,small.ink)
  await click('ok');await save('A');await reopen('A')
  await each('A-short',[2],1.05)
  await movie('A-back','back')
  await click('new');await click('ok')
  const orbit=await stroke('auto',circle(-1.55,0,.78),'我想这么转')
  assert.ok(orbit.outline.length>0)
  await $('text').fill('转快一点');await click('try')
  await click('ok')
  const speed=await state()
  assert.equal(speed.skill.spin,1.5)
  await movie('B-off','front',false)
  await movie('B-spin')
  const edit=async()=>{
    const {outline}=await seek(25)
    const avg=k=>outline.reduce((t,q)=>t+q[k],0)/outline.length
    const selected=await stroke('select',circle(avg('x'),avg('z'),.69),'',1.12)
    assert.equal(selected.selected,'outline')
    const drawn=await stroke('redraw',[[-1.5,0],[-1.18,-.05],[-1.05,-.23],[-.95,-.11],[-.32,-.17],[.02,0],[-.3,.17],[-.95,.11],[-1.05,.23],[-1.18,.05],[-1.5,0]],'这把再大点',1.12)
    assert.ok(drawn.skill.propScale>1.48&&drawn.skill.propScale<1.58)
    assert.deepEqual(drawn.skill,{...speed.skill,propScale:drawn.skill.propScale})
    assert.deepEqual(drawn.ink,{...speed.ink,profile:drawn.ink.profile})
  }
  await edit()
  await click('compare');assert.deepEqual((await state()).outline,speed.outline)
  await click('compare');await click('cancel')
  assert.deepEqual((await state()).outline,speed.outline)
  await edit()
  await click('ok');await save('B');await reopen('B')
  await movie('B-large');await movie('B-back','back')
  await seek(25);await click('pick')
  const drawn=await stroke('redraw',[[-1.4,0],[-.6,-.1],[.35,.1]],'',1.12)
  assert.ok(drawn.skill.propScale>1.7)
  await click('cancel')
  const png=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=140;c.height=60
    const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,140,60)
    ctx.fillStyle='black';ctx.beginPath();ctx.moveTo(12,28);ctx.lineTo(72,10);ctx.lineTo(130,30);ctx.lineTo(50,46);ctx.fill()
    return c.toDataURL().split(',')[1]
  })
  await writeFile(join(out,'sketch.png'),Buffer.from(png,'base64'))
  await click('new');await click('ok')
  await $('image').setInputFiles(join(out,'sketch.png'))
  await page.waitForFunction(()=>document.getElementById('status').textContent.includes('光片轮廓'))
  assert.ok((await state()).ink.profile.length>60)
  await page.screenshot({path:join(out,'sketch-preview.png')})
  assert.deepEqual(errors,[])
  await page.close()
  const player=await browser.newPage({viewport:{width:360,height:220}})
  for(const item of summary){
    const url='data:video/mp4;base64,'+await readFile(join(out,item.name+'.mp4'),'base64')
    item.playback=await player.evaluate(async url=>{
      const v=document.createElement('video');v.width=320;v.muted=true;v.playbackRate=1
      document.body.replaceChildren(v)
      const ended=new Promise((r,j)=>{v.onended=r;v.onerror=()=>j('decode')})
      v.src=url
      if(v.readyState<4)await Promise.race([ended,new Promise(ok=>v.oncanplaythrough=ok)])
      await v.play();const start=performance.now();await ended
      const {totalVideoFrames,droppedVideoFrames}=v.getVideoPlaybackQuality()
      return {elapsed:(performance.now()-start)/1000,totalVideoFrames,droppedVideoFrames}
    },url)
    assert.equal(item.playback.totalVideoFrames,91)
  }
  await writeFile(join(out,'review.json'),JSON.stringify(summary,null,2))
  console.log('OK',summary.length,'movies, dropped',summary.reduce((a,v)=>a+v.playback.droppedVideoFrames,0))
}finally{await browser.close();server.closeAllConnections();server.close()}
