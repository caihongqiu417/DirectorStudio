import {start,reports} from './driver.mjs'
import {access,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const root=reports
const at=name=>join(root,name)
const load=async name=>JSON.parse(await readFile(at(name),'utf8'))
const clips=[
  ['flora-start1/editing','01','从空白开始','地形、房屋、白模、光线和第一片花','flora-start1/06-species.jpg'],
  ['flora-spring1/detail','02','沿林缘精修','花树、石头、蕨类和单丛提取','flora-spring1/picked.jpg'],
  ['flora-ref2/reference','03','拿一张图来种','同一句话，三次上传、圈画、确认','flora-ref2/b-input.jpg'],
  ['flora-spring1/walk','04','春谷 · 沿路进村','沿石板路走近木屋，转身看山坡','spring-0-after.jpg'],
  ['flora-ridge1/walk','05','秋山 · 回头看','走过枫树和花野，回望山道','fall-0-after.jpg'],
  ['flora-start2/editing','06','重开空地图','第二次从零搭建，保留全部模型等待','flora-start2/13-mix.jpg'],
]
const steps=[
  ['flora-start1/00-empty.jpg','新地图','一句话，从空白开始'],
  ['flora-start1/03-block.jpg','先看布局','路在屋子的哪一侧'],
  ['flora-start1/06-species.jpg','圈出地面','点选缩略图，或说出品种'],
  ['flora-start1/10-thin.jpg','再调疏密','394 丛减到 219 丛，留下的都没挪位'],
  ['flora-spring1/picked.jpg','选中花冠','可以单独编辑这一丛'],
  ['spring-0-after.jpg','回到路边','走进去，再从背面看'],
]
const duration=await Promise.all(clips.map(async([path])=>(await load(path+'-time.json')).duration))
const refs=(await load('flora-ref2/trace.json')).samples
assert.equal(refs.length,3)
assert.ok(refs.every(s=>s.expected===s.actual))
const evidence=await load('flora-audit.json')
assert.equal(evidence.stats.matched,192)
const credits=[
 ['春谷工程','flora-spring1/reopened.zaojing'],['秋山工程','flora-ridge1/reopened.zaojing'],
 ['春谷交换包','flora-spring1/garden.zip'],['秋山三端实测包','flora-autumn1/garden.zip'],
 ['片场场景包','engines/flora-hosts/Garden.directorpack'],['三端读回记录','engines/flora-hosts/host-summary2.json'],
 ['逐点复核','flora-audit.json'],['透明叶片像素历史','flora-debug01/renderdoc.json'],
 ['11 份旧工程','checks/grove-study.json'],['开发包','sdk/director-studio-world-sdk-0.1.0.tgz'],
 ['仅核心','sdk/core/director-studio-world-sdk-0.1.0-core.0.tgz'],
]
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>造境 · 花野实录</title><style>
*{box-sizing:border-box}body{margin:0 auto;max-width:1550px;padding:0 4.5vw 90px;color:#f3eee6;background:#131816;font:16px/1.6 system-ui,"Microsoft YaHei",sans-serif}a{color:#f5c58a;text-decoration:none}button{font:inherit;background:none;padding:6px 13px;border:1px solid #465047;border-radius:7px;color:#eee8dd;cursor:pointer}button[aria-pressed=true]{background:#eec484;color:#22251e;border-color:#eec484}button:hover,a:hover{color:#ffe3b2;border-color:#eec484}button[aria-pressed=true]:hover{color:#212310}
main,section{margin-top:48px}nav,header,.row,.modes{display:flex;flex-wrap:wrap;align-items:center;gap:10px}nav{padding:19px 0;border-bottom:1px solid #474b41;font-size:14px}nav a{padding:3px 9px}nav strong{margin-right:auto;letter-spacing:.14em;color:#ffc783}header{justify-content:space-between;align-items:flex-end}
h1,h2,p,h3,figure{margin:0}h1,h2{font-family:Georgia,"Songti SC",SimSun,serif;font-weight:600;line-height:1.27}h1{font-size:clamp(34px,4vw,63px)}h2{font-size:clamp(24px,2.7vw,36px);margin-bottom:8px}p{color:#b7c1b5;margin:8px 0 18px;max-width:72em}h3{font-size:18px}small,.meta{color:#b2bdb0;font-size:14px}.row{margin:16px 0}.row .meta{margin-left:auto}
#stage{position:relative;aspect-ratio:16/9;overflow:hidden;background:#060908;border-radius:9px;--cut:40%}#stage img{position:absolute;inset:0;width:100%;height:100%}#early{clip-path:inset(0 calc(100% - var(--cut)) 0 0)}#bar{position:absolute;left:var(--cut);top:0;height:100%;width:2px;background:white;box-shadow:0 0 6px #000}#bar::after{position:absolute;content:'↔';background:#fbf5e9;color:#141b16;border-radius:50%;top:50%;transform:translate(-50%,-50%);padding:4px 11px;font:23px/32px sans-serif}#stage input{position:absolute;opacity:0;margin:0;inset:0;width:100%;height:100%;cursor:ew-resize}#stage:focus-within{outline:3px solid #ffe0a3}.flag{position:absolute;padding:5px 11px;border-radius:5px;background:#151713c9;font-size:14px;top:13px}.a{left:14px}.b{right:14px}
.steps,.films{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px 16px}.steps img,.films video{display:block;width:100%;background:#070a09;aspect-ratio:16/9;object-fit:cover;border-radius:7px}figcaption{padding:8px 0}figcaption strong{display:block;font-size:18px}figcaption b{color:#f5bc78;margin-right:10px;font:14px monospace}.films figcaption a{float:right}.links{display:flex;gap:10px;flex-wrap:wrap}.links a{border:1px solid #485347;border-radius:6px;padding:8px 14px}.links a:hover{border-color:#f5bc78}
details{padding:17px 0;border-top:1px solid #474d45}summary{cursor:pointer;color:#f5d8ad}.story{display:none}.sheet .story{display:block}.sheet .ui{display:none}.sheet{max-width:none;padding:45px 56px}.sheet .steps{gap:26px}.sheet #process{margin-top:0}.sheet .steps{grid-template-columns:repeat(2,minmax(0,1fr))}.sheet figcaption strong{font-size:30px;display:inline}.sheet figcaption small{font-size:24px;margin-left:28px}.sheet figcaption b{font-size:20px}.sheet h1{margin:10px 0 30px}
@media(max-width:940px){.steps,.films{grid-template-columns:repeat(2,minmax(0,1fr))}.row .meta{margin-left:0}}
@media(max-width:640px){.steps,.films{grid-template-columns:1fr}main,section{margin-top:28px}nav{gap:3px}nav a{padding:2px 5px;font-size:12px}.row,.modes{gap:5px}button{font-size:14px;padding:5px 9px}body{font-size:15px}.flag{top:6px;font-size:11px}.a{left:6px}.b{right:6px}}
</style></head><body>
<nav class="ui"><strong>造境　/　实机手记</strong><a href="#process">过程</a><a href="#play">录像</a><a href="#proof">数据与工程</a></nav>
<main class="ui"><header><h1>从一笔地表到一片花野</h1>
<div class="modes"><button id="fall">秋山</button><button id="spring">春谷</button></div></header>
<p>拖动白线看花草如何改变近景。每组使用同一机位、光线和风动时刻。春谷还可以对照补林带前的草坡。</p>
<div id="stage"><img id="late" alt="精修后" src="fall-0-after.jpg"><img id="early" alt="精修前" src="fall-0-before.jpg"><div id="bar"></div><span id="was" class="flag a">种植前</span><span class="flag b">精修后</span><input aria-label="拖动对比原图与精修版" type="range" value="40" min="0" max="100"></div>
<div class="row" id="angles">${['花间','路口','回望','贴近草叶'].map((label,i)=>'<button data-n="'+i+'">'+label+'</button>').join('')}<span class="meta">第 4 秒　·　1920 × 1080　·　<a id="still" target="_blank">查看原帧 ↗</a></span></div>
<div class="row"><button id="mode">比较整次精修</button><a id="project">下载当前工程 ↓</a></div></main>
<section id="process"><h2 class="ui">春谷，从空地图开始</h2><p class="ui">点开图片看完整界面。先规划，再摆放，最后回到行走高度。</p><h1 class="story">造境　/　春谷花野</h1>
<div class="steps">${steps.map(([src,label,desc],i)=>'<figure><a href="'+src+'"><img src="'+src+'" alt="'+label+'"></a><figcaption><strong><b>0'+(i+1)+'</b>'+label+'</strong><small>'+desc+'</small></figcaption></figure>').join('')}</div></section>
<section id="play" class="ui"><h2>沿着制作过程走一遍</h2><p>本机工作台原速录屏，保留模型等待。前两段属于同一工程，第六段是独立复测。</p>
<div class="films">${clips.map(([path,no,label,desc,poster],i)=>'<figure><video preload="none" controls playsinline poster="'+poster+'" src="'+path+'.mp4"></video><figcaption><a href="'+path+'.mp4">'+Math.round(duration[i])+' 秒 ↗</a><strong><b>'+no+'</b>'+label+'</strong><small>'+desc+'</small></figcaption></figure>').join('')}</div></section>
<section id="proof" class="ui"><h2>实测与工程下载</h2>
<p>录像和静帧来自实际三维场景。浏览器保留风动和逆光效果，静态交换包保留几何、顶点色和对象编号。</p>
<details open><summary>图里的花能选对吗？</summary><p>两处红花和一张银芒图，在同一组目标上单独测试。文字点名品种命中 3/3，视觉模型直接选中 3/3，先描述再规划命中 2/3，误认了一次背景紫花。工作台单图圈种复测 3/3。样本仅含两类植物，推广到其他照片还需复测。<a href="flora-ref2/trace.json">实测记录 ↗</a></p></details>
<details><summary>隔着树叶能选准哪一丛？</summary><p>在春谷和秋山的八个视角，对比单击与三维笔迹。修正前 192 个花丛内部采样点有 14 个被前景树冠误选，修正后 192 个一致。密度变化沿用原位置，移动地形或改变周围物体可能导致让位。</p></details>
<details><summary>三个宿主保留了什么？</summary><p>在秋山添加检查机位前导出的同一份场景里，导演片场、Unity 和 UE 都找回了 1511 丛、12 个花草原型和双面顶点色。无图形模式未测各端实际光照、帧率和动态风。地表与花根高度差最大约 1.76 厘米。</p></details>
<p>要继续编辑，下载工程，在造境里点“打开工程”，预览后再确认。</p><div class="links">${credits.map(([label,path])=>'<a href="'+path+'">'+label+' ↗</a>').join('')}</div></section>
<script>
let season='fall',angle=0,plain=false
const el=id=>document.getElementById(id)
function set(){
 const prefix=season+'-'+angle+'-'
 el('early').src=prefix+(plain?'plain':'before')+'.jpg'
 el('late').src=prefix+'after.jpg'
 el('still').href=el('late').getAttribute('src')
 el('project').href=(season==='fall'?'flora-ridge1':'flora-spring1')+'/reopened.zaojing'
 el('was').textContent=plain?'精修前':'种植前'
 el('mode').hidden=season==='fall'
 el('mode').textContent=plain?'只比较花草':'比较整次精修'
 for(const id of ['fall','spring'])el(id).setAttribute('aria-pressed',String(season===id))
 document.querySelectorAll('[data-n]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.n===angle)))
}
for(const id of ['fall','spring'])el(id).onclick=()=>{season=id;plain=false;set()}
document.querySelectorAll('[data-n]').forEach(b=>b.onclick=()=>{angle=+b.dataset.n;set()})
el('mode').onclick=()=>{plain=!plain;set()}
document.querySelector('input').oninput=e=>el('stage').style.setProperty('--cut',e.target.value+'%')
document.querySelectorAll('video').forEach(v=>v.onplay=()=>document.querySelectorAll('video').forEach(other=>{if(other!==v)other.pause()}))
set()
</script></body></html>`

const file=at('花野实录.html')
await writeFile(file,html)
const {browser,page,errors}=await start(1480,960)
try{
  await page.goto(pathToFileURL(file).href,{waitUntil:'domcontentloaded'})
  const paths=await page.evaluate(()=>Array.from(document.querySelectorAll('a[href],img[src],video[src]'),n=>n.getAttribute('href')||n.getAttribute('src')))
  for(const link of paths)if(link&&!link.startsWith('#'))await access(at(link))
  for(const season of ['fall','spring']){
    await page.locator('#'+season).click()
    for(let i=0;i<4;i++){
      await page.locator('[data-n="'+i+'"]').click()
      for(const id of ['#early','#late'])await page.locator(id).evaluate(el=>el.decode())
      assert.ok((await page.locator('#late').getAttribute('src')).includes(season+'-'+i))
    }
  }
  await page.locator('#mode').click()
  await page.locator('#early').evaluate(el=>el.decode())
  await page.locator('input').focus()
  await page.keyboard.press('End')
  assert.equal(await page.locator('#stage').evaluate(el=>el.style.getPropertyValue('--cut')),'100%')
  for(const [i,clip] of clips.entries()){
    const actual=await page.locator('video').nth(i).evaluate(async v=>{
      v.muted=true
      await v.play()
      await new Promise(resolve=>v.requestVideoFrameCallback(resolve))
      v.pause()
      return v.duration
    })
    assert.ok(Math.abs(actual-duration[i])<.1,clip[0])
  }
  for(const width of [390,820,1366]){
    await page.setViewportSize({width,height:960})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  await page.setViewportSize({width:2100,height:1200})
  await page.evaluate(()=>{document.body.classList.add('sheet');window.scrollTo(0,0)})
  await page.evaluate(()=>Promise.all(Array.from(document.querySelectorAll('.steps img'),i=>i.decode())))
  await page.screenshot({path:at('花野过程图.png'),fullPage:true})
  assert.deepEqual(errors,[])
  console.log(paths.length,'linked items',duration,'seconds')
}finally{await browser.close()}
execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-i','花野过程图.png','-vf','scale=1080:-2','-q:v','2','花野过程图.jpg'],{cwd:root,windowsHide:true})
