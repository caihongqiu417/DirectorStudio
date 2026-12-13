// With the workbench running: node review/four-ui.mjs C:/Temp/NpcFour/ui
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {validate} from '../sdk/stage.mjs'
import {browser} from './check.mjs'

const out=resolve(process.argv[2]||process.env.NPC_OUT||join(tmpdir(),'NpcFour','ui'))
const url='http://127.0.0.1:'+(process.env.NPC_PORT||47972)+'/'
const example=name=>fileURLToPath(new URL('../examples/'+name+'.json',import.meta.url))
const read=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
const spec=read(example('ferry'))
const original=example('ferry.take'),source=validate(read(original))
const index=2,shot=source.cues[index],from=shot.camera||'auto',to=from==='close'?'pair':'close'
// During a walk, compare before the automatic operator cuts in on the line.
const compareFrame=shot.frame+Math.min(Math.floor(shot.frames/2),Math.round(source.fps*.78))
const project=join(out,'ferry-camera.npc.json')
const digest=data=>createHash('sha256').update(data).digest('hex')
const pcm=take=>take.cues.map(c=>digest(Buffer.from(c.pcm,'base64')))
assert.equal(source.cast.length,4)
assert.equal(source.cues.length,spec.shotCount)
assert.ok(source.cues.every(c=>c.text&&c.pcm))
mkdirSync(out,{recursive:true})
const {b,p}=await browser(['--disable-gpu','--use-angle=swiftshader'])
const errors=[],posts=[]
p.on('pageerror',e=>errors.push(e.message))
p.on('request',r=>{if(r.method()==='POST')posts.push(new URL(r.url()).pathname)})
const click=id=>p.locator('#'+id).click()
const capture=name=>p.screenshot({path:join(out,name+'.jpg'),quality:92,fullPage:true})
const actors=p.locator('#actors > div')
const ready=async()=>{
  await p.goto(url)
  await p.waitForSelector('#make:enabled')
  assert.equal(await p.inputValue('#story'),'')
  assert.ok(await p.isDisabled('#save'))
}
async function open(file){
  const chooser=p.waitForEvent('filechooser')
  await click('open')
  await (await chooser).setFiles(file)
  await p.waitForSelector('#read:enabled')
  assert.equal(await p.locator('#strip button').count(),source.cues.length)
}
async function selectLine(showScript=false){
  await click('read')
  const lines=p.locator('#lines button')
  await lines.first().waitFor()
  assert.equal(await lines.count(),source.cues.length)
  const captions=await lines.allTextContents()
  source.cues.forEach((c,i)=>assert.ok(captions[i].includes(c.text),'对白缺失，第 '+(i+1)+' 镜'))
  if(showScript){
    await lines.nth(index).hover()
    await p.screenshot({path:join(out,'script.jpg'),quality:92})
  }
  await lines.nth(index).click()
  await p.waitForSelector('#script',{state:'hidden'})
  assert.equal(await p.inputValue('#dialog'),shot.text)
  assert.equal(await p.inputValue('#who'),shot.actor)
  assert.equal(await p.inputValue('#target'),shot.target)
  assert.equal(await p.inputValue('#act'),shot.action)
  assert.equal(+await p.inputValue('#slider'),shot.frame)
}
async function save(file){
  const download=p.waitForEvent('download')
  await click('save')
  const dl=await download
  if(file)await dl.saveAs(file)
  return validate(read(file||await dl.path()))
}
async function still(name){
  // Both sides of the edit use the same frame inside the spoken line.
  await p.locator('#strip button').nth(index).click()
  await p.locator('#slider').evaluate((el,frame)=>{
    el.value=frame
    el.dispatchEvent(new Event('input',{bubbles:true}))
  },compareFrame)
  assert.equal(+await p.inputValue('#slider'),compareFrame)
  await capture(name)
  return digest(await p.locator('#monitor').screenshot())
}
try{
  await ready()
  const renderer=await p.locator('#screen').evaluate(canvas=>{
    const gl=canvas.getContext('webgl2'),info=gl.getExtension('WEBGL_debug_renderer_info')
    return gl.getParameter(info?info.UNMASKED_RENDERER_WEBGL:gl.RENDERER)
  })
  const headcounts=[await actors.count()]
  async function resize(n){
    if(n>headcounts.at(-1))await click('addPerson')
    else await p.locator('#actors button[title="移除"]').last().click()
    headcounts.push(await actors.count())
    assert.equal(headcounts.at(-1),n)
    assert.equal(await p.textContent('#headcount'),n+' / 4')
    if(n===2)assert.equal(await p.locator('#actors button[title="移除"]').count(),0)
  }
  assert.equal(headcounts[0],4)
  await capture('blank')
  for(const n of [3,2,3,4])await resize(n)
  assert.ok(await p.isDisabled('#addPerson'))
  await p.selectOption('#preset','ferry')
  await click('fill')
  await p.waitForFunction(text=>document.querySelector('#story').value===text,spec.story)
  assert.equal(await actors.count(),4)
  assert.equal(+await p.inputValue('#length'),spec.shotCount)
  assert.equal(await p.inputValue('#weather'),spec.weather)
  for(const [i,a] of spec.cast.entries()){
    assert.equal(await actors.nth(i).locator('input').first().inputValue(),a.name)
    assert.equal(await actors.nth(i).locator('select').inputValue(),a.look)
  }
  await click('add')
  await click('note')
  const note='先听见孩子平安，阿宁才松开攥紧的手。'
  await p.locator('#notes input').last().fill(note)
  assert.equal(await p.locator('#notes input').last().inputValue(),note)
  await capture('setup')
  await open(original)
  await selectLine(true)
  assert.equal(await p.inputValue('#camera'),from)
  const beforeImage=await still('before')
  await p.selectOption('#camera',to)
  assert.equal(await p.inputValue('#change'),'')
  const response=p.waitForResponse(r=>r.url()===url+'api/revise'&&r.request().method()==='POST')
  await click('retake')
  const r=await response
  if(!r.ok())throw Error(await r.text())
  await p.waitForSelector('#cancel[hidden]',{state:'attached'})
  await p.waitForSelector('#undo:enabled')
  const editedImage=await still('edited')
  assert.notEqual(editedImage,beforeImage,'机位已改，视口画面却没有变化')
  const edited=await save(project)
  assert.equal(edited.frames,source.frames)
  assert.deepEqual(edited.cast,source.cast)
  assert.deepEqual(pcm(edited),pcm(source))
  const labels=take=>take.cues.map(({actor,target,action,text,frame,frames,reaction})=>({actor,target,action,text,frame,frames,reaction}))
  assert.deepEqual(labels(edited),labels(source))
  edited.cues.forEach((c,i)=>assert.equal(c.camera||'auto',i===index?to:source.cues[i].camera||'auto'))

  await ready()
  await open(project)
  await selectLine()
  assert.equal(await p.inputValue('#camera'),to)
  const reopenedImage=await still('reopened')
  const reopened=await save()
  assert.equal(digest(JSON.stringify(reopened)),digest(JSON.stringify(edited)))
  assert.deepEqual(posts,['/api/revise'])
  assert.deepEqual(errors,[])
  const report={renderer,headcounts,setupNote:note,actors:edited.cast.map(p=>p.name),
    frames:edited.frames,fps:edited.fps,lines:edited.cues.length,shot:index+1,from,to,
    action:shot.action,compareFrame,unchangedPCM:edited.cues.length,
    cameraImageChanged:beforeImage!==editedImage,reopenedImageExact:editedImage===reopenedImage,
    reopened:true,project:project.split(/[\\/]/).at(-1),posts}
  writeFileSync(join(out,'four-ui.json'),JSON.stringify(report,null,2))
  console.log(report)
}catch(error){
  console.error(await p.textContent('#status').catch(()=>''))
  await capture('failed').catch(()=>{})
  throw error
}finally{await b.close()}
