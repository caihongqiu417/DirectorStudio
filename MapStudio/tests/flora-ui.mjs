import {read,log,file,page,browser,snap,errors,btn,click,ready,step,shot,preview,decide,down,save,open,speak,hide,draw,finish,capture,plants,startFilm,video,src} from './flora-tools.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {strFromU8,unzipSync} from 'fflate'
import {readWorld,readExchange,compile} from '../dist/sdk/index.js'
import {base} from './driver.mjs'
import assert from 'node:assert/strict'
const patch=[[-.26,-.24],[.18,-.26],[.245,-.1],[.19,.06],[.235,.18],[.04,.23],[-.20,.215],[-.24,.12],[-.19,-.012],[-.25,-.12]]
try{
  await page.goto(base);await ready()
  if(video)await startFilm()
  await shot('00-empty')
  if(src)await open(src)
  else{
    await speak('ground','做一片边长六十米的山谷，高差八米，地面是草地，长满野草。','01-ground')
    await speak('add','从南到北修一条四米宽的石板路，路旁建一座两层的木客栈。','02-layout')
    await click('看布局');await shot('03-block');await click('看全貌')
    await speak('weather','春天的下午四点半，风大一点，薄雾。','04-light')
  }
  const plain=await save('plain')
  log.land={terrain:plain.terrain,sky:plain.sky,nodes:plain.nodes.map(n=>n.name)}
  assert.ok(plain.nodes.some(n=>n.body.kind==='path')&&plain.nodes.some(n=>n.body.kind==='building'))
  if(!src)assert.equal(plain.terrain.span,60)
  await draw(patch)
  await shot('05-area')
  await click('种花草')
  await page.waitForTimeout(500)
  await shot('06-species')
  await click('种一片绯红虞美人')
  const first=await preview()
  assert.match(first,/丛/)
  await shot('07-preview')
  await click('对照原版');await ready()
  assert.ok(await btn('确认写入').isDisabled())
  await shot('08-original')
  await click('返回预览');await ready()
  await decide(false)
  assert.deepEqual(await save('discarded'),plain)
  if(!await btn('种一片绯红虞美人').isVisible())await click('种花草')
  await click('种一片绯红虞美人')
  assert.equal(await preview(),first)
  await decide()
  const full=await save('full')
  const id=full.nodes.at(-1).id,initial=plants(full,id)
  assert.ok(initial.length>5)
  await shot('09-controls')
  await page.getByLabel('疏密值',{exact:true}).fill('45')
  await click('预览修改');await preview();await shot('10-thin')
  await decide()
  const partial=await save('thin'),thin=plants(partial,id)
  assert.ok(thin.length&&thin.length<initial.length)
  const saved=new Map(initial.map(n=>[n.id,n]))
  for(const n of thin)assert.deepEqual(n,saved.get(n.id))
  log.thinning={initial:initial.length,remaining:thin.length}
  await click('撤销 Ctrl+Z');await decide()
  assert.deepEqual(await save('restored'),full)
  await click('重做 Ctrl+Y');await decide()
  assert.deepEqual(await save('again'),partial)
  await click('撤销 Ctrl+Z');await decide()
  await draw([[-.32,-.24],[-.305,-.17],[-.28,-.082],[-.297,.01],[-.27,.1],[-.288,.18]],'笔刷  B')
  await shot('11-brush')
  await speak('plant','沿这笔涂过的地方种银白的芒草。','12-silver')
  const second=await save('silver')
  assert.deepEqual(second.nodes.at(-1).body.assets,['silvergrass'])
  await draw([[.235,-.21],[.34,-.14],[.32,.19],[.22,.215],[.19,.09],[.25,-.1]])
  await speak('plant','把金黄菊和蓝紫鼠尾草混在一起，种密一点，疏密设为90%。','13-mix')
  const mixed=await save('mixed')
  assert.deepEqual(mixed.nodes.at(-1).body.assets.toSorted(),['coreopsis','salvia'])
  assert.equal(mixed.nodes.at(-1).body.grove.abundance,.9)
  assert.deepEqual(plants(mixed,id),initial)
  await hide()
  await click('自由看')
  await shot('14-view')
  await finish()
  const site=compile(mixed)
  const aim=site.objects.find(n=>n.body.kind==='building').position
  const point=(x,z,h)=>[x,site.ground.height([x,z])+h,z]
  const front=src?[[3.5,1.28,13],[0,2,-3],51]:[point(-2.25,11,1.18),[aim[0],aim[1]+2,aim[2]],50]
  const back=src?[point(-3,-14,1.27),[0,2,-3],51]:[point(2,-11,1.34),[aim[0],aim[1]+1,aim[2]],55]
  await capture('front',front,'迎风')
  await capture('back',back,'回望')
  await capture('road',[point(-2.4,src?18:12,1.5),point(.2,-4,2.2),47],'路边')
  const result=await save('garden')
  await open(file('garden.zaojing'))
  assert.deepEqual(await save('reopened'),result)
  await click('导出')
  const pack=unzipSync(await readFile(await down('garden.zip','跨引擎场景包')))
  assert.deepEqual(readWorld(JSON.parse(strFromU8(pack['world.json']))),result)
  const manifest=readExchange(JSON.parse(strFromU8(pack['manifest.json'])))
  log.counts=Object.fromEntries(result.nodes.filter(n=>n.body.grove).map(n=>[n.name,plants(result,n.id).length]))
  log.exchange={objects:manifest.nodes.length,meshes:manifest.meshes.length}
  await shot('15-reopened')
  assert.deepEqual(errors,[])
  log.ok=true
}catch(e){log.error=String(e);await snap('failure');throw e}
finally{
  await writeFile(file('trace.json'),JSON.stringify(log,null,2))
  await finish()
  await browser.close()
}
