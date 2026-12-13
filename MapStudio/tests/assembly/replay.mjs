import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {existsSync, mkdirSync, writeFileSync, readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {strict as assert} from 'node:assert'
import {unzipSync} from 'fflate'
import {serve} from './serve.mjs'

const root=resolve(process.env.ASSEMBLY_REVIEW||join(process.env.USERPROFILE,'Documents','ZaojingReview','Assembly-'+Date.now()))
const output=join(root,'run-'+Date.now())
mkdirSync(output,{recursive:true})
console.log(output)
process.env.TMP=process.env.TEMP=output
const urlFile=process.env.ASSEMBLY_EXISTING||resolve(root,'../dock-portal02/dressed.zaojing')
const exe=process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe'
const server=await serve()
let browser
const files=[],errors=[],steps=[],frames=[]
function read(file){
  const zip=unzipSync(readFileSync(file))
  return {world:JSON.parse(Buffer.from(zip['world.json'])),recipes:zip['assemblies.json']?JSON.parse(Buffer.from(zip['assemblies.json'])).recipes:[]}
}
try{
  browser=await chromium.launch({executablePath:exe,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu','--disable-background-timer-throttling']})
  const p=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
  p.setDefaultTimeout(10000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,400))})
  p.on('response',r=>{if(r.status()>=400)errors.push(r.url());if(r.url().endsWith('.glb'))files.push(r.url())})
  await p.goto(server.url)
  const wait=ms=>p.waitForTimeout(ms)
  async function ready(){
    await p.waitForSelector('canvas[data-state=ready]')
    await wait(160)
    const error=await p.locator('.error').textContent({timeout:30}).catch(()=>'')
    if(error)throw Error(error)
  }
  const btn=name=>p.getByRole('button',{name,exact:true})
  const click=async name=>{await btn(name).click();await ready()}
  const shot=async name=>{
    await ready()
    const status=await p.locator('.notice').innerText()
    const data={name,status,seconds:(performance.now()-start)/1000}
    steps.push(data)
    console.log(data)
    await p.screenshot({path:join(output,name+'.jpg'),quality:95})
  }
  const draw=async (x,z)=>{
    const b=await p.locator('canvas').boundingBox()
    const screen=[b.x+b.width*(.5+x/32),b.y+b.height/2+z*b.width/32]
    await p.mouse.move(...screen,{steps:6})
    await wait(90);await p.mouse.click(...screen);await ready()
  }
  const drag=async (name,t)=>{
    const b=await p.getByRole('slider',{name,exact:true}).boundingBox()
    const x=b.x+7+(b.width-14)*t,y=b.y+b.height/2
    await p.mouse.move(x-6,y)
    await p.mouse.down()
    await p.mouse.move(x,y,{steps:4})
    await p.mouse.up()
    await ready()
  }
  const save=async name=>{
    const download=p.waitForEvent('download')
    await click('保存工程')
    const path=join(output,name+'.zaojing')
    await (await download).saveAs(path)
    return path
  }
  const open=async file=>{
    await p.locator('input[type=file]').setInputFiles(file)
    await p.getByText('已打开 · '+read(file).world.title,{exact:true}).waitFor()
    await ready()
  }
  await ready()
  const cdp=await p.context().newCDPSession(p)
  // Chrome 的无头录制不带系统鼠标，标出真实指针事件坐标。标记不参与拾取
  await p.evaluate(()=>{
    const dot=document.createElement('div')
    dot.style.cssText='position:fixed;pointer-events:none;width:13px;height:13px;border-radius:50%;box-shadow:0 0 0 2px #fff9;background:#eb6e38b3;z-index:9999;left:-20px;top:-20px'
    document.body.append(dot)
    document.addEventListener('pointermove',e=>{dot.style.left=(e.clientX-6)+'px';dot.style.top=(e.clientY-6)+'px'})
    document.addEventListener('pointerdown',()=>dot.style.transform='scale(1.6)')
    document.addEventListener('pointerup',()=>dot.style.transform='none')
  })
  const start=performance.now()
  cdp.on('Page.screencastFrame',e=>{
    void cdp.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{})
    const file='f'+frames.length+'.jpg'
    frames.push({file,time:e.metadata.timestamp})
    writeFileSync(join(output,file),Buffer.from(e.data,'base64'))
  })
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:88,everyNthFrame:1})
  await shot('00-empty')
  for(const point of [[-6,0],[6,0]])await draw(...point)
  await shot('01-stroke')
  await click('预览造型')
  assert.equal(await btn('保存工程').isDisabled(),true)
  await click('看原版')
  assert.equal(await btn('采用').isDisabled(),true)
  await click('看预览');await click('采用')
  await click('接着画');await draw(6,-5)
  await shot('01-connect')
  await click('预览造型');await click('采用')
  await click('这里留口');await draw(0,0)
  await click('正面')
  await shot('02-opening')
  await click('采用')
  await p.getByRole('button',{name:/试走门洞/}).click()
  await p.locator('.notice').filter({hasText:'已走通'}).waitFor()
  await shot('02-walk')
  await click('背面')
  await shot('03-reverse')
  await click('拉高一点');await click('放弃')
  await drag('每层高',.41);await drag('厚度',.31);await drag('层数',.2)
  await click('看全');await shot('04-resize')
  await click('采用')
  const original=read(await save('original'))
  assert.equal(original.recipes[0].sketch.points.length,3)
  assert.equal(original.recipes[0].parameters.levels,2)
  await click('复制组合')
  await draw(0,8)
  await click('看全');await shot('05-copy')
  await click('采用')
  await p.getByLabel('这一件',{exact:true}).selectOption('vermillion')
  await ready()
  await shot('06-one-piece')
  await click('采用')
  const paired=read(await save('pair'))
  assert.equal(paired.recipes.length,2)
  assert.deepEqual(paired.world.nodes.slice(0,original.world.nodes.length),original.world.nodes)
  assert.equal(Object.keys(paired.recipes[1].parameters.finishes).length,1)
  await click('拆开');await click('采用')
  await p.getByLabel('这一件',{exact:true}).selectOption('ashlar')
  await click('采用')
  await p.getByLabel('换模型',{exact:true}).selectOption('statue')
  await click('采用')
  await shot('07-glb')
  await click('撤销');await click('采用')
  await shot('08-undo')
  assert.equal(read(await save('undo')).world.nodes.filter(n=>n.body.asset==='statue').length,0)
  await click('重做');await click('采用')
  const saved=await save('editable')
  const check=read(saved)
  assert.equal(check.recipes.length,1)
  assert.equal(check.world.nodes.filter(n=>n.body.asset==='statue').length,1)
  assert.ok(files.some(url=>url.endsWith('statue.glb')))
  await open(saved)
  await click('拉高一点');await click('采用')
  await shot('09-reopened')
  const reopened=read(await save('reopened'))
  assert.equal(reopened.recipes[0].parameters.height,+(original.recipes[0].parameters.height+.3).toFixed(2))
  assert.deepEqual(check.world.nodes.filter(n=>!n.group),reopened.world.nodes.filter(n=>!n.group))
  // 在保留已有工程的前提下，追加另一种空间
  if(existsSync(urlFile)){
    await open(urlFile)
    await shot('10-existing')
    await click('画线');await click('搭回廊')
    for(const pt of [[-10,-3],[0,-3],[8,4]])await draw(...pt)
    await click('顺着弯走');await drag('离地高',.3)
    await click('预览造型');await click('看全')
    await shot('11-existing-preview')
    await click('采用')
    const copy=read(await save('existing-extended'))
    const prior=read(urlFile)
    assert.deepEqual(copy.world.nodes.slice(0,prior.world.nodes.length),prior.world.nodes)
    assert.equal(copy.recipes.length,prior.recipes.length+1)
  }
  await wait(500)
  await cdp.send('Page.stopScreencast')
  const seconds=(performance.now()-start)/1000
  assert.ok(frames.length>10)
  const list=frames.map(({file,time},i)=>{
    const duration=i+1<frames.length?frames[i+1].time-time:Math.max(.04,seconds-(time-frames[0].time))
    return "file '"+file+"'\noption framerate 1000\nduration "+duration.toFixed(6)
  })
  writeFileSync(join(output,'frames.txt'),list.join('\n')+"\nfile '"+frames.at(-1).file+"'\noption framerate 1000\n")
  await browser.close();browser=undefined
  execFileSync('ffmpeg',['-loglevel','error','-f','concat','-safe','0','-i','frames.txt','-t',String(seconds),'-vf','fps=24,format=yuv420p','-threads','3','-c:v','libx264','-crf','19','-movflags','+faststart','normal.mp4'],{cwd:output})
  writeFileSync(join(output,'report.json'),JSON.stringify({steps,seconds,frames:frames.length,files,errors},null,2))
  assert.deepEqual(errors,[])
  console.log({seconds,frames:frames.length})
}finally{
  await browser?.close()
  await server.close()
}
