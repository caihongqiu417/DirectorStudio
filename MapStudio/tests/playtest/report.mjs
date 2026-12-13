/** Private case reader. The runner never imports this module or the answer key. */
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {summarize} from './audit.mjs'
const root=process.argv[2]
const read=f=>JSON.parse(readFileSync(join(root,f),'utf8').replace(/^\uFEFF/,''))
const cases=read('reviews.json'),goals=read('plan/goals.json'),rubric=read('plan/rubric.json'),inputs=read('plan/inputs.json')
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const fmt=n=>n==null?'未达':n.toFixed(1)+' 秒'
const items=[]
for(const c of cases){
  const dir=join(root,c.path)
  const a=summarize(dir,c.origin&&join(root,c.origin))
  writeFileSync(join(dir,'audit.json'),JSON.stringify(a,null,2))
  assert(a.complete,c.path+' incomplete')
  const replay=read(c.path+'/replay.json')
  const goal=c.goal??goals[c.id].goal
  const targets=c.target??rubric[c.id]
  const plan=c.script??inputs[c.id]
  assert.deepEqual(a.rounds.map(r=>r.input),plan.rounds)
  assert.equal(c.results.length,a.rounds.length)
  const rounds=a.rounds.map((r,i)=>{
    const frame=replay.frames.find(f=>f.name==='r'+r.turn)
    const [grade,observed]=c.results[i]
    assert(['部分','未过','通过','未知'].includes(grade))
    assert(frame&&r.shot)
    const film=frame.first==null?null:frame.first/30
    const seconds=film==null?null:film-r.screenAt+r.sinceStartShot
    return {...r,expected:i?targets.edit:targets.first,observed,grade,frame:frame.first,film,seconds}
  })
  const useful=rounds.find(r=>r.turn===c.useful)
  if(c.useful)assert(useful?.preview&&useful.grade!=='未过'&&useful.seconds!=null,c.path+' unmatched candidate')
  const checks=Object.fromEntries(Object.entries(a.comparisons).filter(([k,v])=>v&&!['edit','first'].includes(k)).map(([k,v])=>[k,v.equal]))
  const change=a.comparisons.edit
  const versions=[...new Set(rounds.flatMap(r=>r.models.map(([m])=>m)))]
  items.push({...c,goal,rounds,checks,versions,seconds:useful?.seconds??null,
    change:change?.diff,expanded:change?.expanded,build:a.bundle,clock:replay.clock,
    reviews:a.reviews,locked:a.saveDisabled,duration:a.seconds,hz:a.sourceHz,
    passed:rounds[0].grade==='通过'&&rounds.at(-1).grade==='通过'})
}
const group=items.filter(c=>c.main)
const all=group.flatMap(c=>c.rounds)
const counts=a=>Object.fromEntries([...new Set(a)].map(k=>[k,a.filter(v=>v===k).length]))
const totals={tasks:group.length,rounds:all.length,previews:all.filter(r=>r.preview).length,valid:group.filter(c=>c.useful).length,
  achieved:group.filter(c=>c.passed).length,grades:counts(all.map(r=>r.grade)),modelTurns:all.filter(r=>r.models.length).length,
  calls:all.flatMap(r=>r.models).length,saveLocked:group.reduce((n,c)=>n+c.locked,0),reviews:group.reduce((n,c)=>n+c.reviews,0),
  durations:group.reduce((n,c)=>n+c.duration,0),builds:counts(group.map(c=>c.build.slice(0,8))),
  checks:Object.fromEntries(['refusal','afterError','undo','redo'].map(k=>[k,counts(group.map(c=>c.checks[k]).filter(x=>x!=null))]))}
console.log(totals)
writeFileSync(join(root,'results.json'),JSON.stringify({totals,items},null,2))
const checkName={refusal:'放弃',afterError:'无候选后',undo:'撤销',redo:'重做',mistake:'误点新建后放弃',open:'重新打开'}
const delta=d=>d?'新增 '+d.added.length+' / 调整 '+d.modified.length+' / 移除 '+d.removed.length+(d.fields?.length?' / '+d.fields.join('、'):''):'无可比版本'
const anchor=(href,txt)=>'<a href="'+escape(href)+'">'+escape(txt)+'</a>'
function card(c){
  const asset=(name,title)=>anchor(c.path+'/'+name,title)
  const checks=Object.entries(c.checks).map(([k,v])=>checkName[k]+(v?'一致':'不一致'))
  const table=c.rounds.map(r=>{
    const when=r.frame==null?'画面待核':r.film.toFixed(2)+' 秒 · 帧 '+r.frame
    const who=r.input||({circle:'仅圈一笔',upload:'仅上传图'})[r.mode]
    return '<section><a href="'+escape(c.path+'/'+r.shot)+'"><img loading="lazy" src="'+escape(c.path+'/'+r.shot)+'"></a>'+
      '<div class="text"><strong>第 '+r.turn+' 轮　'+escape(who)+'</strong><br><b>'+r.grade+'</b>　'+escape(r.observed)+
      '<p>预期为'+escape(r.expected)+'</p><small>'+escape(r.last3.join(' → '))+'</small>'+
      '<p>'+escape(r.decision??(r.disabled?'按钮不可用':'未确认场景'))+' · '+r.models.length+' 次模型响应'+(r.secondsToResult==null?'':' · 等待 '+fmt(r.secondsToResult))+'</p>'+
      '<button data-jump="'+(r.film??r.screenAt)+'">'+when+'</button>　'+asset('r'+r.turn+'.zaojing','本轮后存档')+
      '<details><summary>界面记录</summary>'+escape(r.ui??'无文字提案')+'</details></div></section>'
  }).join('')
  const media=['start.jpg','r1-before.jpg','final.jpg','walk.jpg','loaded.jpg','kept.zaojing','undo.zaojing','redo.zaojing']
  const more=media.filter(n=>existsSync(join(root,c.path,n))).map(n=>asset(n,n)).join('　')
  return '<article id="c'+escape(c.id)+'"><small>'+escape(c.main?'主测':'补测')+' · '+escape(c.build.slice(0,8))+' · '+escape(c.versions.join(' / ')||'无推理')+'</small>'+
    '<h2>'+escape(c.id+'　'+c.goal)+'</h2><p>首个有用候选　'+fmt(c.seconds)+'　　原速 '+fmt(c.duration)+'　　采集均值 '+c.hz.toFixed(2)+' 帧/秒</p>'+
    '<video controls preload="none" poster="'+escape(c.path+'/start.jpg')+'" src="'+escape(c.path+'/play.mp4')+'"></video>'+
    '<p>'+asset('events.jsonl','原始操作与回复')+'　'+asset('audit.json','存档与逐段路线')+'　'+asset('replay.json','逐帧匹配')+'　'+asset('play.mp4','原片')+'</p>'+
    '<div class="grid">'+table+'</div><p>'+escape(checks.join(' · '))+'　　预览禁存 '+c.locked+'/'+c.reviews+'</p>'+
    '<p>末轮对象　'+escape(delta(c.change))+'　　展开后　'+escape(delta(c.expanded))+'</p>'+
    '<p>路线核对　'+escape(c.route)+'</p><p>可能原因　'+escape(c.cause)+'</p><p>额外学习　'+escape(c.learn)+'</p><small>'+more+'</small><p>'+anchor('#top','回到目录')+'</p></article>'
}
const html=`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>造境　独立试玩记录</title>
<style>
body{background:#10191b;color:#dee8e9;font:15px/1.7 "Microsoft YaHei",sans-serif;margin:3vw auto;max-width:1240px;padding:0 4vw}
small,summary{color:#aac1c4} h1{font-size:34px} h2{font-weight:500} a,button{color:#7bd8d1;text-decoration:underline;text-underline-offset:4px}
button{background:none;font:inherit;border:0;padding:0}button,summary{cursor:pointer}b{color:#ffcb83}article{padding:30px 0;border-top:1px solid #395152;margin-top:36px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:14px}section{background:#1c292c;border-radius:10px;overflow:hidden}
.text{padding:14px 18px}video{width:min(100%,800px);display:block;background:#090e10}img{width:100%}nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:8px}
</style><body id="top"><small>本地证据册　/　自动化模拟　/　未招募真人</small><h1>造境　从第一句话到存档</h1>
<p>主测 ${totals.tasks} 题 · ${totals.rounds} 轮 · 出现 ${totals.previews} 次场景预览 · ${totals.valid} 题出现有用候选 · ${totals.achieved} 题首尾都通过</p>
<p>点击时间可从结果前两秒开始播放，点击图片查看原图。每轮的下载包只含当时已确认的内容。拒绝时，图上是候选，存档是原版。补测另计。</p>
<p>首个有用候选按预注册条件复核，时间从首轮输入至录像中匹配的画面，含重试与取证。每轮等待从点击生成至界面返回。帧号从 0 起，视频 30 帧/秒，保留等候和停帧。采集均值不代表渲染帧率。</p>
<nav>${items.map(c=>anchor('#c'+c.id,c.id+'　'+c.goal)).join('')}</nav>
${items.map(card).join('')}
<script>
for(const button of document.querySelectorAll('button'))button.onclick=()=>{
  const v=button.closest('article').querySelector('video')
  for(const item of document.querySelectorAll('video'))item.pause()
  v.currentTime=Math.max(0,Number(button.dataset.jump)-2)
  v.scrollIntoView({block:'center'})
  v.play()
}
</script></body></html>`
writeFileSync(join(root,'index.html'),html)
