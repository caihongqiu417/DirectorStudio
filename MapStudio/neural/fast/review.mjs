/** Build a portable offline review and play the complete recorded files. */
import {execFileSync} from 'node:child_process'
import {readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
const root=resolve(process.argv[2])
const read=async file=>JSON.parse(await readFile(join(root,file),'utf8'))
const live=await read('sustained02/soak.json')
const stats=live.stats
const verify=await read('verified.json')
const env=await read('sustained02/env.json')
const clips=['preview','arch','garden']
const details={}
for(const name of clips){
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries',
    'stream=width,height,duration,avg_frame_rate:frame=best_effort_timestamp_time','-of','json',name+'.mp4'],
    {cwd:root,windowsHide:true,encoding:'utf8'}))
  assert.equal(probe.frames.length,name==='preview'?720:97)
  details[name]={...probe.streams[0],count:probe.frames.length}
  if(name==='preview'){
    const pts=probe.frames.map(r=>Number(r.best_effort_timestamp_time))
    const ts=live.rows.map(r=>(r.end-live.rows[0].end)/1000)
    const delta=Math.max(...ts.map((t,i)=>Math.abs(pts[i]-pts[0]-t)))
    assert(delta<.001)
    details[name].maxTimestampErrorMs=delta*1000
  }
}
const latency=stats.total.map(n=>n.toFixed(1))
const show=n=>n.toFixed(2)
const links=['30 秒实录','拱廊往返','林道往返']
const trace=live.rows.map((r,i)=>[i,(r.end-r.start).toFixed(1)].join(',')).join(' ')
const paired=[]
for(const [label,path] of [['原接口','paired02/legacy'],['直连，原模型','reference02/jpeg'],['直连，融合算子','paired02/jpeg'],['异步 JPEG，融合算子','blob/blob']]){
  const {stats:s}=await read(path+'-surface.json')
  paired.push('<tr><td>'+label+'</td><td>'+s.infer.slice(0,2).map(show).join(' / ')+'</td><td>'+s.total.slice(0,2).map(show).join(' / ')+'</td><td>'+show(s.fps)+'</td></tr>')
}
const total=Object.values(verify.tests).reduce((sum,t)=>sum+t.frames,0)
const html=`<!doctype html><html lang="zh-Hans"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>造境 · 林道实录与速度对照</title><style>
*{box-sizing:border-box}body{margin:0;background:#10191b;color:#eff5ef;font:16px/1.7 'Microsoft YaHei',sans-serif}
main{width:min(1024px,94%);margin:34px auto 56px}header,nav,.meta{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
header,.meta{justify-content:space-between}small,a{color:#a9dfc9}a{text-underline-offset:4px}
h1{font-size:32px;line-height:1.4;margin:7px 0}h2{font-size:22px;margin:30px 0 12px}
p{color:#b7c9c8;margin:6px 0 16px}b{color:#cbf2de}nav{margin:18px 0 12px}
button{font:inherit;cursor:pointer;border-radius:6px;padding:6px 15px;color:inherit;background:#243338;border:1px solid #334b50}
button[aria-pressed=true]{color:#162222;background:#b4e7ca}video,img{display:block;width:100%}
video{background:#10191b;min-height:288px}#pair{display:grid;grid-template-columns:1fr 1fr;gap:1px}
input{width:100%;accent-color:#99dab9}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
td,th{text-align:left;border-bottom:1px solid #334b50;padding:8px 4px}th{color:#b0d4c5;font-weight:500}
svg{width:100%;height:88px;background:#162326;border-bottom:1px solid #334b50}
@media(max-width:650px){body{font-size:13px}h1{font-size:25px}video{min-height:0}button{padding:5px}}
</style><main><header><div><small>造境　 /　 本机视频预览实验　 ·　 512 × 288</small><h1>急转时，试色能跟上镜头吗？</h1></div>
<div><b>${show(stats.fps)} 帧/秒　 ·　 ${live.rows.length} 帧</b><br>95% 的预览在 ${latency[1]} 毫秒内完成</div></header>
<p>左侧是三维材质稿，右侧是同帧时序试色。RTX 5070 Ti Laptop 绘制地图，Ryzen 9 8945HX 运行模型。试色只影响显示。</p>
<nav>${links.map((n,i)=>'<button aria-pressed="'+(!i)+'">'+n+'</button>').join('')} <a href="preview.mp4">打开原速实录</a></nav>
<video controls preload="auto" muted playsinline src="preview.mp4"></video>
<p id="caption">相机每四秒左右往返，再绕到树后返回。第 72 帧穿入树冠，左右画面一起被树叶遮住。实录保留每帧实际完成时间。</p>
<h2>这 30 秒里，每帧用了多久</h2>
<div class="meta"><small>从三维绘制到试色画布读回</small><small>24 帧/秒预算为 41.67 毫秒，超时 ${live.missed.length} 帧</small></div>
<svg viewBox="0 0 720 50" preserveAspectRatio="none" aria-label="每帧耗时，横轴是作品帧"><g transform="translate(0,50) scale(1,-1)">
<path d="M0 41.67H720" stroke="#e0b16e" stroke-dasharray="4 4" stroke-width=".6"/>
<polyline fill="none" stroke="#aff4d0" stroke-width="1" points="${trace}"/></g></svg>
<div class="meta"><small>第 0 帧</small><small>中位数 ${latency[0]} 毫秒　 ·　 P99 为 ${latency[2]} 毫秒</small><small>第 719 帧</small></div>
<p>另两段短片由同路径的逐帧实拍按 24 帧/秒合成。网络沿用原有权重，只调整色彩。林道会变暗，拱廊的铜柱有蓝色边缘。回到同一机位也会有色差。</p>
<h2>逐帧看原画面和试色</h2>
<nav id="stills"><button>拱廊</button><button>林道</button><button>换位前</button><button>换位后</button><button>放弃后</button><button>重开工程</button></nav>
<div id="pair"><img alt="输入"><img alt="试色"></div>
<input aria-label="机位帧" type="range" min="0" max="96" value="0"><p id="note"></p>
<h2>相同 48 张材质稿的速度对照</h2>
<table><tr><th>处理方式</th><th>推理 P50 / P95</th><th>全程 P50 / P95</th><th>帧/秒</th></tr>${paired.join('')}</table>
<p>单位为毫秒。此表的输入已预解码，不含三维绘制。原接口保留原测试的浏览器请求拦截，独立直连未启用。机器负载会影响结果。模型输出在 ${total} 帧对照中的最大通道误差为 ${Math.max(...Object.values(verify.tests).map(t=>t.maxError))}。</p>
<div class="meta"><a href="live02/reopened.zaojing">可编辑拱廊</a><a href="sustained02/soak.json">逐帧时间</a><a href="verified.json">误差与资源</a>
<a href="sustained02-gpu.csv">整卡采样</a></div>
</main><script>
const v=document.querySelector('video'), names=['preview','arch','garden'],buttons=document.querySelectorAll('main>nav:first-of-type button')
const caption=document.querySelector('#caption'),intro=caption.textContent
buttons.forEach((b,i)=>b.onclick=()=>{
  buttons.forEach((t,j)=>t.setAttribute('aria-pressed',i===j))
  v.src=names[i]+'.mp4'
  caption.textContent=i?'按 24 帧/秒回放，左侧为送入模型的 JPEG，右侧为预览画布。第 48 帧开始绕到背面，第 96 帧清空历史。':intro
})
const tabs=document.querySelectorAll('#stills button'), slider=document.querySelector('input')
const [a,b]=document.querySelectorAll('img')
let active=0
function select(i){
 active=i
 tabs.forEach((t,j)=>t.setAttribute('aria-pressed',i===j))
 const still=i>=2, name=['arch','garden','candidate','swap','restored','reopened'][i]
 slider.hidden=still
 const base='live02/'+(still?'arch-'+name:name+'/'+slider.value)
 a.src=base+(still?'-source.png':'.jpg')
 b.src=base+(still?'-output.png':'.png')
 document.querySelector('#note').textContent=still?'铜柱从左侧移到右侧。放弃和重开后，左右两幅都恢复原样。':'第 '+slider.value+' 帧。拖动滑块核对急转和回看。'
}
tabs.forEach((b,i)=>b.onclick=()=>select(i))
slider.oninput=()=>select(active)
select(0)
</script></html>`
await writeFile(join(root,'review.html'),html)
const browser=await chromium.launch({headless:true,executablePath:env.exe,args:['--disable-gpu','--disable-background-networking','--autoplay-policy=no-user-gesture-required']})
try{
  const p=await browser.newPage({viewport:{width:1140,height:900}})
  await p.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort())
  await p.goto(pathToFileURL(join(root,'review.html')).href)
  const logs=[]
  p.on('pageerror',e=>logs.push(e.message))
  const buttons=p.locator('nav').first().locator('button')
  for(const [i,name] of clips.entries()){
    if(i)await buttons.nth(i).click()
    await p.waitForFunction(()=>document.querySelector('video').readyState===4)
    if(!i)await p.screenshot({path:join(root,'review.png'),fullPage:true})
    details[name].playback=await p.locator('video').evaluate(async v=>{
      const start=performance.now()
      v.playbackRate=1
      await v.play()
      await new Promise((ok,no)=>{
        const id=setTimeout(()=>no(Error('回放超时')),55000)
        v.onended=()=>{clearTimeout(id);ok()}
        v.onerror=()=>no(Error('视频无法读取'))
      })
      const q=v.getVideoPlaybackQuality()
      return {rate:v.playbackRate,timeMs:performance.now()-start,frames:q.totalVideoFrames,dropped:q.droppedVideoFrames}
    })
    console.log(name,details[name])
    await writeFile(join(root,'playback.json'),JSON.stringify(details,null,2))
  }
  for(const b of await p.locator('#stills button').all()){
    await b.click()
    await p.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())))
  }
  assert.deepEqual(logs,[])
}finally{await browser.close()}
