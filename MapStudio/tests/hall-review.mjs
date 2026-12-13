/** A linked local proof sheet. All photographs come from real workbench
 * sessions. Keep the fresh build and the author revisiting an old map apart. */
import assert from 'node:assert/strict'
import {access,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {strFromU8,unzipSync} from 'fflate'
import {start,reports} from './driver.mjs'

const fresh=(process.argv[2]||'hall-live-v2')+'/',a=fresh+'port/',walk=(process.argv[3]||'hall-walk-v2')+'/'
const b=(process.argv[4]||'dock-shift01')+'/',exp='dock-export02/',host='engines/hall-hosts/'
const load=f=>readFile(join(reports,f))
const data=async f=>JSON.parse(await load(f+'.json'))
const project=async f=>JSON.parse(strFromU8(unzipSync(await load(f+'.zaojing'))['world.json']))
const [entry]=await data(fresh+'report')
assert.ok(!entry.error&&Object.values(entry.checks).every(Boolean))
const made=await project(a+'reopened'),dressed=await project(b+'reopened')
assert.deepEqual(made,await project(a+'selected'))
assert.deepEqual(made,await project(walk+'restored'))
assert.deepEqual(dressed,await project(b+'dressed'))
assert.deepEqual(await project(b+'graded'),await project(b+'discarded'))
assert.notEqual(made.id,dressed.id)
const audit=await data(b+'audit'),measured=await data(exp+'receipt'),probe=await data(exp+'passage')
const delta=(await data(host+'delta')).headline
const summary=(await data(host+'after/summary')).summary
assert.equal(measured.world,dressed.id)
assert.equal(summary.worldId,dressed.id)
assert.deepEqual(dressed,await data('engines/dock-v2/exchange/world'))
assert.deepEqual(made,await data('engines/hall-v2/exchange/world'))
assert.ok(delta.sameProbes&&delta.rows===measured.steps&&delta.newPeak.metres<delta.oldPeak.metres)
assert.equal(summary.validation.errors+summary.validation.warnings,0)
assert.deepEqual((await data(b+'receipt')).errors,[])
assert.equal(audit.cameraCount,dressed.cameras.length)
const grade=await data('checks/ground-final')
assert.equal(grade.graded.summary.airGaps+grade.graded.summary.buriedTops,0)
assert.equal(audit.walks.length,5)
const trials=['port','east','wood','tea','glass','road','exhibit']
const catalog=await Promise.all(trials.map(t=>data('building-intent/catalog/text7-'+t)))
const passed=catalog.filter(r=>r.metric?.pass).length
const failures=catalog.filter(r=>!r.metric?.pass)
const weak=failures.length?'未通过项在下方链接标出。':''
const speeds=catalog.map(r=>r.elapsedSec).filter(Number.isFinite)
const timings={}
for(const src of [a+'authoring',walk+'walking',b+'editing',b+'walk']){
 const timing=await data(src+'-time')
 const seconds=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',join(reports,src+'.mp4')],{windowsHide:true,encoding:'utf8'}).trim())
 assert.ok(Math.abs(timing.duration-seconds)<.04)
 timings[src]=seconds
}

const link=(path,t)=>'<a href="'+path+'">'+t+'</a>'
const nav=(...links)=>'<nav>'+links.map(([file,t])=>link(file,t)).join('')+'</nav>'
const img=(path,title)=>'<figure>'+link(path,'<img alt="'+title+'" src="'+path+'">')+'<figcaption>'+title+'</figcaption></figure>'
const grid=(n,...x)=>'<div class="grid cols'+n+'">'+x.join('')+'</div>'
const section=(num,h,text)=>'<header><i>'+num+'</i><div><h2>'+h+'</h2><p>'+text+'</p></div></header>'
const video=(path,poster,h)=>'<div><video controls preload="none" poster="'+poster+'" src="'+path+'.mp4"></video>'+link(path+'.mp4',h+'　·　'+timings[path].toFixed(1)+' 秒')+'</div>'
const css=`
*{box-sizing:border-box}body{margin:0;background:#101919;color:#f2f1e9;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:17px;line-height:1.62}
main{margin:auto;max-width:1560px;padding:3.8vw}h1,h2,p,figure{margin:0}h1{font-size:clamp(31px,4vw,64px);line-height:1.35;letter-spacing:.04em}
h2{font-size:1.65em;line-height:1.4}p,figcaption{color:#bfcbc6}b{color:#f5e5c0}small,i{color:#ffc277;font-weight:600;font-style:normal;letter-spacing:.14em}small{font-size:.86em}
.intro{display:flex;align-items:flex-end;justify-content:space-between;gap:5%;padding:12px 0 26px}.intro p{max-width:42%}
a{color:#ffc57f;text-decoration:none}a:hover{text-decoration:underline}figure a{display:block}img,video{width:100%;display:block;aspect-ratio:16/9;object-fit:contain;background:#0b1112;border-radius:8px}
.grid{display:grid;gap:18px}.cols2{grid-template-columns:repeat(2,1fr)}.cols3{grid-template-columns:repeat(3,1fr)}.cols4{grid-template-columns:repeat(4,1fr)}
figcaption{font-size:.93em;padding:9px 0}header{display:flex;align-items:baseline;gap:16px;border-top:1px solid #425252;padding:23px 0 16px;margin-top:30px}
header i{font-size:1.18em}header p{margin-top:5px}nav{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}
nav a{padding:6px 16px;border:1px solid #7f683f;border-radius:25px;font-weight:500}
.strip{padding:16px 25px;background:#1c2b2b;border-radius:9px;margin:13px 0}.strip strong{font-size:1.6em;color:#ffce8c;font-weight:500;display:block}
video{margin-bottom:8px}footer{margin-top:23px;color:#a7b7b7;font-size:.87em} .print main{max-width:none;padding:66px 82px;font-size:27px}.print .web{display:none}
.print figure img{border-radius:4px}.print header{margin:22px 0 0;padding:22px 0}.print .intro p{max-width:50%}.print .grid{gap:30px}
@media(max-width:860px){.grid{grid-template-columns:1fr 1fr}.intro{display:block}.intro p{max-width:100%}main{padding:22px}header{gap:9px}h2{font-size:1.3em}}
@media(max-width:600px){.grid{grid-template-columns:1fr}.intro p{margin-top:16px}}
`
const stats=(...pairs)=>'<div class="strip">'+grid(pairs.length,...pairs.map(([t,v])=>'<div>'+t+'<strong>'+v+'</strong></div>'))+'</div>'
const mm=v=>(1000*v).toFixed(2)
const raw='工作台原速录制，模型等待和保存过程均保留。'
const sheet=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>潮线以西 · 宽门高窗</title><style>${css}</style><main>
<small>造境　／　实机编辑记录　　 2026.12.12</small>
<div class="intro"><h1>潮线以西</h1><p>从空白地面做一段海岸。再回到一份旧作，用同一个编辑器把临路小楼改成晚班收发站。两组工程分开保存。</p></div>
${grid(2,img(b+'after-service.png','雨后，回收的空筐和待检的备用机留在后门。'),img(b+'after-receiving.png','路边只放准备发走的货，把门中间留给过路的人。'))}
<div class="web">${nav(['宽门高窗.png','高清过程图'],[b+'reopened.zaojing','打开晚班工程'],[b+'walk.mp4','原速穿门'],[a+'reopened.zaojing','空白创作工程'],[exp+'exchange.zip','跨引擎包'])}</div>
${section('01','空白起步　用四句话搭好海岸','先做 120 米见方的海岸，再在西侧铺路、沿路盖两栋平顶建筑。调到春日下午四点，最后只把选中的路从 10 米收窄到 5 米。')}
${grid(3,img(a+'empty.jpg','01　新工程没有物件'),img(a+'ground.jpg','02　查看岸线和水位'),img(a+'add.jpg','03　从上方看道路和两座建筑'))}
${grid(3,img(a+'weather.jpg','04　预览雨后的光线和地面'),img(a+'route.jpg','05　从道路两端往返试走'),img(walk+'wet.jpg','06　放弃干燥预览，沿原路走进去'))}
<p>两栋门洞实测都是 3.41 × 4.00 米。四次预览均对照原版后确认，保存重开后的地图逐字段相同。这里是简略布局，近景道具来自下一份工程。</p>
<div class="web">${nav([fresh+'report.json','四句原话与模型回复'],[a+'walk.json','道路测量'],[a+'exchange.zip','空白创作交换包'],['engines/hall-v2/Stage.directorpack','片场包'])}
${grid(2,video(a+'authoring',a+'add.jpg','从空白到保存重开'),video(walk+'walking',walk+'wet.jpg','沿路实走'))}</div>
${section('02','旧作精修　同一个位置，换一种用法','先把台阶周围的地面整平。选中原有南楼，预览宽门和高窗，返回原版对照，放弃一次再确认。北楼和道路的原始数据保留。')}
${grid(3,img(b+'before-front.png','原有小楼　原机位'),img(b+'empty-front.png','只改建筑　沿用原有位置与缩放'),img(b+'after-front.png','完成布景　让落日照到临街一面'))}
${grid(2,img(b+'after-rear.png','后门　迎着亮处回看，门口的台阶仍可辨认。'),img(b+'after-inside.png','收发台　凳子拉出半步，灯下留着能写字的地方。'))}
${stats(['独立道具','10 件'],['保留的机位',dressed.cameras.length+' 个'],['门洞净宽 × 净高',measured.clearWidth.toFixed(2)+' × '+measured.headroom.toFixed(2)+' 米'])}
<div class="web">${nav(['site-pass5/port/reopened.zaojing','修改前'],[b+'graded.zaojing','整平门前地面'],[b+'structure.zaojing','只改了建筑'],[b+'reopened.zaojing','可继续编辑的成景'],[b+'audit.json','布景复核'],['checks/ground-final.json','台阶前后测量'])}
${grid(2,video(b+'editing',b+'after-inside.png','面板精修与重开'),video(b+'walk',b+'walk-enter.jpg','正反穿行并转向街道'))}</div>
${section('03','穿门复测　从路面走到建筑背面','界面试走约 '+audit.measures[0].length.toFixed(2)+' 米。另取建筑中线和左右偏移 1、2 米的五条线，逐条正反复走。导出时把终点选在后阶以外约 3 米处，单独测量 '+probe.forward.length.toFixed(2)+' 米。')}
${grid(3,img(b+'walk-enter.jpg','沿岸道路上的入口'),img(b+'walk-return.jpg','从背面回看'),img(exp+'passage.jpg','重新测量，连同起终点一起导出'))}
${stats(['每端都有地面支撑',delta.rows+' / '+delta.rows+' 点'],['修复前最大高度差',mm(delta.oldPeak.metres)+' 毫米'],['修复后最大高度差',mm(delta.newPeak.metres)+' 毫米'])}
<p>导演片场、Unity 和 UE 各自导入、保存、重新打开。修复前，脚底高度漏算了路缘石。现在路缘石顶面由绘制和行走共同使用，余下最大偏差在两块沥青三角面的采样位置。</p>
<div class="web">${nav([exp+'exchange.zip','跨引擎包'],['engines/dock-v2/Stage.directorpack','片场工程'],[host+'UNITY/Assets/Zaojing_9021c01e9f2a/Layout.unity','Unity 场景'],[host+'UE/Review.uproject','UE 工程'],[host+'UE/Content/Zaojing/Import_b0f3382498d9/Layout.umap','UE 关卡'],[host+'README.md','宿主复测说明'],[host+'delta.json','同路线对照'],[host+'after/summary.json','碰撞原始数据'])}
${section('04','建筑用途的七次测试','同一套文字模型接受方位反转、指定材料、温室、展厅和只修路等输入。补测路面后 '+passed+' / 7 达到脚本条件。'+weak+'展厅只检查静态容纳，模型估出的长度仍需核对。')}
${nav(...trials.map((t,i)=>['building-intent/catalog/text7-'+t+'.json',(catalog[i].metric?.pass?'':'未通过 · ')+['西侧向南','东侧向北','指定木构砖墙','小茶舍','玻璃温室','只修路','展厅进深'][i]]))}
<p>模型从请求到预览用时 ${Math.min(...speeds).toFixed(1)} 至 ${Math.max(...speeds).toFixed(1)} 秒。早期记录曾漏查路面，<a href="building-intent/paving/text7-wood.json">这次误把碎石铺成石板</a>。<a href="checks/道路坡折.md">道路坡度试验</a>仅在内存中进行。</p>
<p>${raw} 道具精修录屏在切换侧栏时出现过短暂空帧，保留了原始视频。修复后同样切换 32 次，画面中检测到的空帧从 11 帧降至 0 帧。湿润度控制材质，画面未模拟积水。路面还有坡折、地坪缺少磨损和车辙。</p>
${nav(['dock-resize-prior/drawers.mp4','侧栏切换 · 修复前'],['dock-resize-fixed/drawers.mp4','侧栏切换 · 修复后'],['dock-resize-fixed/resize.json','逐次检查'],['多玩法实测-宽门.html','跨玩法复测'])}</div>
<footer>画面来自造境三维工作台。三端复测为无图形物理和数据检查，片场额外盒扫使用临时碰撞网格。模型试画未参与这些图片与视频。</footer></main></html>`
const dest=join(reports,'宽门高窗.html')
await writeFile(dest,sheet)
const {browser,page,errors}=await start(2400,1440)
try{
  await page.goto(pathToFileURL(dest).href)
  const links=await page.locator('a').evaluateAll(xs=>xs.map(x=>x.getAttribute('href')))
  await page.evaluate(async()=>{await Promise.all([...document.images].map(img=>img.decode()));document.body.classList.add('print')})
  const bounds=await page.locator('main').boundingBox()
  await page.screenshot({path:join(reports,'宽门高窗.png'),fullPage:true})
  for(const f of links)await access(join(reports,f))
  await page.evaluate(()=>document.body.classList.remove('print'))
  for(const width of [390,820,1380]){
    await page.setViewportSize({width,height:960})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  assert.deepEqual(errors,[])
  console.log({bounds,links:links.length,timings})
}finally{await browser.close()}
execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-i','宽门高窗.png','-vf','scale=1000:-2','-q:v','2','宽门高窗预览.jpg'],{cwd:reports,windowsHide:true})
