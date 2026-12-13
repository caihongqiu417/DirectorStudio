import {start,reports} from './driver.mjs'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const from='look-before',to=process.argv[2]??'look-final'
const before=JSON.parse(await readFile(join(reports,from,'light.json')))
const after=JSON.parse(await readFile(join(reports,to,'light.json')))
const shots={porch:'门前',approach:'山路',rear:'背面',inside:'屋内',side:'侧光',valley:'河谷',street:'桥头',other0:'旷野'}
for(const id of Object.keys(shots))assert.deepEqual(after[id].view,before[id].view)
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>造境 · 同一机位的实机对照</title>
<style>
*{box-sizing:border-box}body{background:#111619;color:#eee8dd;font:16px "Microsoft YaHei UI",sans-serif;margin:0}
main{margin:3.3vh auto;width:min(96%,146vh,1760px)}
header,nav,footer{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
header{padding:6px 0 21px}strong{font-size:clamp(18px,2vw,28px);letter-spacing:2px}em{color:#f2af67;font-style:normal}
nav{justify-content:start;gap:5px}button,a{font:inherit;color:inherit;border:1px solid transparent;padding:6px 14px;border-radius:7px;background:transparent;cursor:pointer;text-decoration:none}
button:hover,a:hover{background:#323939}button[aria-pressed=true]{color:#ffd39a;background:#493524;border-color:#865f3b}
figure{width:100%;aspect-ratio:16/9;margin:0;position:relative;overflow:hidden;background:#252b2e;--s:45%}
img{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none}
#old{clip-path:inset(0 calc(100% - var(--s)) 0 0)}
input{margin:0;position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:ew-resize;touch-action:pan-y}
figure:focus-within{outline:2px solid #ffbc64}
i{position:absolute;left:var(--s);top:0;height:100%;border-left:2px solid white;pointer-events:none}
i:after{content:'‹　›';font:600 20px Arial;display:grid;place-items:center;width:46px;height:46px;border-radius:50%;background:#faf6ee;color:#18202a;position:absolute;top:50%;transform:translate(-50%,-50%)}
footer{padding:13px 0;font-size:14px;color:#bcc6c7}footer a{color:#edd4aa}
</style><main>
<header><strong><em>造境</em>　实机对照</strong><nav>${Object.entries(shots).map(([id,name])=>'<button data-shot="'+id+'">'+name+'</button>').join('')}</nav></header>
<figure><img id="fresh" alt="改进后"><img id="old" alt="改进前"><i></i><input type="range" min="0" max="100" step=".2" value="45" aria-label="拖动分隔线比较"></figure>
<footer><span>左侧为原画面　 /　 拖动中线看右侧改进版</span><span>同一工程、相机和时刻 · 1600 × 900</span><div><a id="a">原图 ↗</a><a id="b">新图 ↗</a></div></footer></main>
<script>
const el=id=>document.getElementById(id)
const buttons=[...document.querySelectorAll('button')]
for(const btn of buttons)btn.onclick=()=>{
  const id=btn.dataset.shot
  el('a').href=el('old').src='${from}/'+id+'.png'
  el('b').href=el('fresh').src='${to}/'+id+'.png'
  for(const b of buttons)b.setAttribute('aria-pressed',String(b===btn))
}
buttons[0].click()
const slider=document.querySelector('input')
slider.oninput=()=>document.querySelector('figure').style.setProperty('--s',slider.value+'%')
</script></html>`
await writeFile(join(reports,'实机对照.html'),html)
const {page,browser}=await start(1600,1050)
try{
  const {pathToFileURL}=await import('node:url')
  await page.goto(pathToFileURL(join(reports,'实机对照.html')).href)
  for(const name of Object.values(shots)){
    await page.getByText(name,{exact:true}).click()
    await page.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())))
  }
  await page.getByText('门前',{exact:true}).click()
  await page.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())))
  await page.locator('main').screenshot({path:join(reports,'明暗对照.jpg'),quality:96})
  await page.getByRole('slider').press('Home')
  assert.equal(await page.getByRole('slider').inputValue(),'0')
}finally{await browser.close()}
