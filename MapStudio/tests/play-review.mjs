/** Local report. Read only saved files. No connection to the workbench or inference. */
import {start,reports} from './driver.mjs'
import {readFile,writeFile,access} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {unzipSync,strFromU8} from 'fflate'
const attempts=process.argv.slice(2)
const suffix=process.env.REVIEW_SUFFIX??''
if(!/^[\p{L}\d_-]*$/u.test(suffix))throw Error('复测后缀无效')
if(!attempts.length)throw Error('请在命令后列出 MAP_REPORTS 下的测试目录名。')
const exists=path=>access(join(reports,path)).then(()=>true,()=>false)
const html=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const stages={ground:'地形',add:'看布局',weather:'光线',selected:'改路宽',route:'试走',reopened:'重开',failure:'未完成'}
const choices={branches:'同起点和终点',loop:'绕一圈',parallel:'并排铺路',add:'添路和物件',weather:'只调光线和天气',ground:'只改地形',selected:'只改所选'}
const names={'play-create':'初测','play-compass':'方位','play-final':'分路','play-width':'入口检查','play-guided':'指定铺法','play-count':'条数与门洞','site-pass1':'门前与水边',
  'site-pass2':'湿润度','site-pass3':'固定端点','site-pass4':'半区约束','site-pass5':'沿路布置'}
Object.assign(names,{'hall-regression':'入口与路缘初测','hall-connect':'开门方式','hall-links':'关系复核','hall-bends':'弯道朝向','hall-live-v2':'海岸录制','hall-final':'完整复测'})
Object.assign(names,{'hall-precision':'层数和方向初测','hall-directed':'原文取值与方向复测'})
names['hall-audit']='整组逐项复核'
names['hall-siting']='路边选址和材质复测'
const batches=[],cards=new Map()
for(const name of attempts){
  if(!/^[\w-]+$/.test(name))throw Error(name)
  const data=JSON.parse(await readFile(join(reports,name,'report.json'),'utf8'))
  const count=k=>data.filter(d=>d.checks[k]).length
  batches.push('<a href="'+name+'/report.json"><b>'+html(names[name]||name)+'</b> '+count('bothWays')+' / '+data.length+' 往返 · '+count('reopened')+' 重开</a>')
  for(const {id,genre,checks,turns,error} of data){
    if(!/^[\w-]+$/.test(id))throw Error(id)
    const dir=name+'/'+id+'/',pics={}
    for(const k in stages)if(await exists(dir+k+'.jpg'))pics[k]=dir+k+'.jpg'
    const links=[]
    if(await exists(dir+'selected.zaojing'))links.push('<a href="'+dir+'selected.zaojing">工程 ↓</a>')
    if(await exists(dir+'walk.json'))links.push('<a href="'+dir+'walk.json">测量</a>')
    const review=[]
    let trace
    if(await exists(dir+'trace.json')){
      trace=JSON.parse(await readFile(join(reports,dir+'trace.json'),'utf8'))
      links.push('<a href="'+dir+'trace.json">全程 '+trace.ok+'/'+trace.count+'</a>')
      if(trace.ok!==trace.count)review.push('有路未走完')
      for(const r of trace.roads){
        if(r.edgeMargin<-.00001)review.push('路边越界 '+(-r.edgeMargin*100).toFixed(1)+' 厘米')
      }
      const first=trace.roads[0]
      if(first?.ends&&['gardens','quarry','cloister'].includes(id)){
        const ends=id==='quarry'?first.ends:first.ends.slice(-1)
        if(ends.some(e=>!e.door))review.push('未找到可用门口')
        else if(ends.some(e=>e.door.metres>.01))review.push('路端距最近台阶 '+ends.map(e=>e.door.metres.toFixed(1)).join(' / ')+' 米')
        if(id==='gardens'){
          const trees=first.propGaps.filter(p=>p.asset==='maple')
          if(trees.length)links.push('<span>最远枫树距路面 '+Math.max(...trees.map(t=>t.metres)).toFixed(1)+' 米</span>')
        }
      }
    }
    if(await exists(dir+'add.zaojing')){
      const w=JSON.parse(strFromU8(unzipSync(await readFile(join(reports,dir+'add.zaojing')))['world.json']))
      const bodies=w.nodes.map(n=>n.body)
      if(await exists(dir+'weather.zaojing')){
        const after=JSON.parse(strFromU8(unzipSync(await readFile(join(reports,dir+'weather.zaojing')))['world.json'])).sky
        const allowed=new Set(['season','hour',...({gardens:['haze'],lanes:['haze'],cloister:['haze'],quarry:['cloud'],dunes:['wind'],port:['wet'],circuit:['cloud']}[id]||[])])
        const changed=Object.keys(after).filter(k=>!allowed.has(k)&&after[k]!==w.sky[k])
        const labels={haze:'雾',cloud:'云',wet:'湿度',wind:'风',warmth:'冷暖',exposure:'曝光',sun:'日光',azimuth:'太阳方位'}
        if(changed.length)review.push('天气还改了'+changed.map(k=>labels[k]||k).join('、'))
      }
      const roads=bodies.filter(b=>b.kind==='path'&&b.use==='road'),builds=bodies.filter(b=>b.kind==='building')
      const p=roads[0]?.points,same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
      if(p){
        if(id==='lanes'&&roads.length!==3)review.push('要求 3 条，实际 '+roads.length+' 条')
        else if(id==='lanes'&&!roads.every(b=>same(b.points[0],p[0])&&same(b.points.at(-1),p.at(-1))))review.push('三条路没有共用起终点')
        if(id==='circuit'&&!same(p[0],p.at(-1)))review.push('赛道没有闭合')
        if(id==='avenues'&&roads.some(b=>b.points[0][1]>=b.points.at(-1)[1]))review.push('并排道路没有从北向南')
        if(id==='quarry'&&roads[0].surface!=='gravel')review.push('路面并非碎石')
        if(id==='quarry'&&builds.some(b=>b.wall!=='brick'))review.push('墙面没有用砖')
        if(id==='cloister'&&!builds.some(b=>b.entry==='through'))review.push('展厅没有前后通门')
        if(id==='cloister'&&builds.some(b=>b.floors!==1))review.push('展厅层数不符')
        if(id==='cloister'&&builds.some(b=>!['stone','ashlar','rock'].includes(b.wall)))review.push('展厅没有用石墙')
        if(id==='cloister'&&p[0][1]<=0)review.push('没有从南侧铺路')
        if(id==='cloister'&&trace?.buildings.some(n=>Math.hypot(n.at[0],n.at[2])>w.terrain.span*.1))review.push('展厅偏离中央')
        if(id==='port'&&(!p.every(([x])=>x<0)||p[0][1]>=p.at(-1)[1]))review.push('道路偏离西侧或方向有误')
        if(id==='port'&&roads[0].surface!=='asphalt')review.push('路面没有用沥青')
        if(id==='port'&&builds.some(b=>b.frame!=='portal'||b.roof!=='flat'))review.push('未采用平顶宽门构造')
        if(id==='village'&&roads[0].surface!=='paving')review.push('没有铺石板')
        if(id==='village'&&!(p[0][1]>0&&p.at(-1)[1]<0))review.push('没有从南到北')
        if(id==='village'&&!builds.some(b=>b.floors===2&&[b.wall,b.frame].some(v=>['timber','wood','board'].includes(v))))review.push('没有两层木构或木墙')
        if(['gardens','dunes'].includes(id)){
          const [x,z]=p[0],end=p.at(-1)
          if(!p.some(([u,v])=>Math.abs((u-x)*(end[1]-z)-(v-z)*(end[0]-x))>1e-4))review.push('路没有弯曲')
          if(id==='dunes'){
            if(x*end[0]>=0)review.push('没有横穿东西')
            if(roads[0].surface!=='dirt')review.push('不是土径')
            if(!builds.some(b=>b.frame==='ruin'&&['stone','rock','ashlar'].includes(b.wall)))review.push('缺少残破的石造建筑')
          }else{
            if(!(z>0&&end[1]<0))review.push('没有从南向北')
            if(roads[0].surface!=='paving')review.push('没有铺石板')
            if(bodies.filter(q=>q.kind==='prop'&&q.asset==='maple').length!==3)review.push('枫树没有恰好三棵独立实例')
          }
        }
      }
    }
    if(checks.counts===false)review.push('道路或楼房数量不符')
    if(checks.terrain===false)review.push('地形有偏差')
    if(checks.time===false)review.push('季节或时间有偏差')
    if(checks.layout===false&&!review.length)review.push('未满足布局要求')
    if(checks.entry===false&&!review.length)review.push('没有贯通入口')
    if(id==='port'&&await exists(dir+'weather.zaojing')){
      const weather=JSON.parse(strFromU8(unzipSync(await readFile(join(reports,dir+'weather.zaojing')))['world.json'])).sky
      if(!(weather.wet>0))review.push('地面没有变湿')
      if(weather.hour!==16||weather.season!=='spring')review.push('季节或时间有偏差')
    }
    if(checks.exactWidthOnly===false)review.push('路宽之外也发生改动')
    if(checks.bothWays===false){
      const walk=JSON.parse(await readFile(join(reports,dir+'walk.json'),'utf8'))
      const why=({water:'路线遇水',boundary:'端点超界'})[walk.examples?.[0]?.reason]
      review.push(why||'往返未通过')
    }
    if(error)review.push(error.includes('重合')?'道路重合，已拦截':error.includes('遇水')?'无可用干地，未采用':'操作未完成')
    const status=review.join(' · ')||(checks.layout||checks.entry?'专项检查通过':'请看原图核对细节')
    const prompt=turns.map(t=>'<p><b>'+html(choices[t.choice||t.scope]||t.scope)+(t.roadCount?' '+Number(t.roadCount)+' 条':'')+'</b>　'+html(t.prompt)+(t.ms?'　<small>'+ (t.ms/1000).toFixed(1)+' 秒</small>':'')+'</p>').join('')
    const initial=pics.failure?'failure':pics.weather?'weather':Object.keys(pics)[0]
    const item={name,genre,pics,initial,status,problem:!!review.length,links:links.join(' '),prompt,checks}
    if(!cards.has(id))cards.set(id,[])
    cards.get(id).push(item)
  }
}
const all=JSON.stringify([...cards.values()]).replaceAll('<','\\u003c')
const body=`<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>造境 · 从空地图试做</title>
<style>
*{box-sizing:border-box}body{margin:auto;background:#101716;color:#f0f3e9;font:15px/1.65 "Microsoft Yahei",sans-serif;max-width:1820px;padding:3vw}a{color:#e9bf7e;text-decoration:none}a:hover{text-decoration:underline}h1{font-size:clamp(30px,3.1vw,52px);letter-spacing:.04em;margin:.2em 0}p{margin:.25em 0;color:#c0cdc4}small{color:#9fb1a7}header,nav,.links,article>div,.runs{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header,article>div{justify-content:space-between}header{color:#ecbf7e;letter-spacing:2px}
nav{margin:20px 0 14px;gap:6px}.runs{margin:18px 0 0;gap:8px}.runs a{background:#202c29;padding:7px 11px;color:#d9e2d8;font-size:13px;border-radius:7px}.runs b{color:#f5c580;margin-right:5px}
button,select{cursor:pointer;background:#24312d;color:#dbebe0;border:1px solid #415048;border-radius:6px;padding:7px 13px;font:inherit}button.active{background:#eac083;color:#12241f}select{padding:2px;font-size:13px}main{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}article{min-width:0;border:1px solid #33423c;border-radius:11px;overflow:hidden;background:#1b2523}article>div,details{padding:10px 14px}article img{display:block;width:100%;height:auto;aspect-ratio:1366/768;object-fit:contain;background:#0b0e0d}summary{cursor:pointer}article strong{font-size:17px}details{border-top:1px solid #32453d;font-size:13px}summary,.good{color:#a9d6b4}.warn{color:#ffbc90}footer{margin:25px 0} @media(max-width:1150px){main{grid-template-columns:repeat(2,1fr)}}@media(max-width:720px){main{grid-template-columns:1fr}}
</style><header><span>造境　/　玩家操作复测</span><a href="查看成果.html">作品与实录 ↗</a></header>
<h1>从一块空地开始</h1><p>每张图都从空工程输入指令，逐次看预览、对照、确认、保存。切换阶段看原始截图，点图放大。右上角可切换测试轮次。</p>
<div class="runs">${batches.join('')}</div>
<nav>${Object.entries(stages).slice(0,-1).map(([k,v])=>'<button data-key="'+k+'">'+v+'</button>').join('')}<span style="flex:1"></span><small>本机 7B 模型　·　浏览器自动操作</small></nav><main></main>
<footer><p>每轮分母是独立工程数。指定铺法一组另测环路、共端点、平行路及展厅，不能直接与整组比较。往返只测首条路的两端。重开按工程数据逐字段核对。</p><p>全程按每条路的中心线正反走完，含首尾重合的环路。脚底半径 28 厘米，采样间隔不超过 12.5 厘米。<a href="道路全程.json">查看逐条结果</a></p><p>卡片展示最近一轮结果。失败时保留现场，若还没到所选阶段则显示已有截图。路端距离取最近入口最后一级台阶，单位为米。天气按原话列出的属性对照，其余实际变化逐项提醒。路边越界检查包括路缘石。没有检测到列出的偏差仍需看图核对。测试轮次链接可查原始记录。</p></footer>
<script>
const data=${all},names=${JSON.stringify(names)},stages=${JSON.stringify(stages)}
const main=document.querySelector('main'),tabs=document.querySelectorAll('nav button')
let active='weather'
const choice=data.map(d=>d.length-1)
function draw(){
 tabs.forEach(b=>b.classList.toggle('active',b.dataset.key===active))
 main.replaceChildren()
 data.forEach((rows,i)=>{
 const s=rows[choice[i]],el=document.createElement('article'),k=s.pics[active]?active:s.initial
 const status=s.checks.bothWays?'首路往返通过':s.checks.bothWays===false?'首路往返失败':'试走未完成'
 el.innerHTML='<div><strong></strong><select aria-label="测试轮次"></select></div><a target="_blank" href="'+s.pics[k]+'"><img alt="实机操作" src="'+s.pics[k]+'"></a><div><span class="'+(s.problem?'warn':'good')+'">'+s.status+'</span><span class="links">'+s.links+'</span></div><details><summary>'+stages[k]+' · '+status+' · 指令和用时</summary>'+s.prompt+'</details>'
 el.querySelector('strong').textContent=s.genre
 const menu=el.querySelector('select')
 rows.forEach((r,j)=>menu.add(new Option(names[r.name]||r.name,j)))
 menu.value=choice[i]
 menu.onchange=()=>{choice[i]=Number(menu.value);draw()}
 main.append(el)
 })
}
tabs.forEach(b=>b.onclick=()=>{active=b.dataset.key;draw()});draw()
</script></html>`
const dest=join(reports,'多玩法实测'+suffix+'.html')
await writeFile(dest,body.replace('href="道路全程.json"','href="道路全程'+suffix+'.json"'))
const {browser,page,errors}=await start(1600,1100)
try{
  await page.goto(pathToFileURL(dest).href)
  for(const k of ['add','weather']){
    await page.locator('[data-key='+k+']').click()
    await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())))
    await page.screenshot({path:join(reports,'多玩法'+suffix+'-'+k+'.jpg'),quality:94,fullPage:true})
  }
  if(errors.length)throw Error(errors.join(' '))
  console.log(dest,cards.size)
}finally{await browser.close()}
