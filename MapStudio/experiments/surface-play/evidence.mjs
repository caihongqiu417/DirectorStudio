import {chromium} from 'playwright-core'
import {writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const base=join(process.env.USERPROFILE,'Documents','ZaojingReview','SurfacePlay-1213')
Object.assign(process.env,{TEMP:base,TMP:base})
const screenshots=[
  ['author2/00-empty.jpg','从空地开始'],['author2/02-front.png','搭建后确认'],['author2/05-color.png','上色只到前坡'],
  ['author2/06-border.png','沿线铺一圈花边'],['author2/13-erase.png','擦回原瓦片'],['author2/20-angle.png','重开后转到侧面'],
  ['cross2/0.55-painted.png','绕过立柱'],['cross2/0.55-revealed.png','移开后检查留白'],['old2/03-weathered.png','旧工程里的路边磨损']
]
const pairs=[
  ['屋面上色','author2/04-top','author2/06-border'],
  ['擦除细部','author2/12-before','author2/13-erase'],
  ['检查背面','author2/03-back','author2/09-back'],
  ['移开立柱','cross2/0.55-painted','cross2/0.55-revealed'],
  ['交换位置','cross2/1.85-painted','cross2/1.85-revealed'],
  ['驿站门前','old2/02-ground','old2/03-weathered'],
  ['林间小径','old2/05-garden','old2/06-garden-edited']
]
const tracks=[['author2','从空地到重开','roof.zaojing','roof.glb'],['cross2','墙面换位与遮挡','0.55-wall.zaojing','1.85-wall.zaojing'],['old2','两个已有工程','mountain.zaojing','garden.zaojing','mountain.glb']]
for(const [id] of tracks){
 const log=JSON.parse(await readFile(join(base,id,'events.json'),'utf8'))
 assert.deepEqual(log.errors,[])
 const video=JSON.parse(await readFile(join(base,id,'video.json'),'utf8'))
 assert.equal(video.captured,Number(video.nb_frames))
}
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>造境 · 局部上色实录</title>
<style>
*{box-sizing:border-box}body{margin:auto;background:#11191a;color:#ecf2ef;font:18px/1.6 "Microsoft YaHei UI",sans-serif}
main{margin:auto;max-width:1330px;padding:36px}
h1,h2,h3,p{margin:0}p{color:#b9ccca}h1{font-size:44px;margin-bottom:4px}
a{color:#9be7c8;text-underline-offset:5px;margin-right:12px}section{margin-top:42px}
#grid,.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:22px}
#board{padding:48px 54px 38px;background:#182122}
#grid{margin-top:28px}
figure{margin:0;min-width:0}
figure img{height:300px;width:100%;object-fit:cover;display:block;border-radius:7px}
figure:first-child img{object-fit:contain;background:#11191a}
figcaption{font-size:21px;line-height:44px}
small{color:#9be7c8;font-weight:bold;padding-right:12px}
#frame{position:relative;overflow:hidden;width:100%;max-width:1024px;margin:auto}
#frame img{display:block;width:100%}#after,#line{position:absolute;left:0;top:0}#line{background:#fff;width:2px;height:100%}
input{width:100%;accent-color:#82dcb4}
button{font:inherit;background:#273435;border:none;border-radius:6px;color:inherit;margin:14px 8px 20px 0;padding:5px 18px;cursor:pointer}
button.active{background:#a8ecca;color:#152320}
video{width:100%;margin-top:14px}
.cards{font-size:16px;margin-top:18px}.cards a{display:block}
</style>
<div id="board"><h1>给屋顶添一条花边</h1><p>造境　/　局部上色　　真实编辑视口 · 从空工程到保存重开 · 软件 WebGL</p>
<div id="grid">${screenshots.map(([url,caption],i)=>`<figure><img src="${url}"><figcaption><small>0${i+1}</small>${caption}</figcaption></figure>`).join('')}</div></div>
<main>
<h2>拖动滑块，检查同一处细节</h2><p>左边是改动前，右边是改动后。检查背面时，两边应完全相同。</p>
<div id="modes">${pairs.map(([name])=>'<button>'+name+'</button>').join('')}</div>
<div id="frame"><img id="before"><img id="after"><div id="line"></div></div>
<input type="range" value="45" aria-label="对照位置">
<section><h2>原速操作与可编辑工程</h2>
<p>录屏保留真实等待和停顿。用局部上色工作台打开工程，按“确认采用”后可继续编辑。GLB 仅含笔迹，需与原场景对齐。</p>
<div class="cards">${tracks.map(([folder,title,...files])=>`<div><h3>${title}</h3><video controls preload="none" poster="${folder}/last.jpg" src="${folder}/review.mp4"></video>
<a href="${folder}/review.mp4">查看原速视频</a>${files.map(file=>'<a href="'+folder+'/'+file+'">'+file+'</a>').join('')}</div>`).join('')}</div></section>
<section><h2>本次验证范围</h2>
<p>面向地形与平面。翻到背面、缩放换位、移开立柱、放弃预览、撤销、存档重开和 GLB 回读均有记录。软件渲染存在明显延迟，曲面不会自动展开。主工作台尚未接入笔迹显示。</p></section>
</main><script>
const pairs=${JSON.stringify(pairs)}
const set=i=>{document.querySelector('#before').src=pairs[i][1]+'.png';document.querySelector('#after').src=pairs[i][2]+'.png';document.querySelectorAll('button').forEach((b,j)=>b.classList.toggle('active',i===j))}
document.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>set(i))
const slide=document.querySelector('input')
slide.oninput=()=>{document.querySelector('#after').style.clipPath='inset(0 0 0 '+slide.value+'%)';document.querySelector('#line').style.left=slide.value+'%'}
set(0);slide.oninput()
</script></html>`
const output=join(base,'看效果.html')
await writeFile(output,html)
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--disable-gpu','--disable-background-networking']})
try{
 const page=await browser.newPage({viewport:{width:1800,height:1440}})
 await page.goto(pathToFileURL(output).href)
 await page.locator('#board').screenshot({path:join(base,'局部上色.png')})
 for(const button of await page.locator('button').all()){
   await button.click()
   await page.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())))
 }
}finally{await browser.close()}
