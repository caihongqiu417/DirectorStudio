import {chromium} from 'playwright-core'
import {join} from 'node:path'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {unzipSync,zipSync,strToU8} from 'fflate'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

const base=join(process.env.USERPROFILE,'Documents','ZaojingReview','SurfacePlay-1213')
const suite=process.argv[2]??'author'
const out=join(base,suite)
await mkdir(join(out,'frames'),{recursive:true})
Object.assign(process.env,{TEMP:base,TMP:base})
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking','--no-first-run']})
const page=await browser.newPage({viewport:{width:1380,height:860},deviceScaleFactor:1,acceptDownloads:true})
const errors=[],events=[],frames=[],writing=[]
page.setDefaultTimeout(120000)
page.on('pageerror',e=>{errors.push(e.stack);console.log(e.stack)})
page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.log('ERROR',m.text().slice(0,1000))}})
page.on('requestfailed',r=>console.log(r.url().slice(0,200),r.failure()?.errorText))
const cdp=await page.context().newCDPSession(page)
cdp.on('Page.screencastFrame',e=>{
 const file='frames/'+String(frames.length).padStart(5,'0')+'.jpg'
 frames.push({file,t:e.metadata.timestamp})
 writing.push(writeFile(join(out,file),Buffer.from(e.data,'base64')))
 void cdp.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{})
})
const ready=()=>page.locator('body[data-ready=true]').waitFor()
const click=async id=>{await page.locator('#'+id).click();await ready()}
const brush=async (tool,w,hard,opacity,color)=>{
 await page.locator('[data-tool='+tool+']').click()
 for(const [id,value] of Object.entries({width:w,hardness:hard,opacity,color}))if(value!=null)
   await page.locator('#'+id).evaluate((o,v)=>{o.value=v;o.dispatchEvent(new Event('input'))},value)
}
const note=()=>page.locator('#note').innerText()
const settle=async()=>{await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(0)))))}
const shot=async name=>{
 await settle()
 const bytes=Buffer.from((await page.locator('#view').evaluate(c=>c.toDataURL('image/png'))).split(',')[1],'base64')
 const hash=createHash('sha256').update(bytes).digest('hex')
 await writeFile(join(out,name+'.png'),bytes)
 await page.screenshot({path:join(out,name+'.jpg'),quality:95})
 const message=await note()
 events.push({name,hash,ms:Date.now(),message,count:await page.locator('#count').innerText()})
 console.log(name,hash.slice(0,8),message,new Date().toISOString())
 return hash
}
const stroke=async (points,steps=4,locked=false)=>{
 const before=parseInt(await page.locator('#count').innerText())
 const [start,...rest]=points
 await page.mouse.move(...start)
 const t=Date.now()
 await page.mouse.down()
 for(const [x,y] of rest)await page.mouse.move(x,y,{steps})
 await page.mouse.up()
 await settle()
 const after=parseInt(await page.locator('#count').innerText())
 events.push({points,steps,elapsed:Date.now()-t,before,after,note:await note()})
 console.log('stroke',before,after,await note(),Date.now()-t)
 assert.equal(after,before+(locked?0:1))
}
const save=async(file,btn='save')=>{
 const [dl]=await Promise.all([page.waitForEvent('download'),click(btn)])
 const path=join(out,file);await dl.saveAs(path)
 console.log(file,await note())
 return path
}
const open=async path=>{
 await page.locator('#file').setInputFiles(path)
 await page.locator('body[data-ready=true][data-pending=true]').waitFor()
 await click('ok')
}
const entries=async(file)=>unzipSync(await readFile(file))
const json=(files,key='world.json')=>JSON.parse(new TextDecoder().decode(files[key]))
const index='surface-play/index.json'
const stats=async()=>{
 await Promise.all(writing)
 await writeFile(join(out,'events.json'),JSON.stringify({errors,events,frames},null,2))
 await writeFile(join(out,'frames.txt'),frames.map(({t,file},i)=>"file '"+file+"'\nduration "+(frames[i+1]?Math.max(.001,frames[i+1].t-t):1)).join('\n')+'\n')
}
try{
 await page.goto('http://127.0.0.1:48234/')
 await ready()
 const device=await page.locator('#view').evaluate(c=>{const gl=c.getContext('webgl2');return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)})
 console.log(device);events.push({device})
 assert.match(device,/SwiftShader/)
 await cdp.send('Page.startScreencast',{format:'jpeg',quality:90,everyNthFrame:1})
 if(suite.startsWith('author')){
   await shot('00-empty')
   await click('house');await shot('01-draft');await click('ok')
   const front=await shot('02-front')
   await click('back');const back=await shot('03-back')
   await click('top');const top=await shot('04-top')
   await brush('dye',105,74,91,'#12544e')
   await stroke([[307,544],[771,544]],7)
   await shot('05-color')
   const draft=await entries(await save('preview-save.zaojing'))
   assert.equal(draft[index],undefined)
   await brush('trim',62,89,100,'#ffce64')
   await stroke([[299,544],[780,544]],8)
   const border=await shot('06-border')
   assert.notEqual(top,border)
   await click('compare');assert.equal(await shot('07-original'),top)
   await click('compare');await click('ok');assert.equal(await shot('08-approved'),border)
   await click('back');assert.equal(await shot('09-back'),back)
   await click('front');assert.notEqual(await shot('10-face'),front)
   await brush('age',135,22,95,'#493321')
   await stroke([[439,729],[496,705],[539,715],[581,701],[650,722]],2)
   await shot('11-wear');await click('ok')
   await click('top')
   const before=await shot('12-before')
   await brush('erase',72,100,100)
   await stroke([[545,491],[545,601]],3)
   const erased=await shot('13-erase')
   assert.notEqual(erased,before)
   await click('ok');await click('undo');assert.equal(await shot('14-undo'),before)
   await click('cancel');assert.equal(await shot('15-kept'),erased)
   await click('undo');await click('ok')
   await click('redo');assert.equal(await shot('16-redo'),erased);await click('cancel')
   const saved=await save('roof.zaojing')
   const files=await entries(saved)
   assert.deepEqual(json(files),json(draft))
   assert.equal(json(files,index).cursor,3)
   assert.equal(json(files,index).strokes.length,4)
   await open(saved)
   await click('top')
   assert.equal(await shot('17-reopen'),before)
   await click('redo');assert.equal(await shot('18-reopen-redo'),erased);await click('cancel')
   await save('roof.glb','export')
   await shot('19-export')
   await click('front')
   await page.mouse.move(539,451);await page.mouse.down({button:'right'})
   await page.mouse.move(433,494,{steps:5});await page.mouse.up({button:'right'})
   await shot('20-angle')
 }else if(suite.startsWith('cross')){
   const {blank,nodeSchema}=await import('../../sdk/model.ts')
   const {readWorld}=await import('../../sdk/session.ts')
   const fixture=async(name,w,files={})=>{
     const path=join(out,name+'.zaojing')
     await writeFile(path,zipSync({...files,'world.json':strToU8(JSON.stringify(readWorld(w)))}))
     return path
   }
   for(const s of [.55,1.85]){
     const sign=s<1?1:-1,yaw=sign*28,rad=yaw*Math.PI/180,x=sign*.6,z=.6
     const world=blank('堤岸标记',347,'paint_scale_'+sign)
     world.terrain.ground='sand';world.sky.hour=14
     const wall=nodeSchema.parse({id:'solid',name:'混凝土墙',body:{kind:'shape',surface:'concrete',width:7.5,depth:.1,height:3},
       scale:[s,s,s],rotation:[0,yaw,0],position:[-sign*2,0,1]})
     const post=nodeSchema.parse({id:'screen',name:'前方立柱',body:{kind:'shape',surface:'rust',width:.5,depth:.32,height:3.3},
       scale:[s,s,s],rotation:[0,yaw,0],locked:true,position:[wall.position[0]+s*(x*Math.cos(rad)+z*Math.sin(rad)),0,1+s*(z*Math.cos(rad)-x*Math.sin(rad))]})
     world.nodes=[wall,post]
     const input=await fixture(s+'-base',world)
     await open(input)
     await shot(s+'-front');await click('back');const back=await shot(s+'-back')
     await click('front')
     await brush('dye',Math.round(95*s),92,100,'#0d5361')
     await stroke([[320,460],[760,460]],1)
     await shot(s+'-stroke')
     await brush('trim',Math.round(51*s),97,100,'#fdd98d')
     await stroke([[320,460],[760,460]],7)
     await click('ok');await shot(s+'-painted')
     await click('back')
     assert.equal(await shot(s+'-reverse'),back)
     const archive=await entries(await save(s+'-wall.zaojing'))
     const meta=json(archive,index)
     assert.equal(meta.cursor,2)
     const wallStroke=meta.strokes[0]
     assert.equal(wallStroke.face.owner,wall.id)
     assert.deepEqual(wallStroke.face.normal,[0,0,1])
     let painted=0,hidden=0
     for(const [j,[u,v]] of wallStroke.tiles.entries()){
       archive['surface-play/0-'+j+'.a8'].forEach((a,i)=>{
         if(!a)return
         painted++
         const xx=u*2+(i%256+.5)/128
         if(Math.abs(xx/s-x)<.17)hidden++
       })
     }
     events.push({s,painted,hidden})
     console.log({s,painted,hidden})
     assert.ok(painted>5000);assert.equal(hidden,0)
     world.nodes=[wall]
     await open(await fixture(s+'-uncovered',world,archive))
     await shot(s+'-revealed')
     wall.position=[3,0,-3];wall.rotation=[0,-yaw,0]
     await open(await fixture(s+'-relocated',world,archive));await shot(s+'-relocated')
     await brush('erase',Math.round(29*s),100,100)
     await stroke([[448,460],[448,460]],1)
     await shot(s+'-spot');await click('cancel')
   }
 }else if(suite.startsWith('old')){
   const original=join(base,'..','workshop','roundtrip.zaojing')
   await open(original);await shot('00-existing')
   await brush('dye',95,50,100,'#00fffc')
   await stroke([[500,370]],1,true)
   assert.match(await note(),/锁定/)
   await shot('01-locked')
   await page.locator('#focus').selectOption({value:''});await click('top')
   await shot('02-ground')
   await brush('age',105,38,95,'#4c2e18')
   await stroke([[175,650],[255,673],[369,731]],3)
   await click('ok')
   const painted=await shot('03-weathered')
   const saved=await save('mountain.zaojing')
   const before=await entries(original),after=await entries(saved)
   assert.deepEqual(json(after),json(before))
   for(const [name,bytes] of Object.entries(before))if(name!=='world.json')assert.deepEqual(after[name],bytes)
   await open(saved)
   await page.locator('#focus').selectOption({value:''});await click('top')
   assert.equal(await shot('04-reopen'),painted)
   await save('mountain.glb','export')
   await open(join(base,'..','pattern-ui03','garden.zaojing'))
   await page.locator('#focus').selectOption({value:''});await click('top')
   await shot('05-garden')
   await brush('age',110,50,100,'#79411f')
   await stroke([[188,620],[211,541],[222,494]],2)
   await click('ok');await shot('06-garden-edited')
   await save('garden.zaojing')
 }else throw Error('未知测试组')
 assert.deepEqual(errors,[])
}finally{
 try{await shot('last');await cdp.send('Page.stopScreencast')}finally{await stats();await browser.close()}
}
