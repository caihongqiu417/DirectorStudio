import {start,reports} from './driver.mjs'
import {readFile,writeFile,access} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {unzipSync,strFromU8} from 'fflate'
import assert from 'node:assert/strict'
const get=async f=>JSON.parse(await readFile(join(reports,f+'.json'),'utf8'))
const world=async f=>JSON.parse(strFromU8(unzipSync(await readFile(join(reports,f+'.zaojing')))['world.json']))
const door='doors-ui-v1/',s='site-pass1/',port=s+'port/',hall=s+'cloister/'
const d=await get(door+'checks'),rows=await get(s+'report')
assert.deepEqual(d.errors,[])
assert.equal(rows.length,2)
for(const row of rows)assert.ok(row.checks.reopened&&row.checks.bothWays&&row.checks.exactWidthOnly&&!row.error)
const attached=await world(door+'attached'),initial=await world(hall+'add')
assert.deepEqual(attached,await world(door+'reopened'))
assert.deepEqual(attached,await world(door+'reattached'))
assert.deepEqual(initial,await world(door+'discarded'))
const latest=new Map()
for(const row of await get('道路全程'))latest.set(row.id,row)
const roads=[...latest.values()].flatMap(x=>x.roads)
const finalPort=latest.get('port').batch+'/port/'
const shore=(await get('海岸复测')).find(r=>r.run===latest.get('port').batch)
const w=await world(finalPort+'reopened')
assert.ok(shore.reopened.expected&&shore.checks.exactWidthOnly&&shore.reopened.buildings.every(b=>b.linked))
assert.equal(w.nodes.filter(n=>n.body.kind==='building'&&n.body.roof==='flat').length,2)
const [x,z]=shore.reopened.from
const before=(await get('play-width/port/trace')).roads[0],now=latest.get('port').roads[0],path=latest.get('cloister').roads[0]
const names=['01-source','02-move','03-clear','04-before','05-adopted','06-release','07-lock','08-reopened','09-front','10-back','11-after']
const stages=['打开原稿','移动预览','净画面','原版位置','确认修改','解除关联','锁定拦截','重开工程','正门','后门','穿行后']
const link=(p,t)=>'<a href="'+p+'">'+t+'</a>'
const img=(p,t)=>'<figure>'+link(p+'.jpg','<img src="'+p+'.jpg" alt="'+t+'">')+'<figcaption>'+t+'</figcaption></figure>'
const pair=(a,b)=>'<div class="pair">'+a+b+'</div>'
function movie(f,tag,poster){
 const src=door+f+'.mp4'
 return '<div><video controls preload="none" poster="'+door+poster+'.jpg" src="'+src+'"></video>'+link(src,tag)+'</div>'
}
const files=(p,items)=>'<nav>'+items.map(([k,t])=>link(p+k,t)).join('')+'</nav>'
const walk=process.argv[2]
let detail=''
if(walk){
 assert.match(walk,/^[\w-]+$/)
 const dir=walk+'/'
 assert.ok((await get(dir+'receipt')).unchanged)
 assert.deepEqual(w,await world(dir+'restored'))
 const timing=await get(dir+'walking-time')
 detail='<section><h2>04　走到路面上，看干湿和仓库两面</h2>'+
  pair(img(dir+'dry','预览　把表面湿润度改到 0%'),img(dir+'wet','原版　同一机位，湿润度 100%'))+
  '<p>两次取景的工程只改变湿润度。放弃预览后重新下载，世界文档与进入面板前一致。路面变暗了，但还没有明显水洼。两座平顶建筑沿路摆放，外形仍接近木屋。</p>'+
  pair(img(dir+'facing','从道路看门面'),img(dir+'behind','绕到屋后'))+
  '<div class="more"><video controls preload="none" poster="'+dir+'start.jpg" src="'+dir+'walking.mp4"></video></div>'+
  files(dir,[['walking.mp4','沿路走一段 · 原速 '+timing.duration.toFixed(1)+' 秒'],['receipt.json','取景和放弃核验'],['restored.zaojing','放弃后重下的工程']])+'</section>'
}
const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>造境 · 门前与水边</title>'+
'<style>*{box-sizing:border-box}body{max-width:2150px;margin:auto;padding:3vw;background:#101a1d;color:#e7ece6;font:clamp(16px,1.25vw,26px)/1.55 "Microsoft YaHei",sans-serif}h1,h2{line-height:1.25;margin:.5em 0}h1{font-size:2.3em}h2{font-size:1.38em}a,header,b{color:#ebc080}a{text-underline-offset:.22em}p{color:#c6d5d3;margin:.55em 0}.pair,.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.4vw;margin:1vw 0}.grid{grid-template-columns:repeat(3,minmax(0,1fr))}figure{margin:0}img,video{width:100%;display:block;background:#1e2c2e;aspect-ratio:16/9;object-fit:contain}figcaption{padding:.48em 0;color:#cfddd8}section{border-top:1px solid #435153;margin-top:1.2em;padding-top:.45em}nav{display:flex;flex-wrap:wrap;gap:1.1em;font-size:.9em}.warn{color:#ffc18e}summary{cursor:pointer}body.print .more{display:none}@media(max-width:760px){.pair,.grid{grid-template-columns:1fr}}</style>'+
'<header>造境　 /　 从空工程开始　 ·　 实机复测</header><h1>门前的路跟着展厅走，岸边的路避开海水</h1>'+
'<p>按玩法取最后一次重开结果。'+latest.size+' 类工程中，'+roads.filter(x=>x.pass).length+' / '+roads.length+' 条路通过全程往返。点画面可看原图。'+link('多玩法实测.html','查看全部轮次')+'</p>'+
'<section><h2>01　展厅移到东侧，路口仍接在台阶上</h2>'+
pair(img(door+'04-before','原版　展厅居中，路从南侧接入'),img(door+'03-clear','移动预览　向东移 3 米，旋转 −18°，保留道路起点'))+
'<p>门口关联专项使用 2 米宽的初稿。实测端点误差 '+d.details.doorError+' 米，前后各检查 '+d.details.front.count+' 个位置。锁路后再次移动建筑被拦截。重开后可继续修改。</p>'+
files(door,[['05-adopted.jpg','确认后画面'],['attached.zaojing','随门移动工程'],['detached.zaojing','解除关联'],['reopened.zaojing','重开工程'],['checks.json','原始检查']])+
pair(img(door+'09-front','正门视角'),img(door+'10-back','后门视角'))+
'<div class="more">'+pair(movie('editing','编辑过程 · 62 秒','02-move'),movie('walk','穿门实录 · 13.83 秒','11-after'))+
'<details><summary>展开 11 张操作原图</summary><div class="grid">'+names.map((f,i)=>img(door+f,stages[i])).join('')+'</div></details></div></section>'+
'<section><h2>02　从南侧走到展厅正门</h2>'+
pair(img('play-count/cloister/route','上轮　北侧短路仅 4 米，展厅偏离中央 7.47 米'),img(hall+'route','本轮　正南接入中央展厅，重开后往返通过'))+
'<p>40 米见方的石板地，单层石砌展厅前后贯通。另一次文字修改将路从 2 米加宽到 5 米。全长 '+path.length.toFixed(2)+' 米，最大偏差 '+(path.maxError*100).toFixed(1)+' 厘米，发生在台阶处。</p>'+
files(hall,[['reopened.zaojing','五米路工程'],['trace.json','全程测量'],['weather.jpg','秋夜视口']])+'</section>'+
'<section><h2>03　海岸道路从入水到双向通行</h2>'+
pair(img(port+'add','改前　路能走通，末段却偏向东边'),img(finalPort+'add','改后　全程留在西侧，两栋平顶仓库依路摆放'))+
'<p>在 120 米见方的海岸上，从北到南铺沥青路。为避开海水，整条路移到中心以西 '+Math.abs(x).toFixed(2)+' 米。保留南北两端位置，随后只把宽度从 '+shore.add.width+' 米改为 '+shore.reopened.width+' 米。重开后两座仓库仍与路关联。</p>'+
pair(img('play-width/port/route','最初　路伸进水里，全长 '+before.length.toFixed(2)+' 米'),img(finalPort+'route','本轮　平面长 '+now.length.toFixed(2)+' 米，往返最大偏差 '+now.maxError.toFixed(3)+' 米'))+
'<p>由北向南从 Z = '+z+' 米到 '+shore.reopened.to[1]+' 米。春季 16 时生效，表面湿润度 '+Math.round(w.sky.wet*100)+'%。湿润度仅改变部分材质，画面没有动态降雨和积水模拟。</p>'+
files(finalPort,[['reopened.zaojing','港区工程'],['trace.json','全程测量'],['weather.jpg','雨后预览'],['../report.json','原指令与分步记录'],['../../海岸复测.json','五轮对照'],['../../play-width/port/walk.json','旧版遇水记录']])+
'<p>本轮文字规划记录为 Qwen2.5-Coder-7B-Instruct，门口关联与避水选线由 SDK 计算。按每条道路中心线正反各走一遍，采样间隔最多 12.5 厘米，角色半径 28 厘米，禁止涉水。</p>'+
'<p class="warn">其他玩法仍有偏差　采石场墙面没有按要求用砖，荒野路线仍未弯曲。多玩法记录保留了先前因道路重合或缺少完整门框而中止的两次尝试。</p></section>'+detail+'</html>'
const dest=join(reports,'门前与水边.html')
await writeFile(dest,html)
const {browser,page,errors}=await start(2160,1300)
try{
 await page.goto(pathToFileURL(dest).href)
 const refs=await page.locator('a').evaluateAll(xs=>xs.map(x=>x.getAttribute('href')))
 for(const f of refs)await access(join(reports,f))
 await page.evaluate(async()=>{await Promise.all([...document.images].map(i=>i.decode()));document.body.classList.add('print')})
 await page.screenshot({path:join(reports,'门前与水边.jpg'),quality:96,fullPage:true})
 assert.deepEqual(errors,[])
 console.log(rows.length,refs.length,roads.length,await page.locator('body').boundingBox())
}finally{await browser.close()}
