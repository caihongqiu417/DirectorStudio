/** Local proof built from unmodified workbench captures and measurements. */
import {readFile,writeFile,access} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {strFromU8,unzipSync} from 'fflate'
import {start,reports} from './driver.mjs'

const coast='grade-coast/port/',old='roadbed-take02/',retry='grade-focus/',host='engines/grade-hosts/take02/'
const file=path=>readFile(join(reports,path))
const data=async path=>JSON.parse(await file(path+'.json'))
const world=async path=>JSON.parse(strFromU8(unzipSync(await file(path+'.zaojing'))['world.json']))
const [fresh]=await data('grade-coast/report')
const log=await data(retry+'trace'),trace=await data(old+'trace')
const engines=await data(host+'summary'),g=await data(old+'geometry'),samples=await data(old+'stations')
const [built,committed]=await Promise.all([world(coast+'reopened'),world(old+'reopened')])
assert.ok(!fresh.error&&Object.values(fresh.checks).every(Boolean)&&fresh.checks.rejectedWithoutChange)
assert.equal((await world(coast+'empty')).nodes.length,0)
assert.deepEqual(await world(coast+'weather'),await world(coast+'unchanged'))
assert.deepEqual(built,await world(coast+'grade'))
assert.notEqual(built.id,committed.id)
assert.deepEqual(committed,await world(old+'graded'))
assert.deepEqual(await world(old+'original'),await world(old+'discarded'))
assert.deepEqual(await world(retry+'approved'),await world(retry+'reopened'))
assert.ok(log.success&&!trace.failure&&!trace.errors.length)
const trials=await Promise.all(['banks','garden','gentle','ordinary','paint','port','restore','width']
  .map(id=>data('grade-model/final/text7-'+id)))
const actual=trials.filter(x=>x.metric?.pass).length
const quarry=await data('quarry-focus/trace')
assert.ok(quarry.success&&quarry.percent===31)
assert.deepEqual(await world('quarry-focus/discarded'),await world('grade-play-ui/quarry/weather'))
assert.deepEqual(await world('quarry-focus/reopened'),await world('quarry-focus/approved'))
assert.ok((await data('checks/installed-grade')).equal)
const [a,b]=[g.stages.before,g.stages.after]
for(const s of ['before','after']){
  const h=engines[s]
  assert.equal(h.worldId,committed.id)
  assert.ok(Object.values(h.run).every(Boolean)&&h.complete===h.original)
  assert.equal(samples[s].length,g.stages[s].stations)
  assert.equal(g.stages[s].misses+g.stages[s].missingKerb+g.stages[s].exposedTerrain,0)
}
const both=samples.before.map((row,i)=>[row.s,row.sdk[1],samples.after[i].sdk[1]])
const low=Math.floor(Math.min(...both.flatMap(x=>x.slice(1)))*2)/2
const high=Math.ceil(Math.max(...both.flatMap(x=>x.slice(1)))*2)/2
const curve=k=>both.map(([s,...y])=>[(1000*s/b.length).toFixed(2),(145-130*(y[k]-low)/(high-low)).toFixed(2)].join(',')).join(' ')
const values=both.map(row=>row.map(v=>+v.toFixed(4)))
const fmt=x=>x.toFixed(2),mm=x=>fmt(x*1000)+' mm'
const fig=(src,label)=>`<figure><a href="${src}"><img loading="eager" src="${src}" alt="${label}"></a><figcaption>${label}</figcaption></figure>`
const grid=(n,...figs)=>`<div class="grid n${n}">${figs.join('')}</div>`
const nav=(...xs)=>'<nav class="screen">'+xs.map(([src,text])=>`<a href="${src}">${text} ↗</a>`).join('')+'</nav>'
const vid=(src,img,label)=>`<figure><video controls playsinline preload="none" src="${src}.mp4" poster="${img}"></video><figcaption>${label}　<a href="${src}.mp4">原片 ↗</a></figcaption></figure>`
const shots=[['north','贴近路面'],['south','反向回望'],['curb','路缘与边坡'],['loading','仓库门口']]
const stats=(...pairs)=>'<div class="stats">'+pairs.map(([title,value])=>`<div><span>${title}</span><b>${value}</b></div>`).join('')+'</div>'
const compare=(a,b,key)=>fmt(a[key].value)+' → '+fmt(b[key].value)+'%'
const pageText=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file:; media-src file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>造境 · 海岸公路</title><style>
:root{color-scheme:dark;--text:#f2eddd;--dim:#abbbbb;--warm:#f5bb78;--cool:#78d1c3;--rule:#344347}*{box-sizing:border-box}
body{margin:0;background:#0f181d;color:var(--text);font:16px/1.68 "Microsoft YaHei UI",sans-serif}main{margin:auto;width:min(94%,1220px);padding:3em 0}
h1,h2,p,figure{margin:0}h1{font-size:clamp(32px,5vw,66px);letter-spacing:.035em;line-height:1.3}h2{font-size:clamp(21px,3vw,32px);line-height:1.45}
h2 small,header span{color:var(--warm);font-weight:600;margin-right:1em;letter-spacing:.13em;font-size:15px}section{border-top:1px solid var(--rule);padding-top:1.8em;margin-top:2em}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}
p,figcaption,footer,.stats span{color:var(--dim)}p{margin:.6em 0 1.05em;max-width:73em}
a{color:var(--cool);text-decoration:none}img,video{display:block;width:100%;border-radius:6px}figcaption{padding-top:6px;font-size:.9em}
.grid,.stats{display:grid;gap:1em;margin-top:1em}.n2{grid-template-columns:1fr 1fr}.n3,.stats{grid-template-columns:repeat(3,1fr)}.grid>*{min-width:0}
.stats{background:#1a292f;padding:1.2em;border-radius:8px}.stats span,.stats b{display:block}.stats b{color:var(--text);font:600 clamp(16px,2.2vw,27px)/1.5 "Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
nav,.modes{display:flex;gap:8px;flex-wrap:wrap;margin:1em 0}button,nav a{border:1px solid #395255;color:var(--cool);background:transparent;border-radius:5px;padding:.38em .8em;font:inherit;cursor:pointer}button[aria-pressed=true],button:hover,nav a:hover{color:#0f181d;background:var(--cool)}
.pair{position:relative;overflow:hidden;border-radius:7px;--ratio:50%}.pair img+img{position:absolute;inset:0;clip-path:inset(0 calc(100% - var(--ratio)) 0 0)}.pair input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:ew-resize}
.pair i{position:absolute;left:var(--ratio);top:0;bottom:0;width:2px;background:white;pointer-events:none}.pair i:after{content:"↔";position:absolute;left:-19px;top:46%;width:40px;padding:7px 0;text-align:center;background:#10191ce6;color:white;border-radius:30px;font-style:normal}.pair:focus-within{outline:2px solid var(--cool)}
.pair span{position:absolute;left:12px;top:12px;border-radius:5px;padding:3px 10px;background:#10191cc9;pointer-events:none}.pair span+span{left:auto;right:12px}
.chart{padding:14px 18px;margin-top:16px;background:#142329;border-radius:6px}.chart svg{display:block;width:100%;height:155px}
#station{width:100%;margin:0;accent-color:var(--cool)}output{font-variant-numeric:tabular-nums}.warm{color:var(--warm)}.cool{color:var(--cool)}
footer{border-top:1px solid var(--rule);margin-top:2em;padding-top:1em;font-size:.9em}
.paper{display:none}body.print{font-size:22px}.print main{width:94%;padding:2em 0}.print .screen{display:none}.print .paper{display:block}.print section{margin-top:1.25em;padding-top:1em}.print h2 small,.print header span{font-size:21px}.print .stats b{font-size:32px}.print .stats{padding:.8em 1.2em}
@media(max-width:740px){.grid,.stats{grid-template-columns:1fr}body{font-size:14px}header span{font-size:11px}main{padding-top:1.4em}.chart svg{height:90px}.modes button{font-size:13px}}
</style><main>
<header><span>造境　/　实机记录</span><span>海岸　·　聚落　·　跨引擎</span></header>
<h1>让公路穿过起伏的海岸</h1>
<p>在一条 110 米长、5 米宽的路上保留两端和两座仓库。只改这一条路的整平设置，核对脚下、路边和从另一头望回来的样子。</p>
<div class="screen"><div class="modes">${shots.map(([key,label],i)=>`<button type="button" data-photo="${key}" aria-pressed="${!i}">${label}</button>`).join('')}</div>
<div class="pair"><img id="after" alt="整平后" src="${old}after-north.png"><img id="before" alt="原版" src="${old}before-north.png"><i></i><span>原版</span><span>整平后</span><input type="range" min="0" max="100" value="50" aria-label="拖动对照原版与整平后"></div></div>
<div class="paper">${grid(2,fig(old+'before-north.png','原版　路面随山坡侧倾'),fig(old+'after-north.png','整平后　同一机位，保留两端标高'))}</div>
${stats(['最陡的纵坡',compare(a,b,'gradeLongPercent')],['左右横坡峰值',compare(a,b,'gradeCrossPercent')],['三端脚底最大高度差 · 对 SDK',mm(engines.before.designError.value)+' → '+mm(engines.after.designError.value)])}
<div class="chart screen">沿路中心的标高　<span class="warm">原版</span>　<span class="cool">整平后</span>　<span>纵向放大，范围 ${low} 到 ${high} 米</span>
<svg viewBox="0 0 1000 160" preserveAspectRatio="none"><polyline points="${curve(0)}" stroke="#f5bb78" fill="none" stroke-width="3"/><polyline points="${curve(1)}" stroke="#78d1c3" fill="none" stroke-width="3"/><path id="guide" stroke="#ffffff90" d="M0 0V160"/></svg>
<input id="station" aria-label="沿路测量位置" type="range" min="0" max="${both.length-1}" value="${Math.floor(both.length/2)}"><output id="readout"></output></div>
<div class="screen">${grid(2,vid(old+'before-walk',old+'before-start.jpg','原版 · 去程与回望'),vid(old+'after-walk',old+'after-start.jpg','整平后 · 去程与回望'))}</div>
${nav([old+'editing.mp4','从旧工程开始'],[old+'original.zaojing','原工程'],[old+'reopened.zaojing','整平后工程'],[old+'geometry.json','量测明细'],[old+'entrances.json','两座仓库入口'])}
<section><h2><small>01</small>从一张空地图开始</h2>
<p>新建另一份工程。先做海岸、铺路和搭两座仓库，再调到雨后下午。第一次整平时，10 米宽的路在起点贴着水线。工作台拦下请求，原稿未变。单独把路改窄到 5 米并确认后，重新预览整平。</p>
${grid(3,...[['empty','空白工作台'],['ground','做海岸地形'],['add','俯视白模和布局'],['weather','雨后光线与材质'],['shore','路边太靠近水线，保留原稿'],['grade','改窄后预览岸边和路面']].map(([key,label])=>fig(coast+key+'.jpg',label)))}
${nav([coast+'authoring.mp4','原速制作全程'],[coast+'weather.zaojing','调整前'],[coast+'selected.zaojing','只改宽度'],[coast+'reopened.zaojing','可编辑成品'],[coast+'exchange.zip','本次交换包'],[coast+'walk.json','双向试走'],['grade-coast/report.json','六轮请求'],['checks/grade-bank-study.md','岸边断差原因'],['checks/grade-shore-regression.md','岸边复测'],['checks/grade-shore-final.json','补测笔刷间隙'])}
<p class="screen">这份作品与页首工程独立保存。路肩仍有陡坡，从路上走向建筑时要另测。拍摄前一轮的 10 米临水整平稿不符合更新后的地形检查，请从本次调整前的工程继续。</p></section>
<section><h2><small>02</small>拓宽石板路时，先看客栈旁的变化</h2>
<p>从 5 米加宽到 6 米后，路边碰到固定地基。18% 的坡度上限无法满足。玩家可以放弃，或单独预览 ${log.percent}% 的方案。两次实际请求分别测试放弃和确认，再撤销、重做和重开。</p>
${grid(2,fig(retry+'original.jpg','原版　5 米宽，坡度上限 18%'),fig(retry+'alternative.jpg','备选　6 米宽，坡度上限 '+log.percent+'%'))}
${nav([retry+'retry.mp4','播放实际操作'],[retry+'conflict.jpg','查看拦截提示'],[retry+'discarded.zaojing','放弃后的工程'],[retry+'reopened.zaojing','重开的工程'],[retry+'trace.json','两次请求与结果'])}</section>
<section><h2><small>03</small>从另一侧复走，再交给三端</h2>
${grid(2,fig(old+'after-south.png','反向回望　远处仍有坡度变化'),fig(old+'after-loading.png','侧面检查　仓库和道路之间还有高差'))}
<p>沿页首道路双向各取 ${trace.walks[1].points} 点。导演片场、Unity 和 UE 在独立工程中导入、保存、重开。三个宿主各命中 ${engines.after.complete} 点，含重复端点。35° 坡角规则下，南仓可以直达，北仓仍受陡坡阻挡。</p>
${nav([old+'after-exchange.zip','三端所用交换包'],...[['pack','片场工程'],['unity','Unity 场景'],['project','UE 工程'],['ue','UE 关卡']].map(([k,title])=>[host+'after/'+engines.after.files[k].replaceAll('\\','/'),title]),[host+'summary.json','六次导入'],['engines/grade-hosts/README.md','重现方法'])}</section>
<section class="screen"><h2><small>04</small>换玩法与地图后再测</h2>
<p>真实界面从空白分别搭建三线、环路、花园和采石场。前三份完成整平、精修、双向试走和重开。采石场受地基限制，第一轮保留在拒绝画面。再打开同一份原稿，单独预览 31% 备选，核对放弃、确认和重开。另一次明确要求 31% 的空白创作中，建筑布局不同，单独留档。另用 33 个工程状态检查双方路线成本、资源可达性与检查点顺序。</p>
${grid(2,...[['lanes','route','多人对线'],['circuit','route','闭环竞速'],['gardens','grade','花园小路'],['quarry','failure','采石场 · 拒绝改动']].map(([id,f,label])=>fig('grade-play-ui/'+id+'/'+f+'.jpg',label)))}
${nav(['grade-play-ui/report.json','工作台报告'],['quarry-focus/retry.mp4','采石场 · 原稿重试'],['quarry-focus/reopened.zaojing','采石场 · 采用备选'],['grade-quarry/report.json','重新生成的另一份布局'],['checks/installed-grade.json','两版 SDK 安装复测'],['checks/grade-play.json','玩法规则数据'],['checks/grade-profile-study.json','15 组平滑试验'],['checks/grade-mesh-pair5.json','路面射线'],['checks/slope-study.md','坡角与台差实验'])}
<p>Qwen2.5-Coder 7B 在 RTX 5070 Ti Laptop 上处理八条局部编辑。最终 ${actual} / 8 份预览与预期工程逐字段一致。这里只测选中道路后的文字指令。点击下方可核对模型原始回复。</p>
${nav(...trials.map(t=>['grade-model/final/text7-'+t.case+'.json',t.request]))}</section>
<footer>全部画面来自造境工作台。几何与通行由独立 SDK 复算，三宿主为无图形碰撞测量。录屏保留模型等待，输出 30 帧每秒。路面平顺不代表每处路边都能走。</footer>
</main><script>
const one=s=>document.querySelector(s),rows=${JSON.stringify(values)}
document.querySelectorAll('[data-photo]').forEach(btn=>btn.onclick=()=>{
  document.querySelectorAll('[data-photo]').forEach(el=>el.setAttribute('aria-pressed',String(el===btn)))
  for(const key of ['before','after'])one('#'+key).src='${old}'+key+'-'+btn.dataset.photo+'.png'
})
one('.pair input').oninput=e=>one('.pair').style.setProperty('--ratio',e.target.value+'%')
const slider=one('#station')
slider.oninput=()=>{
  const [s,a,b]=rows[+slider.value]
  one('#guide').setAttribute('d','M'+(1000*slider.value/slider.max)+' 0V160')
  one('#readout').textContent='距起点 '+s.toFixed(2)+' 米　原版 '+a.toFixed(3)+' 米　整平后 '+b.toFixed(3)+' 米'
}
slider.oninput()
</script></html>`
const dest=join(reports,'道路整平.html')
await writeFile(dest,pageText)
const {browser,page,errors}=await start(2100,1200)
try{
  await page.goto(pathToFileURL(dest).href)
  const paths=await page.locator('a,video,video[poster]').evaluateAll(els=>els.flatMap(e=>[e.getAttribute('href'),e.getAttribute('src'),e.getAttribute('poster')].filter(Boolean)))
  for(const src of paths)await access(join(reports,src))
  for(const key of ['south','curb','loading','north']){
    await page.locator('[data-photo='+key+']').click()
    await page.evaluate(async()=>Promise.all([...document.images].map(img=>img.decode())))
    assert.ok((await page.locator('#after').getAttribute('src')).endsWith(key+'.png'))
  }
  await page.locator('#station').press('End')
  assert.match(await page.locator('#readout').innerText(),/110.00/)
  await page.locator('.pair input').press('Home')
  assert.equal(await page.locator('.pair').evaluate(e=>e.style.getPropertyValue('--ratio')),'0%')
  await page.evaluate(()=>document.body.classList.add('print'))
  await page.screenshot({path:join(reports,'道路整平.png'),fullPage:true})
  const next=await page.locator('section').first().boundingBox()
  await page.screenshot({path:join(reports,'道路同机位.jpg'),quality:94,clip:{x:0,y:0,width:2100,height:Math.floor(next.y)}})
  await page.evaluate(()=>document.body.classList.remove('print'))
  for(const width of [390,820,1366]){
    await page.setViewportSize({width,height:960})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  assert.deepEqual(errors,[])
  console.log('Review ready',paths.length,'local references')
}finally{await browser.close()}
execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-i','道路整平.png','-vf','scale=1040:-2','-q:v','2','道路整平预览.jpg'],{cwd:reports,windowsHide:true})
