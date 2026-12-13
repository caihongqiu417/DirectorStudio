import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'
import {join,basename} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {bundle,out} from './build.mjs'
const mode=process.argv[2]??'edit'
const movie=mode!=='edit'
const before=mode==='before'||mode==='timing-before'
const timing=mode.startsWith('timing')
const name=timing?'timing':mode==='swap'?'swap':'study'
const paths=(await bundle(movie?'contrib/performance/take.mjs':'app/index.tsx',before?'before':'after',
  {write:false,outfile:join(out,'main.js')})).outputFiles
const files=new Map(paths.map(f=>['/'+basename(f.path),f.contents]))
const server=createServer(async(req,res)=>{
  try{
    const url=req.url.split('?')[0]
    if(url==='/')res.setHeader('Content-Type','text/html; charset=utf-8')
    if(url==='/api/status')return res.end('{}')
    if(url==='/')return res.end(movie?'<link rel="icon" href="data:,"><canvas style="width:768px;height:464px"></canvas><script type=module src="/main.js"></script>':await readFile('app/index.html'))
    const type={js:'text/javascript',css:'text/css',wasm:'application/wasm',glb:'model/gltf-binary'}[url.split('.').pop()]
    const data=files.get(url)??(/^\/(runtime\.wasm|actors\/[\w-]+\.glb)$/.test(url)?await readFile('public'+url):undefined)
    if(!data||!type){res.writeHead(404);return res.end()}
    res.setHeader('content-type',type);res.end(data)
  }catch{res.writeHead(500);res.end()}
})
server.listen(49234,'127.0.0.1')
await once(server,'listening')
const browser=await chromium.launch({channel:'chrome',headless:true,downloadsPath:out,args:[
  '--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling'
]})
const page=await browser.newPage({viewport:{width:1280,height:800}})
page.on('pageerror',console.error)
page.on('dialog',dialog=>dialog.accept())
page.on('console',m=>{if(m.type()==='error')console.log(m.text())})
const click=name=>page.getByRole('button',{name,exact:true}).click()
const snap=key=>page.screenshot({path:join(out,key+'.jpg')})
const data=()=>page.evaluate(()=>window.review.state().data.project)
async function edit(){
  await page.waitForFunction(()=>window.review?.state().ready)
  assert.equal((await data()).skills.length,0)
  await snap('01-empty')
  await click('手工新建')
  await click('动作')
  await page.getByLabel('手持',{exact:true}).selectOption('fan')
  await page.getByLabel('表演',{exact:true}).selectOption('sweep')
  await page.getByLabel('起势到出手',{exact:true}).press('ArrowRight')
  await snap('02-preview')
  await click('对比原版')
  assert.equal((await data()).skills.length,0)
  await click('回到预览');await click('采用')
  await snap('03-accepted')
  const pending=page.waitForEvent('download')
  await click('保存')
  await (await pending).saveAs(join(out,'edited.skillproject'))
  const {Session,modify,pt}=await import('../../sdk/document.ts')
  const base=JSON.parse(await readFile(join(out,'edited.skillproject'),'utf8'))
  assert.deepEqual(base,await data())
  const first=base.skills[0]
  assert.equal(first.release,.85)
  const shots=[
    {name:'回岚',pattern:'sweep',target:'self',area:3.1},
    {name:'逐月',action:'cast',release:.8,prop:'staff',count:3,interval:.175},
    {name:'凝露',action:'gather',hand:'center',prop:'none',release:1.05,color:'#71ffb5'},
    {name:'流萤',action:'leap',hand:'left',prop:'blade',release:.75,recovery:1,color:'#ffbd72'}
  ]
  const tx=new Session(base)
  for(const swap of [false,true]){
    const actors=base.actors.slice(0,2)
    const a=swap?pt(1.33,-.32):pt(-1.33,.32),b=swap?pt(-1.33,.32):pt(1.33,-.32)
    const skills=shots.map((patch,i)=>{
      const key=(at,x,y,z)=>({at,eye:{x:swap?-x:x,y,z:swap?-z:z},focus:{x:swap?.22:-.22,y:i===3?1.3:1.04,z:0}})
      const skill=modify(base,first.id,{count:1,effect:'none',size:.28,speed:6,trail:.28,power:1.1,
        cameraKeys:[key(0,1.6,1.65,5.3),key(patch.release??first.release,1,2.1,i===3?6:4.7),key(2.25,-.9,1.75,5.2)],...patch}).skills[0]
      if(swap)skill.hand=skill.hand==='left'?'right':skill.hand==='center'?'center':'left'
      return {...skill,id:i?'phrase'+i:first.id}
    })
    tx.propose({...base,actors:[{...actors[0],pos:a,rig:swap?'ember':actors[0].rig},{...actors[1],pos:b}],aim:b,skills})
    const file=join(out,(swap?'swap':'study')+'.skillproject')
    await writeFile(file,JSON.stringify(tx.current,null,2))
    await page.locator('header input[type=file]').setInputFiles(file)
    await page.waitForFunction(id=>window.review.state().data.project.skills.length===4&&window.review.state().data.project.actors[0].rig===id&&window.review.state().ready,tx.current.actors[0].rig)
    assert.deepEqual(await data(),tx.current)
    await snap(swap?'05-swapped':'04-reopened')
    tx.accept()
  }
  console.log('Edited, compared, saved and reopened both studies.')
}
async function render(){
  const project=JSON.parse(await readFile(join('contrib/performance',name+'.skillproject'),'utf8'))
  await page.waitForFunction(()=>window.take!=null)
  await page.evaluate(p=>window.start(p),project)
  const proc=spawn('ffmpeg',['-y','-v','error','-f','image2pipe','-vcodec','mjpeg','-framerate',String(project.fps),
    '-i','pipe:0','-c:v','libx264','-threads','4','-preset','fast','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',
    join(out,mode+'.mp4')],{stdio:['pipe','ignore','inherit'],windowsHide:true})
  const done=once(proc,'exit')
  const log=[]
  try{
    const shots=timing?(before?[0,1]:[0,1,0,1,2,3,0,1]):project.skills.map((_,i)=>i)
    for(const [n,i] of shots.entries()){
      const s=project.skills[i]
      if(n===6)await page.evaluate(p=>window.start(p),JSON.parse(await readFile('contrib/performance/miss.skillproject')))
      for(let f=0;f<2.5*project.fps;f++){
        const {jpg,...info}=await page.evaluate(args=>window.take(...args),[i,f,mode,n])
        const bytes=Buffer.from(jpg.split(',')[1],'base64')
        log.push({i,f,n,...info})
        if(!proc.stdin.write(bytes))await once(proc.stdin,'drain')
      }
      console.log(mode,s.name,log.length,new Date().toISOString())
    }
  }finally{proc.stdin.end()}
  assert.equal((await done)[0],0)
  await writeFile(join(out,mode+'.json'),JSON.stringify(log))
}
try{
  await page.goto('http://127.0.0.1:49234/?review')
  if(movie)await render()
  else await edit()
}catch(e){console.log(await page.locator('body').innerText());await snap('failure');throw e}
finally{await browser.close();server.close()}
