/** Local HTML evidence index. All inputs are from review.mjs and matrix.test.ts. */
import {readFile,writeFile,readdir,access} from 'node:fs/promises'
import {join} from 'node:path'
import {strict as assert} from 'node:assert'
const dir=process.env.PLAY_REVIEW
if(!dir)throw Error('请将 PLAY_REVIEW 设为本次测试输出目录。')
const reviews=(await readdir(dir)).filter(n=>/^review-[A-Za-z0-9_-]+$/.test(n))
const folder=process.argv[2]??reviews[0]
assert.ok(reviews.includes(folder)&&(process.argv[2]||reviews.length===1),'有多次实录时请传入 review- 目录名')
const read=async path=>JSON.parse(await readFile(join(dir,path),'utf8'))
const {cases:cases,cpu,node}=await read('matrix/summary.json')
const {events,errors,requests,browser}=await read(folder+'/actions.json')
const {encodedSeconds,width,height,fps}=await read(folder+'/video.json')
assert.deepEqual(errors,[])
assert.deepEqual(requests,[])
assert.ok(cases.every(c=>c.ok===c.expected))
const walk=cases.flatMap(c=>c.routes).filter(r=>r.walk)
const max=Math.max(...walk.map(r=>r.walk.maxError))
const fmt=n=>n==null?'—':Number(n.toFixed(3)).toString()
const labels=['空工程','放置预览','直路受阻','背侧接近','比较资源','换位后再测','单件预览','对照原版','放弃后复测','重新预览','确认修改','重开工程','沿线步行','已有工程','木料桩挡路','反向查看','移动预览','确认并保存']
assert.equal(labels.length,events.length)
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>造境 · 路线复核</title>
<style>
body{background:#102226;color:#dde9e6;max-width:1260px;margin:auto;padding:3%;font:16px/1.6 system-ui;font-variant-numeric:tabular-nums}
h1{margin:0}h2{margin-top:2em}p,small{color:#a8c4c3}a{color:#81e4bf;text-decoration:none}a:hover{text-decoration:underline}
video,img{display:block;width:100%;border-radius:8px}video{margin:1em 0}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:22px}
figure{margin:0}button{background:none;color:#b7ded3;border:none;cursor:pointer;font:inherit;padding:.3em 0}
button:hover{color:white}strong{color:#ffcf92}table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:right;border-bottom:1px solid #2e474a;padding:8px}
th{background:#183135;position:sticky;top:0}td:first-child,th:first-child{text-align:left}td small{display:block}
</style>
<h1>造境　路线复核</h1>
<p>独立俯视工作台　·　${browser}　·　${width} × ${height}　·　${fps} fps　·　原速 ${encodedSeconds} 秒</p>
<nav><a href="#steps">操作截图</a>　<a href="#cases">场景记录</a>　<a href="${folder}/actions.json">操作时间</a>　<a href="matrix/summary.json">全部读数</a>　<a href="tests.txt">测试日志</a></nav>
<video controls preload="metadata" poster="${folder}/02-blocked.png" src="${folder}/session.mp4"></video>
<p>先打开工程，再用「载入规则复测」选择同组 JSON。规则单独存放，不会改动地图。</p>
${[['blocked','堵路'],['approved','确认后'],['reopened','重开后'],['existing','已有工程'],['existing-repaired','已有工程修复后']].map(([name,label])=>
  `<a href="${folder}/${name}.zaojing">${label}</a> · <a href="${folder}/${name}.json">规则</a>　　 `).join('')}
<p><strong>本次只移开了挡路物件。</strong>资源换位造成的成本偏差仍在。绿色线表示方格路线，直线另测。步行调用 SDK，未运行宿主物理或车辆模拟。</p>
<h2 id="steps">按操作复看</h2><p>点图打开原图，点时间回到录像对应位置。</p>
<section>${events.map(({name,tSeconds},i)=>`<figure><a href="${folder}/${name}.png"><img loading="lazy" alt="${labels[i]}" src="${folder}/${name}.png"></a>
<button onclick="seek(${tSeconds})">▷ ${tSeconds.toFixed(1)} 秒　${labels[i]}</button></figure>`).join('')}</section>
<h2 id="cases">场景记录</h2>
<p>${cpu} · Node ${node}　共 ${cases.length} 例，${cases.filter(c=>c.ok).length} 例符合设计规则，其余均为预期反例。共 ${walk.length} 条主路线有步行回放，最大偏差 ${fmt(max)} 米。点场景名取工程，点读数链接查完整分段。</p>
<p>表内里程、净宽、绕行倍数取每例第一条路线。判定综合全部目标。成本按区域权重累计，双方相对差以平均成本为分母。无路保留空值。hex-150 采样高估净宽约 1.03 厘米，见 hex-fine 加密复测。</p>
<table><thead><tr><th>场景 / 检查项</th><th>规则</th><th>里程 m</th><th>中心净宽 m</th><th>绕行 ×</th><th>两侧差 %</th><th>步行偏差 m</th><th>用时 ms</th><th>记录</th></tr></thead><tbody>
${cases.map(c=>{
  const p='matrix/'+c.name+'/',r=c.routes[0],diff=c.resources[0]?.rows[0].relative
  return `<tr><td><a href="${p}${c.name}.zaojing">${c.name}</a><small>${c.routes.map(s=>s.id).join(' / ')}</small></td>
  <td>${c.ok?'符合':'<strong>反例</strong>'}</td><td>${fmt(r.length)}</td><td>${fmt(r.minWidth)}</td><td>${fmt(r.detour)}</td>
  <td>${fmt(diff==null?null:diff*100)}</td><td>${fmt(r.walk?.maxError)}</td><td>${fmt(c.ms)}</td><td><a href="${p}rules.json">输入</a> · <a href="${p}result.json">读数</a></td></tr>`
}).join('')}</tbody></table>
<script>function seek(t){const player=document.querySelector('video');player.currentTime=t;player.scrollIntoView({block:'center'});player.play()}</script></html>`
const targets=[...new Set([...html.matchAll(/(?:src|poster|href)="([^"#]+)"/g)].map(m=>m[1]))]
for(const file of targets)await access(join(dir,file))
await writeFile(join(dir,'index.html'),html,{flag:'wx'})
console.log({pages:targets.length,examples:cases.length,walks:walk.length,max,folder})
