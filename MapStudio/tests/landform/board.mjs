import {chromium} from 'playwright-core'
import {join} from 'node:path'
import {existsSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const root=process.env.LANDFORM_DIR
const dir=join(root,process.argv[2])
const exe=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)
const browser=await chromium.launch({headless:true,executablePath:exe,args:['--disable-gpu']})
const page=await browser.newPage({viewport:{width:1540,height:980}})
const click=async id=>page.locator('#'+id).click()
const shot=async key=>page.screenshot({path:join(dir,key+'.png')})
try{
  await page.goto(pathToFileURL(join(root,'山路试画.html')).href)
  await page.locator('#file').setInputFiles(join(root,'survey','switchback.zaojing'))
  await page.locator('#feedback').filter({hasText:'已打开'}).waitFor()
  const id=await page.locator('#roads option').last().getAttribute('value')
  await page.selectOption('#roads',id)
  const box=await page.locator('canvas').boundingBox()
  const x=m=>box.x+box.width*(.5+m/120)
  await page.mouse.move(x(-22),box.y+box.height/2)
  await page.mouse.down()
  await page.mouse.move(x(30),box.y+box.height/2,{steps:20})
  await page.mouse.up()
  await page.uncheck('#bridge')
  await page.fill('#grade','2')
  await click('plan')
  assert.ok(await page.isDisabled('#approve'))
  assert.ok(!await page.isDisabled('#save'))
  await shot('15-infeasible')
  await page.locator('#list button').first().click()
  assert.ok(await page.isDisabled('#save'))
  await shot('16-adjustment')
  await click('discard')
  assert.equal(await page.inputValue('#grade'),'2')
  assert.equal(await page.isChecked('#bridge'),false)
  await page.fill('#grade','11')
  await page.selectOption('#rank','gentle')
  await click('plan')
  await click('side')
  await shot('17-switchback')
  console.log(await page.locator('#list').innerText())
  const labels=[
    ['01-empty','01　空白地块'],['02-relief','02　山地起伏'],['03-stroke','03　画河、路线与施工范围'],
    ['04-options','04　比较坡度与挖填'],['06-side','05　侧面看缓坡'],['07-back','06　反面查河岸'],
    ['17-switchback','07　高台折返'],['12-port-way','08　旧海岸工程加路'],['13-port-edit','09　原编号改线']
  ]
  const html='<!DOCTYPE html><meta charset="utf-8"><style>body{margin:0;background:#102421;color:#f9f7ec;font:26px Microsoft YaHei UI,sans-serif;padding:48px}header{display:flex;align-items:center;justify-content:space-between;margin:0 0 30px}b{font-size:42px}span{color:#a2dacc}main{display:grid;grid-template-columns:repeat(3,1fr);gap:28px}section{padding:18px;background:#183330}img{display:block;width:100%;margin-bottom:12px}</style>'+
    '<header><b>造境　/　山路试画</b><span>01–06　96 米丘陵　　07　高差 7 米　　08–09　120 米海岸</span></header><main>'+
    labels.map(([file,title])=>'<section><img src="'+file+'.png">'+title+'</section>').join('')+'</main>'
  writeFileSync(join(dir,'timeline.html'),html)
  await page.setViewportSize({width:3600,height:2200})
  await page.goto(pathToFileURL(join(dir,'timeline.html')).href)
  await page.screenshot({path:join(dir,'timeline.png'),fullPage:true})
}finally{await browser.close()}
