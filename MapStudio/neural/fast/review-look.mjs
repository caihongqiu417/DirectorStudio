/** Generate a local review with exact PNG comparisons and a timed playback check. */
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readFile,writeFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const root=resolve(process.argv[2])
const read=async path=>JSON.parse(await readFile(join(root,path),'utf8'))
const results=await read('live/quality.json'), fixed=await read('fixed/scores.json')
const env=await read('live/env.json')
const labels={arch:'拱廊',garden:'林道'}
const variants={surface:'原材质稿',v4:'原材质稿 + 原模型',neutral:'原材质稿 + 新校色',sky:'只换回天空',skyShot:'只换回天空 + 新校色',
  lit:'工程光照输入',litV4:'工程光照 + 原模型',predicted:'工程光照 + 新校色'}
const td=x=>'<td>'+x+'</td>'
const quality=Object.entries(variants).map(([k,label])=>{
  const cells=Object.values(results).map(x=>x.scores[k])
  return '<tr>'+td(label)+cells.map(s=>td(s.mae.toFixed(2))+td(s.ssim.toFixed(3))+td(s.return.toFixed(2))).join('')+'</tr>'
}).join('')
const timetables=[]
const stages=[]
for(const [scene,name] of Object.entries(labels)){
  const d=await read('live/'+scene+'.json')
  const t=await read('live/'+scene+'/stages.json')
  const ms=x=>td(x.map(v=>v.toFixed(1)).join(' / '))
  stages.push('<tr>'+td(name)+ms(t.summary.fit)+ms(t.summary.first)+ms(t.summary.display)+td(t.keys.filter(r=>r.total>1000/24).length+' / '+t.keys.length)+'</tr>')
  const format=s=>s.stats.total.slice(0,2).map(x=>x.toFixed(1)).join(' / ')
  timetables.push('<tr>'+td(name)+td(format(d.beauty))+td(format(d.predict))+td(format(d.local))+td(d.local.stats.first.toFixed(1))+td(d.local.missed.length+' / '+(d.local.rows.length-1))+'</tr>')
}
const hist=['arch','garden','house','room'].map((scene,i)=>{
  const s=fixed[scene]
  const pair=m=>['v4','shot'].map(k=>m(k).toFixed(2)).join(' → ')
  return '<tr>'+td(['拱廊','林道','穿门','室内'][i])+td(pair(k=>s.scores[k].mae))+td(pair(k=>s.scores[k].idBoundary))+td(pair(k=>s.motion[k].reappearedMAE))+td(pair(k=>s.returnError[k]))+'</tr>'
}).join('')
const html=`<!doctype html><html lang="zh-Hans"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>造境 · 天空和灯光从哪里来</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#10191b;color:#e6eceb;font:16px/1.72 system-ui,'Microsoft YaHei',sans-serif}
main{width:min(1024px,94vw);margin:36px auto 64px}
small,a{color:#a4e5ce}a{text-underline-offset:5px}
h1,h2{line-height:1.3;margin:10px 0 12px}
h1{font-size:clamp(26px,4vw,34px)}h2{font-size:22px;margin-top:35px}
p{color:#bdcece;margin:0 0 16px}strong{color:#cff3e6}
.row,nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.row{justify-content:space-between}nav{margin:10px 0 16px}
button,select{font:inherit;color:inherit;border:1px solid #425156;background:#1f3034;border-radius:4px;padding:5px 12px;cursor:pointer}
button[aria-pressed=true]{background:#beecd9;color:#101c1e}
#frame{width:100%;display:block;accent-color:#84dbba}
#pair{display:grid;grid-template-columns:1fr 1fr;gap:1px}
video,img{display:block;width:100%}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:15px}
th,td{padding:8px 6px;border-bottom:1px solid #304044;text-align:right}
th{color:#b9ccc6;font-weight:500}th:first-child,td:first-child{text-align:left}
tr:last-child td{color:#acf0d1}section{overflow:auto;margin:12px 0 16px}
option{background:#1f3034}figure{margin:0}figcaption{padding:7px 0}
details{margin:18px 0}summary{cursor:pointer;color:#aeebce}
@media(max-width:660px){#pair{grid-template-columns:1fr}body,table{font-size:13px}th,td{white-space:nowrap}}
</style>
<main>
<header class="row"><small>造境　/　材质与光照　 ·　 512 × 288</small><a href="compare.mp4">查看 8 秒同机位对照</a></header>
<h1>让试色跟着场景走</h1>
<p>保留工程里的天空、日光和灯具，第一帧确定整段的颜色。左上是原模型，右上是新的输入，左下是新试色，右下是完整渲染。先看铜柱和拱门的边缘，再看林道草丛。</p>
<video controls muted playsinline preload="auto" src="compare.mp4"></video>
<p>两段各 96 帧，保留原机位和时间，按每秒 24 帧合成。首帧用于校色，片中从第 1 帧开始。实时测量另列在下方。</p>
<h2>逐帧对照</h2>
<div class="row"><nav id="scenes"><button>拱廊</button><button>林道</button></nav>
<nav id="jump"><button>第 23 帧 · 正面</button><button>第 72 帧 · 背面</button><button>第 87 帧 · 返回</button></nav></div>
<div id="pair"><figure><figcaption><select id="a" aria-label="左图"></select></figcaption><img alt="左图"></figure>
<figure><figcaption><select id="b" aria-label="右图"></select></figcaption><img alt="右图"></figure></div>
<div class="row"><span id="index"></span><small>切换左右输入，检查哪些细节来自渲染器</small></div>
<input id="frame" type="range" min="1" max="96" value="23" aria-label="帧号">
<h2>改输入和改模型，各自起了多少作用？</h2>
<p>每个场景排除首帧及其重复机位，计 93 帧。颜色误差越低越好，亮度相似度越高越好。回看误差比较 45 对相同机位，扣除了完整渲染自身的变化。</p>
<section><table><thead><tr><th>方法</th><th colspan="3">拱廊</th><th colspan="3">林道</th></tr>
<tr><th></th><th>颜色误差</th><th>相似度</th><th>回看误差</th><th>颜色误差</th><th>相似度</th><th>回看误差</th></tr></thead><tbody>${quality}</tbody></table></section>
<p>完整光照给了铜柱和树叶真实的明暗关系。新校色改善了颜色，林道的细草和远处薄雾仍有缺失。</p>
<details><summary>查看四段原输入的独立对照</summary>
<p>输入完全不换，只比较旧、新校色。右侧数字是新版。穿门的物体边界和重新显露区域有退步。</p>
<section><table><thead><tr><th>场景</th><th>颜色误差</th><th>物体边界</th><th>遮挡后再现</th><th>回看</th></tr></thead><tbody>${hist}</tbody></table></section></details>
<h2>每帧耗时</h2><p>单位为毫秒。两列数字依次是中位数和第 95 百分位。首帧列包括拟合与传输，后续 96 帧按 24 帧/秒实际运行。超时以每帧计划开始后 41.67 毫秒为限。</p>
<section><table><thead><tr><th>场景</th><th>完整渲染</th><th>每帧传图</th><th>浏览器本机试色</th><th>校色首帧</th><th>本机超时</th></tr></thead>
<tbody>${timetables.join('')}</tbody></table></section>
<details><summary>单独检查首帧和浏览器内试色</summary>
<p>热机后重复校色 24 次。其余 96 帧单独测量已完成渲染的画面传入试色画布到取回一个像素的耗时。单位为毫秒，三列数字依次为中位数、第 95 和第 99 百分位。两轮单独计时。</p>
<section><table><thead><tr><th>场景</th><th>首帧拟合</th><th>首帧全程</th><th>画布传输和试色</th><th>首帧超时</th></tr></thead>
<tbody>${stages.join('')}</tbody></table></section></details>
<p>本机直接完整渲染也很快，并且有草、雾和完整的后期效果。建议优先用它审美术，试色保留给简化输入和外部视口。</p>
<h2>从空工程复查换位</h2><nav id="edits"><button>空场</button><button>候选</button><button>铜柱换位</button><button>放弃</button><button>重开</button></nav>
<div style="display:flex"><img style="width:50%" alt="带灯光的输入" id="editA"><img style="width:50%" alt="重新校色" id="editB"></div>
<p>左为原有光照输入，右为校色。确认前只预览。放弃后重做换位、确认、撤销、保存并重开，结果回到原位。</p>
<footer class="row"><a href="live/reopened.zaojing">打开拱廊工程</a><a href="live/quality.json">快速镜头数据</a><a href="fixed/scores.json">原输入数据</a><a href="live-gpu.csv">整卡采样</a><a href="live/garden.json">林道逐帧耗时</a></footer>
</main>
<script>
const by=id=>document.getElementById(id)
const choices={surface:'中性材质稿',v4:'原模型',neutral:'只改校色',sky:'只保留天空',lit:'工程光照输入',predicted:'新试色',beauty:'完整渲染'}
let scene='arch'
for(const key of ['a','b']){
  const select=by(key)
  for(const [k,label] of Object.entries(choices))select.add(new Option(label,k))
  select.value=key==='a'?'v4':'predicted'
  select.onchange=refresh
}
function refresh(){
  const i=by('frame').value
  by('index').textContent='第 '+i+' / 96 帧'
  for(const key of ['a','b'])by(key).closest('figure').querySelector('img').src='live/'+scene+'/'+i+'-'+by(key).value+'.png'
}
function buttons(id,action){
  const all=Array.from(by(id).children)
  all.forEach((b,i)=>b.onclick=()=>{
    for(const t of all)t.setAttribute('aria-pressed',b===t)
    action(i)
  })
  return all
}
buttons('scenes',i=>{scene=['arch','garden'][i];refresh()})[0].click()
buttons('jump',i=>{by('frame').value=[23,72,87][i];refresh()})
buttons('edits',i=>{
  const base='live/arch-'+['blank','candidate','swap','restored','reopened'][i]
  by('editA').src=base+'-src.png'
  by('editB').src=base+'-dst.png'
})[1].click()
by('frame').oninput=refresh
</script></html>`
await writeFile(join(root,'index.html'),html)
const browser=await chromium.launch({executablePath:env.exe,headless:true,args:env.args})
try{
  const p=await browser.newPage({viewport:{width:1120,height:930}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.context().setOffline(true)
  await p.goto(pathToFileURL(join(root,'index.html')).href)
  await p.waitForFunction(()=>document.querySelector('video').readyState===4)
  const stats=await p.locator('video').evaluate(async v=>{
    const start=performance.now()
    v.playbackRate=1
    await v.play()
    await new Promise((ok,no)=>{
      const id=setTimeout(()=>no(Error('回放超时')),30000)
      v.onended=()=>{clearTimeout(id);ok()}
      v.onerror=()=>no(Error('未读到视频'))
    })
    const q=v.getVideoPlaybackQuality()
    return {duration:v.duration,wallMs:performance.now()-start,rate:v.playbackRate,frames:q.totalVideoFrames,dropped:q.droppedVideoFrames}
  })
  console.log(stats)
  await writeFile(join(root,'playback.json'),JSON.stringify(stats,null,2))
  await p.locator('video').evaluate(v=>new Promise(ok=>{
    v.onseeked=()=>ok()
    v.currentTime=22/24
  }))
  await p.screenshot({path:join(root,'page.png')})
  for(const b of await p.locator('button').all()){
    await b.click()
    await p.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())))
  }
  await p.locator('#b').selectOption('beauty')
  await p.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())))
  assert.deepEqual(errors,[])
}finally{await browser.close()}
