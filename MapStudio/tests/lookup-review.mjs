/** Contact sheet of recorded viewport and editor frames. Never synthesize
 * missing steps. The original recordings are linked next to the projects. */
import {readFile,writeFile,access} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const root=process.env.MAP_REPORTS
assert.ok(root)
const runs=[process.env.PLAYER||'visual-player01',process.env.ROW||'visual-ref02']
for(const name of runs){
  const trace=JSON.parse(await readFile(join(root,name,'trace.json'),'utf8'))
  assert.ok(trace.pass&&!trace.errors.length)
}
const sections=[
  ['从空地图找到想用的物件','editing.mp4','reopened.zaojing',[
    ['00-blank.jpg','打开空工程'],['02-region.jpg','在旅店画面里框选旅行箱'],['03-matches.jpg','看候选款式'],
    ['04-draft.jpg','放进场景试一试'],['05-compare.jpg','看原版，放弃后重新试放'],['06-front.png','确认第二款'],
    ['07-back.png','转到背面看轮廓'],['08-reopened.png','保存并重开'],['09-custom.jpg','换工程找自己的模型'],
  ]],
  ['换一件，再决定是否留下','reference.mp4','d-furnished.zaojing',[
    ['d-empty.png','打开已有的秋谷工程'],['d-view.jpg','加一张背面镜像图'],['d-preview.jpg','按画面顺序试摆'],
    ['d-options.jpg','挑另一款'],['d-changed.jpg','把中间的碗换成书'],['d-result.png','换回木碗后确认'],
  ]],
]
const target=join(root,'以图挑物.html'),out=join(root,'以图挑物过程图.png')
const html=['<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>造境 · 以图挑物</title>',
  '<style>body{margin:0 auto;padding:3vw 4vw;background:#151a1c;color:#f0eee7;font:1.05vw/1.5 Microsoft YaHei,sans-serif}b,a{color:#efc489}h1{font-size:2.5vw;font-weight:500;margin:.6vw 0 1vw}h2{font-size:1.55vw;font-weight:500;margin:2vw 0 .8vw}a{font-size:1.05vw;margin-left:1.4vw;text-decoration:none}section{display:grid;grid-template-columns:repeat(3,1fr);gap:.8vw}figure{margin:0;background:#22282b;border-radius:.55vw;overflow:hidden}img{width:100%;display:block}figcaption{padding:.5vw .7vw .75vw}i{color:#e8b86c;font-style:normal;margin-right:.7vw}</style>',
  '<b>造境　 /　 工作台实机记录</b><h1>从图里挑物件</h1>点击原速录屏查看完整操作和等待过程。工程文件可在工作台中打开。']
for(const [i,[name,film,doc,frames]] of sections.entries()){
  const folder=runs[i]
  for(const f of [film,doc])await access(join(root,folder,f))
  html.push('<h2>'+name+'<a href="'+folder+'/'+film+'">看原速录屏 ↗</a><a href="'+folder+'/'+doc+'">打开工程文件 ↗</a></h2><section>')
  for(const [k,[src,label]] of frames.entries()){
    await access(join(root,folder,src))
    html.push('<figure><img src="'+folder+'/'+src+'"><figcaption><i>0'+(k+1)+'</i>'+label+'</figcaption></figure>')
  }
  html.push('</section>')
}
await writeFile(target,html.join('\n'),{flag:'wx'})
const browser=await chromium.launch({executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-gpu']})
try{
  const page=await browser.newPage({viewport:{width:1800,height:1000},deviceScaleFactor:2})
  await page.goto(pathToFileURL(target).href)
  await page.evaluate(()=>Promise.all([...document.images].map(im=>im.decode())))
  await writeFile(out,await page.screenshot({fullPage:true}),{flag:'wx'})
}finally{await browser.close()}
