import {Session,projectSchema,pt,type Project} from '../../sdk/document.js'
import {emptyFx,fxSchema,reviseFx,applyFxPlan,compileFx,type FxDocument,type FxOp} from './index.js'
import {makeStage,blank,projectFor} from './stage.js'
import {phrases} from './samples.js'

const el=(id:string)=>document.getElementById(id) as HTMLInputElement
const status=(s:string)=>el('status').textContent=s
const canvas=document.querySelector('canvas')!
const names:Record<string,string>={hand:'掌心',left:'左手',right:'右手',shot:'飞行',trail:'拖尾',contact:'命中',feet:'脚下',
  aim:'落点',target:'目标',world:'世界',miss:'地面事件',secondary:'次级'}
for(const [id,label] of Object.entries(names))el('anchor').append(new Option(label,id))
const stage=await makeStage(canvas)
let session=new Session(blank()),base=emptyFx(),candidate:FxDocument|undefined
let program=compileFx(base),original=false,selected='',n=0,last=78,playing=false,stamp=0
const current=()=>candidate??base
const shown=()=>original?session.accepted:session.current
const active=()=>current().layers.find(l=>l.id===selected)
const heavy=()=>el('style').value==='weight'
function draw(frame=n){
  n=Math.max(0,Math.min(frame,last))
  const p=shown()
  const state=stage.draw(p,program,n,el('view').value,el('show').checked,el('solo').checked?selected:'')
  el('tick').value=String(n)
  el('counter').textContent=n+' / '+last+' 帧 · '+p.fps+' fps'
  el('stats').textContent=state.commands+' 条指令'+(state.dropped?' · 预算略过 '+state.dropped:'')+
    (state.hit!==null?' · 接触 '+Math.ceil(state.hit*p.fps)+' 帧':'')
  canvas.dataset.sample=JSON.stringify(state)
}
function pause(){
  playing=false;el('play').textContent='播放'
}
function select(id=''){
  selected=id
  for(const b of el('layers').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.value===id))
  const l=active()
  el('options').hidden=!l
  if(!l)el('solo').checked=false
  if(l){
    el('anchor').value=l.anchor;el('color').value=l.material.color
    el('hide').textContent=l.visible?'隐藏':'恢复'
  }
  draw()
}
function sync(msg:string,frame=n){
  pause();original=false;n=frame
  program=compileFx(current())
  last=Math.ceil(Math.max(2.7*program.fps,program.durationFrames+(session.current.skills[0]?.release??0)*program.fps+program.fps))
  el('tick').max=String(last)
  for(const key of ['accept','cancel','compare'])el(key).disabled=!session.pending
  for(const key of ['save','fx','project'])el(key).disabled=session.pending||!session.accepted.skills.length
  el('compare').textContent='对比原版'
  el('json').value=JSON.stringify(current(),null,2)
  el('layers').replaceChildren()
  const list=current().layers
  if(!list.length)el('layers').textContent='从下面的描述开始，或载入示例。'
  for(const [i,l] of list.entries()){
    const b=document.createElement('button'),dot=document.createElement('i'),tag=document.createElement('span')
    b.value=l.id;dot.style.background=l.material.color
    tag.textContent=l.visible?(names[l.anchor]??l.anchor)+' · '+l.start+' 帧':'已隐藏'
    b.append(dot,(i+1)+'　'+l.label,tag)
    b.onclick=()=>select(selected===l.id?'':l.id)
    el('layers').append(b)
  }
  select(active()?selected:'')
  status(msg)
}
function preview(d:FxDocument,msg:string,p=projectFor(session.current,d,heavy()),frame=n){
  if(d.fps!==p.fps)throw Error('特效和技能的帧率必须一致')
  session.propose(p)
  candidate=d
  sync(msg+' · 采用后可保存',frame)
}
function action(id:string,f:()=>void){
  el(id).onclick=()=>{try{f()}catch(e){status(String(e))}}
}
action('preview',()=>{
  const rev=reviseFx(current(),el('text').value,selected?[selected]:undefined)
  if(!rev.changed.length){status('没有修改。'+rev.unresolved.join('，'));return}
  const note=rev.unresolved.length?'，未执行 '+rev.unresolved.join('，'):''
  preview(rev.document,'预览 '+rev.changed.length+' 层'+note,undefined,current().layers.length?n:12)
})
function edit(op:FxOp){
  const rev=applyFxPlan(current(),{operations:[op],unresolved:[]})
  if(op.op==='reuse')selected=rev.changed[0]
  preview(rev.document,'预览 '+rev.changed.join('、'))
}
action('paint',()=>edit({op:'edit',id:selected,params:{color:el('color').value,anchor:el('anchor').value}}))
action('hide',()=>edit({op:'edit',id:selected,params:{visible:!active()!.visible}}))
action('copy',()=>edit({op:'reuse',source:selected,params:{start:active()!.start+3}}))
action('apply',()=>preview(fxSchema.parse(JSON.parse(el('json').value)),'预览完整特效'))
action('clear',()=>select())
el('style').onchange=()=>{
  if(session.current.skills.length)preview(current(),'预览动作节奏')
}
action('compare',()=>{
  original=!original
  program=compileFx(original?base:current())
  el('compare').textContent=original?'看候选':'对比原版'
  draw()
})
action('accept',()=>{
  session.accept();base=current();candidate=undefined
  sync('已采用，可保存整套或继续修改')
})
action('cancel',()=>{
  session.cancel();candidate=undefined;el('style').value=session.accepted.skills[0]?.release===1?'weight':'light'
  sync('已放弃预览')
})
action('new',()=>{
  selected='';el('text').value='';el('style').value='light'
  preview(emptyFx(),'预览空工程',blank(),0)
})
for(const [i,id] of ['light','weight'].entries())action(id,()=>{
  select();el('text').value=phrases[i];el('style').value=id
  const d=reviseFx(emptyFx(),phrases[i]).document
  preview(d,'从空工程预览 '+d.layers.length+' 层',projectFor(blank(),d,heavy()),12)
})
function save(name:string,data:unknown){
  const link=document.createElement('a')
  link.download=name;link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),3000)
}
action('save',()=>save('turn.fxscene.json',{format:'skillstudio/fxscene@1',project:session.accepted,fx:base,skillId:session.accepted.skills[0].id}))
action('project',()=>save('turn.skillproject',session.accepted))
action('fx',()=>save('turn.fx.json',base))
el('open').onchange=async()=>{
  const rev=session.revision
  try{
    const file=el('open').files?.[0]
    if(!file)return
    const data=JSON.parse(await file.text())
    if(rev!==session.revision)throw Error('已忽略过期文件')
    let p:Project,d:FxDocument
    if(data.format==='skillstudio/fxscene@1'){
      p=projectSchema.parse(data.project);d=fxSchema.parse(data.fx)
      if(p.skills[0]?.id!==data.skillId)throw Error('技能编号不匹配')
    }else if(data.format==='skillstudio/project@1'){
      p=projectSchema.parse(data);d=emptyFx(p.fps)
    }else{
      d=fxSchema.parse(data)
      p=projectFor(session.current,d,heavy())
    }
    if(p.actors.length!==2||p.actors.some((a,i)=>a.rig!==blank().actors[i].rig)||p.skills.length!==1||
      p.skills[0].animation||p.skills[0].count!==1||p.skills[0].pattern&&p.skills[0].pattern!=='flight'||
      p.fps!==d.fps)throw Error('试片场仅支持本页导出的同帧率双人单发工程')
    el('style').value=p.skills[0].release===1?'weight':'light'
    selected=''
    preview(d,'已打开 '+file.name,p,12)
  }catch(e){status(String(e))}finally{el('open').value=''}
}
action('swap',()=>{
  const p=structuredClone(session.current)
  for(const a of p.actors)a.pos=pt(-a.pos.x,-a.pos.z)
  p.aim=pt(-p.aim.x,-p.aim.z)
  preview(current(),'预览交换站位',p)
})
action('miss',()=>{
  const p=structuredClone(session.current)
  if(!p.skills.length)throw Error('请先制作特效')
  // 只移动目标，使距离跨过宿主技能范围，演示与正常命中使用相同的启动条件。
  p.actors[1].pos=pt(p.actors[1].pos.x,p.actors[1].pos.z===0?-1.25:0)
  preview(current(),'预览目标移出或回到范围',p)
})
function tick(now:number){
  if(!playing)return
  let next=Math.floor((now-stamp)*shown().fps*Number(el('speed').value)/1000)
  if(next>last){
    if(el('loop').checked){stamp=now;next=0}
    else{pause();next=last}
  }
  if(n!==next)draw(next)
  if(playing)requestAnimationFrame(tick)
}
action('play',()=>{
  if(playing){pause();return}
  if(n>=last)draw(0)
  playing=true;el('play').textContent='暂停'
  stamp=performance.now()-n*1000/(shown().fps*Number(el('speed').value))
  requestAnimationFrame(tick)
})
el('speed').onchange=pause
el('tick').oninput=()=>{pause();draw(Number(el('tick').value))}
action('prev',()=>{pause();draw(n-1)})
action('next',()=>{pause();draw(n+1)})
for(const id of ['view','show','solo'])el(id).onchange=()=>draw()
canvas.onclick=e=>{
  const hit=stage.pick(e.offsetX/canvas.clientWidth*2-1,1-e.offsetY/canvas.clientHeight*2)
  if(hit)select(hit)
}
document.onkeydown=e=>{
  if((e.target as HTMLElement).matches('textarea,select,input,button'))return
  const id=({ArrowLeft:'prev',ArrowRight:'next',Space:'play'} as Record<string,string>)[e.code]
  if(id){e.preventDefault();el(id).click()}
}
sync('空工程 · 输入描述后点预览修改')
document.body.dataset.ready='yes'
const capture=new URLSearchParams(location.search).get('capture')
if(capture&&/^\d{1,3}$/.test(capture)){
  el('light').click()
  el('accept').click()
  const refresh=()=>{draw(Number(capture));requestAnimationFrame(refresh)}
  refresh()
}
