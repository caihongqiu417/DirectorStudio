/** Offline review of two real browser runs. Keep the original pictures,
 * frame timestamps, comparison states and editable input projects together. */
import {readFile,writeFile,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {start,reports} from './driver.mjs'
import assert from 'node:assert/strict'
const run=process.argv[2]||'ui-live'
assert.match(run,/^[\w-]+$/)
const rows=JSON.parse(await readFile(join(reports,run,'verified.json'),'utf8'))
assert.equal(rows.length,2)
const stages=[['00-empty','空工程'],['1-role','设定机位图'],['2-role','设定风格图'],['03-input','输入要求'],['04-preview','生成预览'],['06-original','对照原版'],['08-discard','放弃后']]
const panels=rows.map(row=>{
  assert.ok(row.discardedUnchanged)
  const root=run+'/'+row.pair+'/'
  return '<article data-root="'+root+'"><h2>楼在'+row.direction+'侧 <i>生成耗时 '+row.sec.toFixed(1)+' 秒</i></h2>'+
    '<a class="frame" target="_blank" href="'+root+'04-preview.jpg"><img alt="工作台实机图" src="'+root+'04-preview.jpg"></a>'+
    '<div class="links"><a href="'+root+'process.mp4">原速录屏</a><a href="'+root+'process.mp4#t='+Math.floor(row.timestamps['04-preview']-1)+'">从预览开始看</a><a href="'+root+'references.zaojing" download>双图工程 ↓</a><a href="'+root+'report.json">记录</a></div></article>'
}).join('')
const pageText=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>换个位置，保留木墙 · 造境</title><style>
*{box-sizing:border-box} body{font:16px/1.65 "Microsoft YaHei",sans-serif;background:#191e21;color:#f5eedc;margin:0}main{max-width:2080px;margin:auto;padding:3.1vw}
header,nav,.panels,.links,h2{display:flex;align-items:center;gap:20px}header,h2{justify-content:space-between}header{color:#d7aa6c;letter-spacing:2px}
a{color:#9ddbd0;text-decoration:none}a:hover{text-decoration:underline}h1{font-size:clamp(27px,2.7vw,53px);line-height:1.3;letter-spacing:1px;margin:22px 0 8px}
p{color:#c1c7c8;margin:0 0 24px;max-width:85em}nav,.links{flex-wrap:wrap;gap:10px}button{padding:10px 18px;font:inherit;cursor:pointer;color:#e3e8e6;border-radius:6px;border:1px solid #535f65;background:none}button[aria-pressed=true]{background:#f3c078;border-color:#f3c078;color:#291d15}
.panels{gap:1.5vw}article{flex:1;min-width:0}h2{font-size:20px;margin:24px 0 10px}i{font:14px "Microsoft YaHei";color:#b0b7ba}img{display:block;width:100%;border-radius:6px}
.links{font-size:15px;gap:22px;margin:14px 0 26px}footer{border-top:1px solid #495050;padding-top:20px;color:#bac3c6}
@media(max-width:900px){.panels{display:block}main{padding:21px}button{padding:6px 12px;font-size:14px}}
</style><main><header>造境　/　两张参考图 <a href="${run}/verified.json">核验记录 ↗</a></header>
<h1>换个位置，保留木墙</h1><p>用一张图指定楼的位置和层数，另一张图指定墙面。两次都从空地图开始，只更换第一张图。切换下方步骤，同步查看两次操作。</p>
<nav>${stages.map(([id,title])=>'<button data-id="'+id+'" aria-pressed="'+(id==='04-preview')+'">'+title+'</button>').join('')}</nav>
<div class="panels">${panels}</div>
<footer>两次都只生成一栋三层楼。看完原版后点放弃，重新下载的工程仍然只有两张参考图。点实机图可放大检查。<br>
本机视觉识别与独立规划　·　Qwen3-VL 2B + Qwen2.5-Coder 7B　·　<a href="integrated7-audit.json">另看八组 SDK 复测</a></footer>
</main><script>
for(const b of document.querySelectorAll('nav button'))b.onclick=()=>{
 for(const el of document.querySelectorAll('nav button'))el.setAttribute('aria-pressed',String(el===b))
 for(const panel of document.querySelectorAll('article')){
  const src=panel.dataset.root+b.dataset.id+'.jpg'
  panel.querySelector('img').src=src
  panel.querySelector('.frame').href=src
 }
}
</script></html>`
const file=join(reports,'参考图换位.html')
await writeFile(file,pageText)
const {page,browser,errors}=await start(2048,1200)
try{
  await page.goto(pathToFileURL(file).href)
  for(const [id] of stages){
    await page.locator('button[data-id="'+id+'"]').click()
    await page.evaluate(()=>Promise.all([...document.images].map(im=>im.decode())))
  }
  await page.locator('button[data-id="04-preview"]').click()
  await page.evaluate(()=>Promise.all([...document.images].map(im=>im.decode())))
  await page.screenshot({path:join(reports,'参考图换位.jpg'),type:'jpeg',quality:96,fullPage:true})
  const links=await page.locator('a').evaluateAll(as=>as.map(a=>a.href))
  for(const link of links)await stat(fileURLToPath(link))
  assert.deepEqual(errors,[])
  console.log('已验证',links.length,'个链接和',stages.length,'组实机图')
}finally{await browser.close()}
