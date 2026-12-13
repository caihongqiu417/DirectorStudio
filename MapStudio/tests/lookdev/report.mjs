/** Build a self-contained local index next to the original viewport media.
 * The filmstrip is a browser screenshot of a page containing four unaltered
 * player screenshots. No colour operations or synthetic scene images. */
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'

const root=resolve(process.argv[2])
process.env.TEMP=process.env.TMP=process.env.TMPDIR=root
const read=async name=>JSON.parse(await readFile(join(root,name),'utf8'))
const data=await read('final/metrics.json')
const motion=await read('motion/walk.json')
const samples=await read('player/steps.json')
const cross=await read('combination-walk/combination.json')
const four=await read('combination/combination.json')
assert.equal(data.length,18)
assert(data.every(r=>r.stable&&r.reversible))
assert.equal(motion.route.length,120)
assert.equal(cross.rows.length,72)
assert(four.rows.every(r=>r.reset))
assert((await read('combination/restored.json')).restored)
const results={}
for(const mode of ['old','all']){
  const f=motion[mode].frames
  const q=(fn,p)=>f.map(fn).filter(x=>x!=null).sort((a,b)=>a-b).at(Math.floor(p*(f.length-1)))
  results[mode]={medianMs:q(x=>x.ms,.5),p95Ms:q(x=>x.ms,.95),repeated:motion[mode].repeat.filter(x=>x.same).length,
    peakFrameDelta:Math.max(...f.map(x=>x.measured.frameDelta)),
    peakMeanChange:Math.max(...f.map((x,i)=>Math.abs(x.measured.mean-(f[i-1]??x).measured.mean)))}
}
results.cross=[0,1].map(k=>{
  const all=cross.rows.map(r=>r.metrics[k])
  return {occluded:all.filter(r=>r.paired!==r.target||r.fixedHidden||r.hidden).length,
    newClips:all.filter(r=>r.clips||r.fixedClips).length,peak:Math.max(...all.map(r=>r.max)),
    peakFixed:Math.max(...all.map(r=>r.fixedDelta)),peakFixedFrame:all.reduce((a,b,i)=>all[a].fixedDelta<b.fixedDelta?i:a,0),
    visibleAboveThreshold:all.filter(r=>r.bright>0).length}
})
results.media={}
for(const src of ['player/edit.mp4','motion/compare.mp4','combination-walk/four.mp4']){
  const file=join(root,src)
  results.media[src]=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=width,height,r_frame_rate,nb_frames,duration','-of','json',file])).streams[0]
  execFileSync('ffmpeg',['-loglevel','error','-threads','2','-i',file,'-f','null','-'])
}
const summarize=r=>({key:r.key,original:r.frames.old.measured,new:r.frames.all.measured})
results.shots=data.map(summarize)
results.actions=samples.map(({name,mean,white,channelClip})=>({name,mean,white,channelClip}))
await writeFile(join(root,'summary.json'),JSON.stringify(results,null,2))
const labels={grove:'林间候客',hall:'最后一班货',field:'花田的缺口',yard:'沙中旧庭',clear:'晴日',mist:'湿雾',sunset:'薄云落日',
  shade:'树荫',inside:'室内向外',ground:'地面近景',backlit:'逆光',existing:'山路来信',opened:'旧工程',0:'正面',1:'背面'}
const names={all:'全开',exposure:'保护高光',sky:'天空补光',direct:'主光与阴影',reflection:'材质反射',air:'空气透视',ground:'地被层次'}
const title=k=>k.split('-').map(i=>labels[i]).join(' · ')
const base=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>造境 · 光色试片</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1480px;background:#141a18;color:#f7f3e8;font:16px/1.65 "Microsoft YaHei UI",sans-serif;padding:2vw}
h1,h2{font-weight:550;letter-spacing:.04em;margin:20px 0 8px}h2{margin-top:38px}p{color:#bcc9c1}a,b{color:#f2ca7d;text-decoration:none}a:hover{text-decoration:underline}
.row{display:flex;flex-wrap:wrap;gap:14px;align-items:center;margin:12px 0}
section{position:relative;overflow:hidden}section img{width:100%;display:block}#left{position:absolute;inset:0}
input{width:100%;accent-color:#f2ca7d}select{color:#f7f3e8;background:#25302a;padding:9px;border:1px solid #637066;font-size:16px;border-radius:6px}
video{width:100%;max-height:84vh;background:#0b100e}small{color:#ccd4cc}figure{margin:0;min-width:0}figure img{display:block;width:100%}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:26px 18px}figcaption{margin-bottom:8px}
#bar{position:absolute;inset:0 auto 0 50%;width:2px;background:#ffe0a5}
</style><body>`
const steps=[['00-blank','01　空工程'],['01-layout','02　预览林路和收信楼'],['06-gust','03　树下提亮与加风'],['12-style','04　采用参考图调光后重开']]
const filmstrip=base+'<h1>造境　<span style="color:#f2ca7d">从空地到林间候客</span></h1><p>同一工程 · 真实操作视口 · 风动时刻 1.25 秒</p><div class="grid">'+steps.map(([s,t])=>
  '<figure><figcaption>'+t+'</figcaption><img src="player/'+s+'.png"></figure>').join('')+'</div>'
await writeFile(join(root,'process.html'),filmstrip)
const profile=await mkdtemp(join(root,'proof-'))
const ctx=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--disable-gpu','--disable-background-networking'],viewport:{width:2540,height:1560}})
try{
  const page=ctx.pages()[0]
  await page.goto(pathToFileURL(join(root,'process.html')).href)
  await page.addStyleTag({content:'body{max-width:none;padding:36px}figcaption{font-size:23px}h1{font-size:42px}p{font-size:20px}'})
  await page.screenshot({path:join(root,'process.png'),fullPage:true})
  const html=base+`<h1>造境 · 光色试片</h1>
    <nav class="row"><a href="#still">同帧对照</a><a href="#walk">走近转身</a><a href="#four">局部灯光</a><a href="#editor">从空工程开始</a><a href="process.png">高清过程图</a></nav>
    <h2 id="still">原渲染与实验画面</h2>
    <div class="row"><select aria-label="镜头" id="shot">`+
    data.map((r,i)=>'<option value="'+i+'">'+title(r.key)+'</option>').join('')+
    `</select><select aria-label="右侧图层" id="mode"></select><a id="download">下载此工程</a></div>
    <section><img id="right"><img id="left"><span id="bar"></span></section>
    <input type="range" id="split" aria-label="左边显示原渲染的比例" min="0" max="100" value="50">
    <p id="note"></p><small>左侧原渲染，右侧为所选效果。拖动滑块可看单张。固定时间 1.25 秒。暗区取原版低于 48 的可见表面像素。剪切按任一通道达到 254 计算。</small>
    <h2 id="walk">走近后回看树下</h2><p>左原版，右新版。缓存实机 120 帧，以 24 fps 播放。软件光栅耗时中位数约 0.87 秒每帧，未达到实时。</p>
    <video controls preload="metadata" src="motion/compare.mp4"></video>
    <h2 id="four">局部打光与整体光色</h2><p>上排原渲染，下排新渲染。左列未布灯，右列为两盏顶灯的确认版。局部提亮仍有效，笔刷取样增益未达到 0.90 EV 的请求。</p>
    <video controls preload="metadata" src="combination-walk/four.mp4"></video>
    <h2 id="editor">从空工程到再次打开</h2><p>实机操作保留了等待时间。支持暂停和拖动进度条。</p>
    <video controls preload="metadata" src="player/edit.mp4"></video>
    <div class="row"><a href="player/breeze.zaojing">林路与风</a><a href="player/reference.zaojing">图片调光</a><a href="player/sunset.zaojing">夕阳提亮</a><a href="player/existing-edited.zaojing">旧工程续改</a><a href="summary.json">测量记录</a></div>
    <script>
      const data=`+JSON.stringify(data.map(r=>({key:r.key,file:r.file,frames:Object.fromEntries(Object.entries(r.frames).map(([k,f])=>[k,f.measured]))})))+
      ',names='+JSON.stringify(names)+`
      const $=id=>document.getElementById(id)
      function paint(){
        const row=data[$('shot').value],k=$('mode').value,old=row.frames.old,next=row.frames[k]
        $('left').src='final/'+row.key+'-old.png'
        $('right').src='final/'+row.key+'-'+k+'.png'
        $('download').href='final/'+row.file
        $('note').textContent='暗区均值　'+old.shadeMean.toFixed(1)+' → '+next.shadeMean.toFixed(1)+'　　高光剪切　'+(100*old.channelClip).toFixed(3)+'% → '+(100*next.channelClip).toFixed(3)+'%'
      }
      function select(){
        $('mode').replaceChildren()
        for(const [key,name] of Object.entries(names))if(data[$('shot').value].frames[key])$('mode').add(new Option(name,key))
        paint()
      }
      $('split').oninput=()=>{$('bar').style.left=$('split').value+'%';$('left').style.clipPath='inset(0 '+(100-$('split').value)+'% 0 0)'}
      $('shot').onchange=select
      $('mode').onchange=paint
      select();$('split').oninput()
    </script></body></html>`
  await writeFile(join(root,'review.html'),html)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(pathToFileURL(join(root,'review.html')).href)
  for(const [i,r] of data.entries()){
    await page.selectOption('#shot',String(i))
    for(const key of Object.keys(names))if(r.frames[key]){
      await page.selectOption('#mode',key)
      await page.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())))
    }
  }
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('video')).every(v=>Number.isFinite(v.duration)&&v.duration>0))
  assert.deepEqual(errors,[])
  console.log('Verified comparison index',results.media,results.cross)
}finally{await ctx.close()}
