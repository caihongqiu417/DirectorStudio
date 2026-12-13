import {readFile,writeFile,access} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {start,reports as dir} from './driver.mjs'
const at=path=>join(dir,path),load=async path=>JSON.parse(await readFile(at(path),'utf8'))
const sources=[
 ['table-start02','山道旁的收发处','空白场地、山谷、道路、木客栈、圈画花树和桌上陈列。','room.zip','reopened','placed.png','checked'],
 ['table-ref01','同一句话，参考图左右翻转','使用另一幅作品的正面和镜像作参考。选中桌子后，看三件物品的次序。',null,'a-furnished','a-result.png'],
 ['table-legacy02','客栈旧桌上的一盏灯','旧工程保持原位，预览跟随，再移桌、转向、撤销和重做。','room.zip','reopened','close.png','checked'],
 ['table-import01','两层展台，三件摆设','导入原创模型，转动检查，让花瓶与水壶分别落在高低两面。','exchange.zip','reopened','12-front.png','first'],
]
const panels=[
 ['00-empty','01-ground','02-layout','03-layout','04-light','05-flowers','panel-vase','07-compare','09-ai','10-protected','11-shift','12-finished'],
 ['a-view','a-preview','b-preview','b-result'],['01-handplaced','02-attach','10-protected','11-shift'],['01-model','05-stand','07-original','14-reopened']
]
const stamp=t=>Math.floor(t/60)+'∶'+String(Math.floor(t%60)).padStart(2,'0')
let cards='',checks=''
const fileLink=(p,title)=>'<a href="'+p+'">'+title+' ↗</a>'
for(const [i,[path,title,note,zip,project,poster,audit]] of sources.entries()){
  const clip=i===1?'reference':'editing',clock=await load(path+'/'+clip+'-time.json'),trace=await load(path+'/trace.json')
  assert.equal(trace.pass??trace.ok,true)
  const marks=panels[i].map(name=>{
    const step=trace.steps.find(s=>s.name===name)
    if(!step)return ''
    const time=Math.max(0,step.at/1000-clock.frames[0].t-.45)
    return '<button data-time="'+time.toFixed(2)+'">'+stamp(time)+'　'+name.split('-').slice(1).join(' ')+'</button>'
  }).join('')
  const captions=['空白','地形','客栈与道路','白模','光线','圈种','挑模型','预览','文字布置','锁定','移动','重做','上传图','第一次','换方向','成景','旧物件','原位关联','锁定','移动','导入','空台','对照','重开']
  const names=panels[i].map((n,k)=>captions[[0,12,16,20][i]+k])
  let k=0
  const chapters=marks.replace(/(　)[^<]+/g,()=> '　'+names[k++])
  const links=[fileLink(path+'/'+project+'.zaojing','可编辑工程'),fileLink(path+'/'+clip+'.mp4','原速录像'),fileLink(path+'/trace.json','操作记录')]
  if(zip)links.push(fileLink(path+'/'+zip,'场景包'))
  if(i===1)links.push(fileLink(path+'/b-furnished.zaojing','镜像工程'))
  if(i===3)links.push(fileLink(path+'/stand.glb','原创展台'))
  if(audit){
    const report=await load(path+'/'+audit+'.json')
    assert.equal(report.failed+report.siblingCrossings,0)
    links.push(fileLink(path+'/'+audit+'.json','接触数据'))
    checks+=report.rows.map(r=>'<tr><td>'+r.parent.name+'</td><td>'+r.child.name+'</td><td>'+(r.mesh.minDistance*1000).toFixed(3)+'</td><td>'+r.mesh.transverse+'</td><td>'+(r.load.support.centroidMargin*1000).toFixed(1)+'</td></tr>').join('')
  }
  cards+='<article><div class="label">0'+(i+1)+'　/　'+stamp(clock.duration)+'</div><h2>'+title+'</h2><p>'+note+'</p><video controls preload="none" poster="'+path+'/'+poster+'" src="'+path+'/'+clip+'.mp4"></video><div class="chapters">'+chapters+'</div><div class="links">'+links.join('')+'</div></article>'
}
const names=['明确写出顺序 · 7B','直接看图 · 2B','先看图，再摆放 · 2B → 2B','先看图，再摆放 · 2B → 7B']
let scores=''
for(const [i,mode] of ['text7','joint2','split2','split7'].entries()){
  const set=await Promise.all(['a','b','c','d'].map(key=>load('table-vision04/'+mode+'-'+key+'.json')))
  const good=set.filter(x=>x.metric?.pass).length
  const count=k=>set.reduce((s,x)=>s+(x.metric?.[k]??0),0)
  scores+='<tr><td>'+names[i]+'</td><td>'+good+' / 4</td><td>'+count('correct')+' / 12</td><td>'+count('wrongSide')+'</td><td>'+count('missing')+' / '+count('extra')+'</td></tr>'
}
const pair=(a,b,l,r)=>'<section class="pair">'+[[a,l],[b,r]].map(([url,label])=>'<figure><a href="'+url+'"><img loading="lazy" src="'+url+'" alt="'+label+'"></a><figcaption>'+label+'</figcaption></figure>').join('')+'</section>'
const walking=process.env.TABLE_WALK
if(walking&&!/^[a-zA-Z0-9_-]+$/.test(walking))throw Error('Use a directory name within MAP_REPORTS')
const walks=walking?'<h2>从桌子两边走近</h2><p>打开保存的山道工程，沿相反方向走近同一张桌子，低头看摆件，再转向路边。保留工作台实际移动速度。</p><section class="pair">'+
  ['front','reverse'].map((key,i)=>'<figure><video controls preload="none" poster="'+walking+'/'+key+'-stop.jpg" src="'+walking+'/'+key+'.mp4"></video><figcaption>'+
    fileLink(walking+'/'+key+'.mp4',i?'从背面走近':'从正面走近')+'</figcaption></figure>').join('')+'</section>':''
const path='桌上布景.html'
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>造境 · 桌上布景</title><style>
*{box-sizing:border-box}body{background:#171916;color:#f3efe3;font:15px/1.67 "Microsoft YaHei",sans-serif;margin:0}
main{width:min(1320px,92%);margin:32px auto 84px}header,.links,.chapters{display:flex;flex-wrap:wrap;gap:14px;align-items:center}header{justify-content:space-between;padding:10px 0 22px;border-bottom:1px solid #454845}h1,h2{font-weight:560;line-height:1.28}h1{font-size:clamp(38px,5vw,68px);margin:34px 0 12px}h2{font-size:24px;margin:10px 0}p,figcaption{color:#bfc0b8;margin:8px 0 16px}a,.label,header{color:#efbd7b;text-decoration:none}a:hover{text-decoration:underline}.label{letter-spacing:.13em;font-size:13px}
video,img{width:100%;display:block;border-radius:7px}video{aspect-ratio:16/9;background:black}.pair,.cards{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:16px 0}figure{margin:0;min-width:0}figcaption{text-align:center;font-size:14px}article{padding:22px 0;border-top:1px solid #474b43;min-width:0}.links{font-size:14px}.chapters{gap:6px;margin:13px 0}button{border:1px solid #474b43;color:inherit;background:#252923;padding:6px 10px;border-radius:5px;cursor:pointer}button:hover{border-color:#efbd7b}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}td,th{text-align:left;border-bottom:1px solid #42463f;padding:10px 12px}th{color:#efbd7b}details{margin:26px 0;padding:18px;background:#222520;border-radius:9px;overflow:auto}summary{cursor:pointer}tr:hover{background:#30342c}.compare{position:relative;overflow:hidden;touch-action:pan-y;cursor:ew-resize}.compare:after{content:'';position:absolute;left:var(--mark,50%);top:0;bottom:0;width:2px;background:#fff9de;pointer-events:none}.compare img:last-of-type{position:absolute;inset:0;clip-path:inset(0 50% 0 0)}input{width:100%;accent-color:#edbc78}nav{display:flex;justify-content:space-between;color:#e6d9c2;margin:9px 0}@media(max-width:850px){.cards,.pair{grid-template-columns:1fr}td,th{padding:5px;font-size:12px}}
</style></head><body><main>
<header>造境　 /　实机创作记录　 ·　 2026.12.12 <a href="#watch">看四段操作录像 ↓</a></header>
<h1>从一张空桌开始</h1>
<p>拖动滑块，看看转动桌子后油灯、书、木碗和瓷瓶怎么跟着走。两张图使用同一个机位。</p>
<div class="compare"><img src="table-start02/shifted.png" alt="移动并转向"><img src="table-start02/placed.png" alt="原位"></div>
<input aria-label="比较原位和移动后" type="range" min="0" max="100" value="50"><nav><span>原位</span><span>右移 0.3 米，转向 28°</span></nav>
<h2>一张图翻过来，摆件也要换边</h2>
<p>先看展台实拍，再看同一句话在另一张桌上的摆放。点击图片可放大。</p>
${pair('table-vision04/a.png','table-vision04/b.png','输入 · 正面实拍','输入 · 同一画面水平翻转')}
${pair('table-ref01/a-result.png','table-ref01/b-result.png','结果 · 瓷瓶、木碗、水壶','结果 · 水壶、木碗、瓷瓶')}
<details><summary>查看四种模型方案的 16 次结果</summary><p>含背面与背面镜像。两张同名桌换位，检查实际位置和其他物件。文字组明确提供物件与顺序。背面镜像里，两次 2B 把碗错换成桶。这组结果只适用于这批输入。</p><table><tr><th>本机方案</th><th>全对</th><th>正确件数</th><th>错侧</th><th>漏 / 多</th></tr>${scores}</table></details>
<h2 id="watch">操作实录</h2><p>各段都保留原速和等待时间。点时间标签可以跳到对应步骤。</p><div class="cards">${cards}</div>
${walks}
<h2>进屋以后</h2>
${pair('table-legacy02/before.png','table-legacy02/shifted.png','旧工程 · 原来的灯','原机位 · 添三件，挪动茶桌')}
${pair('table-legacy02/close.png','table-legacy02/rear.png','从前面看','绕到另一边')}
<details><summary>实测 11 对模型接触与导出</summary><p>直接读取三个场景包里的网格。最后一列是按 2 毫米容差估算的支撑范围内余量。木碗底面不平，不能据此保证刚体稳定。</p>
<table><tr><th>放在哪里</th><th>物品</th><th>最近距离 mm</th><th>横穿</th><th>余量 mm</th></tr>${checks}</table></details>
<p>双层展台已在 Unity、导演片场和 Unreal 的独立测试工程中无画面导入并保存。这里的图片和录像均来自造境工作台的三维渲染。</p>
</main><script>
const slider=document.querySelector('input'),photo=document.querySelector('.compare')
slider.oninput=()=>{photo.style.setProperty('--mark',slider.value+'%');photo.lastElementChild.style.clipPath='inset(0 '+(100-slider.value)+'% 0 0)'}
function slide(e){const rect=photo.getBoundingClientRect();slider.value=100*(e.clientX-rect.x)/rect.width;slider.oninput()}
photo.onpointerdown=e=>{photo.setPointerCapture(e.pointerId);slide(e)}
photo.onpointermove=e=>{if(photo.hasPointerCapture(e.pointerId))slide(e)}
for(const b of document.querySelectorAll('button'))b.onclick=()=>{const v=b.closest('article').querySelector('video');v.currentTime=+b.dataset.time;v.play()}
for(const v of document.querySelectorAll('video'))v.onplay=()=>{for(const other of document.querySelectorAll('video'))if(v!==other)other.pause()}
</script></body></html>`
for(const [,name] of html.matchAll(/(?:src|poster|href)="(?!#)([^"]+)"/g))await access(at(name))
await writeFile(at(path),html)
const {page,browser,snap,errors}=await start(1440,900)
try{
  await page.goto(pathToFileURL(at(path)).href)
  await page.locator('input').fill('34')
  await page.evaluate(()=>window.scrollTo(0,0))
  await snap('table-review')
  assert.equal(await page.locator('video').count(),walking?6:4)
  for(const panel of await page.locator('article').all()){
    await panel.locator('button').first().click()
    const v=panel.locator('video')
    await v.evaluate(video=>new Promise((resolve,reject)=>{
      if(video.readyState>=2)return resolve()
      video.onloadeddata=resolve;video.onerror=reject
    }))
    await v.evaluate(video=>video.pause())
  }
  for(const video of await page.locator('figure video').all()){
    await video.evaluate(async v=>{await v.play();v.pause()})
  }
  await page.setViewportSize({width:395,height:850})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  const chapterCount=await page.locator('button').count()
  const shots=[
    ['从空工程开始','table-start02/00-empty.jpg'],['用一句话做山谷','table-start02/01-ground.jpg'],
    ['检查道路和楼体','table-start02/03-layout.jpg'],['圈画种树与花草','table-start02/05-flowers.jpg'],
    ['导入自己的模型','table-import01/02-rotate.jpg'],['两层台面分别摆放','table-import01/12-front.png'],
    ['上传参考图','table-ref01/a-view.jpg'],['预览，决定是否写入','table-ref01/a-preview.jpg'],
    ['参考图原方向','table-ref01/a-result.png'],['同一张图水平翻转后','table-ref01/b-result.png'],
    ['旧工程，保留原位','table-legacy02/before.png'],['移动桌子，四件物品跟随','table-legacy02/shifted.png']
  ]
  await page.setViewportSize({width:2320,height:1600})
  await page.setContent('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>*{box-sizing:border-box}body{background:#151916;color:#fff5e6;margin:0;padding:54px 64px 48px;font:26px "Microsoft YaHei"}header{display:flex;justify-content:space-between;align-items:baseline;font-size:50px;font-weight:650;margin-bottom:32px}header span{font-weight:400;letter-spacing:3px;font-size:24px;color:#baafa1}div{display:grid;grid-template-columns:1fr 1fr;gap:26px}figure{margin:0}img{display:block;width:100%;aspect-ratio:16/9;object-fit:contain;background:#0c0c0c}figcaption{padding:14px 0 5px}b{color:#edb571;padding-right:18px}</style></head><body><header>造境　/　从空工程到桌上布景<span>工作台实拍　 ·　 2026.12.12</span></header><div>'+shots.map(([label,p],i)=>'<figure><img src="'+pathToFileURL(at(p)).href+'"><figcaption><b>'+String(i+1).padStart(2,'0')+'</b>'+label+'</figcaption></figure>').join('')+'</div></body></html>')
  await page.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())))
  await page.screenshot({path:at('桌上布景过程图.png'),fullPage:true})
  assert.deepEqual(errors,[])
  console.log(path,chapterCount,'chapters')
}finally{await browser.close()}
