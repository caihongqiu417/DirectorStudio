import {film} from './film.mjs'
import {castLooks} from './hero/index.mjs'
import {mix} from './audio.mjs'
import {validate} from '/sdk/stage.mjs'
import {directTake,requestedResult,resolveWards} from '/sdk/director.mjs'
import {pauseBefore,subtitleAt} from '/sdk/rhythm.mjs'
const results=[['unknown','待定'],['miss','落空'],['block','格挡'],['hit','命中']]
const heroSample=key=>['eclipse','eclipse-ai','storm','afterbell','ferry','ferry-ai'].includes(key)
const teams=[['dawn','晨曦阵营'],['void','幽冥阵营']]
const costumes=[['azurite','青衣 · 女'],['cinnabar','赤甲 · 男'],['harborWoman','杏衣 · 女'],['harborMan','银发 · 男']]
function dress(p,index){
  Object.assign(p,{appearance:index%2?'pilot':'scholar',look:costumes[index][0],voiceIndex:index})
  return p
}
const $=id=>document.getElementById(id)
const say=text=>$('status').textContent=text
const actions={speak:'说话',listen:'倾听',approach:'走近',retreat:'后退',guard:'格挡',react:'惊讶'}
const labels={...actions,'tide-pulse':'潮汐震荡','amber-arc':'流金回斩','violet-bolt':'星芒贯穿'}
const skills=['tide-pulse','amber-arc','violet-bolt']
let take,draw,frame=0,selected=0,busy,source,clock,origin,started,buffer,range,loop=false
let images=[],reference='',pins=[],people=[],notes=[],currentSkills=skills,seconds={}
const undo=[],redo=[]
let cached,library=[],pendingCatalog,cover,coverFrame=0
const make=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;return e}
const options=(e,list,value)=>{e.replaceChildren(...list.map(([key,label])=>new Option(label,key)));if(value!==undefined)e.value=value;return e}
const acts=(ids,styles)=>[...Object.keys(actions),...(ids??[])].map(id=>
  [id,styles?.find(s=>s.id===id)?.name||(Object.hasOwn(labels,id)?labels[id]:id)])
function actionOptions(value){
  const catalog=pendingCatalog??take
  options($('act'),acts(catalog.skills,catalog.library),value)
}
function field(value,placeholder,change){
  const e=make('input')
  e.value=value;e.placeholder=e.ariaLabel=placeholder;e.oninput=()=>change(e.value)
  return e
}
function row(where,children,remove){
  const r=make('div');r.className='line'
  r.append(...children)
  if(remove){const x=make('button','×');x.title='移除';x.onclick=()=>{remove();form()};r.append(x)}
  $(where).append(r)
  return r
}
function setForm(spec){
  if(spec===take)pendingCatalog=undefined
  people=structuredClone(spec.cast)
  $('genre').value=spec.genre==='fantasy'?'fantasy':'drama'
  options($('length'),Array.from({length:7},(_,i)=>[i+6,(i+6)+' 镜']),spec.shotCount??(people.length>2?10:6))
  $('weather').value=spec.weather==='rain'?'rain':'sun'
  $('preview').value=['hero','figures'].includes(spec.preview)?spec.preview:'human'
  images=spec.images||[];reference=spec.reference||''
  currentSkills=spec.skills??skills
  library=spec.library??[]
  seconds=spec.skillSeconds??{}
  notes=[...(spec.notes||[])]
  $('story').value=spec.premise??spec.story??''
  pins=structuredClone(spec.pins??[])
  $('locks').open=pins.length>0&&pins.length<=6
  for(const pin of pins)pin.direction=spec.directions?.find(d=>d.shot===pin.shot)
  if($('voice').querySelector('option[value="qwen"]')&&spec.voice)$('voice').value=spec.voice==='qwen'?'qwen':'system'
  form()
}
function form(){
  const battle=$('genre').value==='fantasy'
  if(battle){
    $('preview').value='hero'
    people.forEach((p,i)=>p.team??=teams[i%2][0])
  }
  $('preview').disabled=battle
  $('story').placeholder=battle?'谁与谁交锋？写下双方目的、转折和胜负，AI 会按角色和招式编排全场。':'写下地点、人物关系和意外。也可以只给一张图或一段视频。'
  $('headcount').textContent=people.length+' / 4'
  $('weather').disabled=$('preview').value!=='hero'
  $('unlock').hidden=$('locks').hidden=!pins.length
  $('lockTitle').textContent='已指定 '+pins.length+' 镜 · 修改人物、动作和原话'
  $('skillInfo').hidden=!battle&&!library.length
  $('skillInfo').textContent=battle?
    '招式　'+(currentSkills.map(id=>library.find(s=>s.id===id)?.name||labels[id]||id).join('、')||'请通过「补充信息」导入技能工程'):
    '已读入 '+library.length+' 个技能的名称、主色和时长。预览使用舞台特效，实际执行交给宿主。'
  $('draft').textContent=battle?'先看分镜':'先看台词'
  $('reference').hidden=!images.length&&!reference
  $('reference').value=reference
  for(const id of ['actors','pins','notes','refs'])$(id).replaceChildren()
  const lookNames=castLooks(people)
  for(const [i,p] of people.entries()){
    const title=field(p.name,'演员姓名',s=>{
      p.name=s
      for(const el of document.querySelectorAll('#pins option[data-role],#actors .wardBy option'))if(el.value===p.id)el.text=s
    })
    title.maxLength=40
    const role=field(p.role??'','身份、想做的事、知道什么',s=>p.role=s)
    role.className='grow'
    const look=options(make('select'),costumes,lookNames[i])
    look.ariaLabel='演员造型与声线 '+(i+1)
    look.title='下一次生成时使用的造型与声线'
    look.onchange=()=>{dress(p,look.selectedIndex);say('下次生成整段时换用所选演员和对应声线')}
    const actor=row('actors',[title,look,role],people.length===2?null:()=>{
      people.splice(i,1);pins=pins.filter(pin=>pin.actor!==p.id&&pin.target!==p.id)
    })
    actor.classList.add('actor')
    const allies=people.filter(q=>q!==p&&q.team===p.team)
    if(!allies.some(q=>q.id===p.wardBy))delete p.wardBy
    if(battle){
      const team=options(make('select'),teams,p.team)
      team.ariaLabel='阵营 '+(i+1)
      team.className='team'
      team.onchange=()=>{p.team=team.value;form()}
      const ward=options(make('select'),[['','无人'],...allies.map(q=>[q.id,q.name])],p.wardBy??'')
      ward.ariaLabel='护阵者 '+(i+1)
      ward.className='wardBy'
      ward.disabled=!allies.length
      ward.onchange=()=>{if(ward.value)p.wardBy=ward.value;else delete p.wardBy}
      const formation=make('div')
      formation.className='formation'
      formation.append(team,make('span','护阵者'),ward)
      actor.dataset.team=p.team
      actor.append(formation)
    }
  }
  notes.forEach((v,i)=>{
    const e=field(v,'补充人物关系、环境或结局…',s=>notes[i]=s)
    e.className='grow';row('notes',[e],()=>notes.splice(i,1))
  })
  for(const [i,p] of pins.entries()){
    const a=options(make('select'),Array.from({length:+$('length').value},(_,j)=>[j+1,'第'+(j+1)+'镜']),p.shot)
    for(const opt of a.options)opt.disabled=pins.some(pin=>pin!==p&&pin.shot===+opt.value)
    const b=options(make('select'),people.map(r=>[r.id,r.name]),p.actor)
    for(const opt of b.options)opt.dataset.role=''
    const c=options(make('select'),acts(currentSkills,library),p.action)
    const caster=people.find(r=>r.id===p.actor)
    const opponents=battle&&currentSkills.includes(p.action)
    const targets=people.filter(r=>r!==caster&&(!opponents||r.team!==caster?.team))
    if(!targets.some(r=>r.id===p.target))delete p.target
    const to=options(make('select'),[['','对谁 · 自动'],...targets.map(r=>[r.id,r.name])],p.target??'')
    for(const opt of to.options)if(opt.value)opt.dataset.role=''
    a.onchange=()=>{p.shot=+a.value;form()}
    b.onchange=()=>{p.actor=b.value;if(p.target===p.actor)delete p.target;form()}
    c.onchange=()=>{p.action=c.value;delete p.direction;form()}
    to.onchange=()=>{if(to.value)p.target=to.value;else delete p.target}
    const mode=options(make('select'),[['auto','自动写词'],['line','指定原话'],['quiet','无台词']],p.text===undefined?'auto':p.text?'line':'quiet')
    const words=field(p.text??'','输入原话',s=>p.text=s)
    const purpose=field(p.intent??'','这一镜要做什么（可选）',s=>{if(s)p.intent=s;else delete p.intent})
    purpose.maxLength=160
    purpose.ariaLabel='第'+p.shot+'镜要做的事'
    words.maxLength=120;words.hidden=mode.value!=='line'
    mode.onchange=()=>{
      words.hidden=mode.value!=='line'
      if(mode.value==='auto')delete p.text
      else p.text=words.hidden?'':words.value
      if(!words.hidden)words.focus()
    }
    const fields=[a,b,to,c,mode]
    if($('preview').value==='hero'&&currentSkills.includes(p.action)){
      const d=options(make('select'),[['','自动'],...results],p.direction?.result??'')
      d.ariaLabel='第'+p.shot+'镜的技能预演结果'
      d.onchange=()=>{p.direction=d.value?{...p.direction,result:d.value}:undefined}
      fields.push(d)
    }
    const r=row('pins',fields,()=>pins.splice(i,1))
    r.append(purpose,words)
    fields.forEach((e,j)=>{if(!e.ariaLabel)e.ariaLabel='第'+p.shot+'镜 · '+['镜号','角色','对谁','动作','台词'][j]})
  }
  images.forEach((url,i)=>{
    const b=make('button'),im=make('img');im.src=url;b.append(im);b.title='移除第 '+(i+1)+' 张'
    b.onclick=()=>{images.splice(i,1);reference='';form()};$('refs').append(b)
  })
  $('addPerson').disabled=$('addActor').disabled=people.length>=4
  $('pin').disabled=pins.length>=+$('length').value
  $('media').disabled=images.length>=4
}
$('genre').onchange=()=>{
  if($('genre').value==='fantasy'&&!currentSkills.length)currentSkills=skills
  form()
}
$('unlock').onclick=()=>{
  pins=[]
  form()
  say('已放开全部分镜。保留剧情、角色和招式，生成时由 AI 重新编排。')
  $('story').focus()
}
$('add').onclick=()=>$('menu').hidden=!$('menu').hidden
$('reference').oninput=()=>reference=$('reference').value
$('menu').onclick=()=>$('menu').hidden=true
$('addActor').onclick=()=>{
  const id=['a','b','c','d'].find(id=>!people.some(p=>p.id===id))
  const occupied=castLooks(people)
  const index=costumes.findIndex(([look])=>!occupied.includes(look))
  const name=['角色一','角色二','角色三','角色四'].find(name=>!people.some(p=>p.name===name))
  const actor=dress({id,name,role:''},index)
  if($('genre').value==='fantasy')actor.team=people.filter(p=>p.team==='dawn').length>people.length/2?'void':'dawn'
  people.push(actor)
  if(+$('length').value===6)$('length').value='10'
  form();$('actors').lastChild.firstChild.select()
}
$('addPerson').onclick=()=>$('addActor').click()
$('length').onchange=()=>{
  const min=Math.max(6,...pins.map(p=>p.shot))
  if(+$('length').value<min){$('length').value=min;say('第 '+min+' 镜已指定，请先移除该镜的安排')}
  form()
}
$('weather').onchange=()=>{
  const weather=$('weather').value
  if(!take){if(draw&&cover)draw({...cover,weather},coverFrame);return}
  const f=frame
  commit({...take,weather},selected,false);paint(f)
}
$('note').onclick=()=>{notes.push('');form();$('notes').lastChild.firstChild.focus()}
$('pin').onclick=()=>{
  pins.push({shot:Array.from({length:+$('length').value},(_,i)=>i+1).find(i=>!pins.some(p=>p.shot===i)),actor:people[0].id,action:'speak'})
  $('locks').open=true;form();$('pins').lastChild.firstChild.focus()
}
$('media').onclick=()=>$('file').click()
$('library').onclick=()=>$('skillsFile').click()
$('skillsFile').onchange=async e=>{
  const f=e.target.files[0];e.target.value=''
  if(!f)return
  try{
    const {skillCatalog,mergeSkillCatalog}=await import('/sdk/catalog.mjs')
    const incoming=skillCatalog(JSON.parse(await f.text()))
    const data=take?mergeSkillCatalog(take,incoming):incoming
    library=data.library;seconds=data.skillSeconds;currentSkills=data.skills
    pins=pins.filter(p=>Object.hasOwn(actions,p.action)||currentSkills.includes(p.action))
    form()
    if(take){
      pendingCatalog=data
      actionOptions($('act').value)
      say('在“逐镜修改”里选招，点“只重拍这一镜”后写入作品。')
    }else say('技能已载入下一次整段生成。可在“指定动作”里选招。')
  }catch(err){say(err.message)}
}
const ready=(el,evt)=>new Promise((ok,fail)=>{
  el.addEventListener(evt,ok,{once:true})
  el.onerror=()=>fail(Error('无法读取这份媒体，请换一个格式'))
})
$('file').onchange=async e=>{
  const file=e.target.files[0];e.target.value=''
  if(!file)return
  const url=URL.createObjectURL(file)
  try{
    const isVideo=file.type.startsWith('video')
    const el=make(isVideo?'video':'img')
    const load=ready(el,isVideo?'loadeddata':'load');el.src=url;await load
    const n=isVideo?Math.min(4-images.length,3):1
    const w=el.videoWidth||el.width,h=el.videoHeight||el.height,k=Math.min(1,576/Math.max(w,h))
    const c=make('canvas');c.width=Math.max(1,w*k);c.height=Math.max(1,h*k)
    for(let i=0;i<n;i++){
      if(isVideo){const sought=ready(el,'seeked');el.currentTime=el.duration*(.5+i)/n;await sought}
      c.getContext('2d').drawImage(el,0,0,c.width,c.height)
      images.push(c.toDataURL('image/jpeg',.84))
    }
    reference='';form();say('已加入 '+n+' 张参考画面，可继续补充剧情')
  }catch(err){say(err.message)}finally{URL.revokeObjectURL(url)}
}
function actorName(id){return take.cast.find(p=>p.id===id).name}
function describeAction(c,library){
  const name=library?.find(s=>s.id===c.skill)?.name||labels[c.skill||c.action]||c.skill
  if(!c.skill)return name
  const d=c.director??c
  const effect=d.warded?'护阵格挡':d.result==='hit'&&d.down?'击倒':results.find(([key])=>key===d.result)?.[1]
  return [d.leap?'腾空':'',name,effect].filter(Boolean).join(' · ')
}
function paint(f){
  frame=Math.max(0,Math.min(take.frames-1,f))
  const i=draw(take,frame,$('view').value)
  const c=take.cues[i]
  $('sub').textContent=subtitleAt(c,frame)?actorName(c.actor)+'　'+c.text:''
  $('slider').value=frame
  $('counter').textContent=frame+' / '+(take.frames-1)+' 帧'
  Array.from($('strip').children).forEach((btn,j)=>btn.classList.toggle('live',i===j))
}
function select(i,jump=false){
  selected=i
  const c=take.cues[i]
  if(jump){stop();paint(c.frame)}
  Array.from($('strip').children).forEach((btn,j)=>btn.classList.toggle('active',i===j))
  const item=$('strip').children[i]
  if(item)$('strip').scrollLeft=item.offsetLeft-$('strip').children[0].offsetLeft
  const names=take.cast.map(p=>[p.id,p.name])
  options($('who'),names,c.actor)
  actionOptions(c.skill||c.action)
  const targets=()=>{
    const actor=take.cast.find(p=>p.id===$('who').value)
    const spell=take.genre==='fantasy'&&(pendingCatalog??take).skills?.includes($('act').value)
    const choices=take.cast.filter(p=>p!==actor&&(!spell||p.team!==actor.team))
    const target=$('target').value
    options($('target'),choices.map(p=>[p.id,'对 '+p.name]))
    if(choices.some(p=>p.id===target))$('target').value=target
  }
  $('act').onchange=$('who').onchange=targets;targets();$('target').value=c.target
  $('camera').value=c.camera||'auto';$('dialog').value=c.text;$('change').value=''
  $('attitude').value=c.attitude||'auto'
  $('resultLabel').hidden=$('outcome').hidden=take.preview!=='hero'||!c.skill
  $('resultLabel').textContent=c.director?.source==='host'?'宿主记录':c.director?.warded?'护阵格挡':'预演'
  // Keep the intended hit selected so an explicit block is still selectable.
  options($('outcome'),results,requestedResult(c.director)||'unknown')
  $('leapLabel').hidden=$('downLabel').hidden=take.genre!=='fantasy'||!c.skill
  $('leap').checked=c.director?.leap??(i%3===1)
  $('down').checked=!!c.director?.down
  $('pauseLabel').hidden=$('pause').hidden=c.action!=='speak'||!c.text
  $('responseLabel').hidden=$('response').hidden=take.preview==='figures'||!c.text||c.action!=='speak'
  $('response').value=c.reaction==='stunned'?'stunned':'auto'
  const lead=c.leadFrames??0
  options($('pause'),[...new Set([0,6,12,16,24,30,45,60,lead])].sort((a,b)=>a-b)
    .map(n=>[n,n?(n/take.fps).toFixed(2)+' 秒':'无']),lead)
}
function stop(){
  if(source){source.onended=null;source.stop();source.disconnect();source=null}
  $('play').textContent='播放'
}
function audio(){
  clock??=new AudioContext()
  return clock.resume()
}
async function play(from=0,to=take.frames){
  stop()
  await audio()
  if(source)return
  if(!buffer){
    const raw=mix(take)
    buffer=clock.createBuffer(1,raw.length,24000)
    buffer.copyToChannel(raw,0)
  }
  source=clock.createBufferSource()
  source.buffer=buffer;source.playbackRate.value=+$('rate').value;source.connect(clock.destination)
  origin=from;started=clock.currentTime+.045;range=to
  source.onended=()=>{stop();paint(to-1);if(loop)playShot()}
  source.start(started,from/take.fps,(to-from)/take.fps)
  $('play').textContent='暂停'
  paint(from)
  const thisRun=source
  function update(){
    if(thisRun!==source)return
    const next=Math.min(range-1,origin+Math.floor(Math.max(0,clock.currentTime-started)*take.fps*source.playbackRate.value))
    if(frame!==next)paint(next)
    requestAnimationFrame(update)
  }
  requestAnimationFrame(update)
}
function playShot(){const c=take.cues[selected];return play(c.frame,c.frame+c.frames)}
function show(t,index=0,restore=true){
  validate(t)
  if(t.cast.length>4)throw Error('本预览最多显示四人。引擎端支持八人。')
  t=resolveWards(t)
  stop();take=t;buffer=cached=null
  if(restore)setForm(t)
  $('strip').replaceChildren(...t.cues.map((c,i)=>{
    const btn=make('button')
    const detail=t.cast.length>2?' → '+actorName(c.target):' / '+(t.library?.find(s=>s.id===c.skill)?.name||labels[c.skill||c.action]||c.skill)
    btn.append(make('small',(i+1)+' · '+actorName(c.actor)+detail),make('span',c.text||describeAction(c,t.library)))
    btn.onclick=()=>select(i,true);return btn
  }))
  $('slider').max=t.frames-1
  $('read').disabled=false
  $('edit').hidden=$('play').disabled=$('save').disabled=$('export').disabled=$('watch').disabled=false
  $('undo').disabled=!undo.length;$('redo').disabled=!redo.length
  $('info').hidden=false
  $('observed').textContent=[t.reference,t.model,Array.isArray(t.pickups)?'人工改写第 '+t.pickups.join('、')+' 镜':'',t.voice==='qwen'?'Qwen3-TTS':'系统配音',t.timing?.planMs?'生成 '+t.timing.planMs+' ms':'',t.timing?.voiceMs?'配音 '+t.timing.voiceMs+' ms':'',...(t.chapters||[]).map(p=>'续演 · '+p.story)].filter(Boolean).join(' · ')
  $('continue').hidden=t.cues.length>34
  $('make').textContent='重新生成整段'
  select(index,true)
}
function commit(t,index=0,restore=true){
  validate(t)
  if(t.cast.length>4)throw Error('本预览最多显示四人。引擎端支持八人。')
  if(take)undo.push(take)
  if(undo.length>12)undo.shift()
  redo.length=0;show(t,index,restore)
}
$('undo').onclick=()=>{redo.push(take);show(undo.pop());say('已恢复上一版')}
$('redo').onclick=()=>{undo.push(take);show(redo.pop());say('已重做')}
$('slider').oninput=()=>{if(take){stop();paint(+$('slider').value)}}
$('view').onchange=()=>{if(take)paint(frame)}
$('read').onclick=()=>{
  stop()
  $('lineHint').textContent='选择一镜，回到对应位置'
  $('record').hidden=true
  $('lines').replaceChildren(...take.cues.map((c,i)=>{
    const b=make('button')
    b.append(make('small',i+1),make('b',actorName(c.actor)+' → '+actorName(c.target)),make('span',c.text||'（'+describeAction(c,take.library)+'）'))
    b.onclick=()=>{$('script').close();select(i,true);$('dialog').focus()}
    return b
  }))
  $('script').showModal()
}
$('closeScript').onclick=()=>$('script').close()
function readDraft(body,draft){
  const name=id=>body.cast.find(p=>p.id===id).name
  $('lineHint').textContent='可以直接改词。留空则无台词，关闭则放弃草稿。'
  const beats=draft.beats.map(b=>({...b}))
  $('lines').replaceChildren(...beats.map((c,i)=>{
    const r=make('label')
    const line=field(c.text,'无台词',text=>c.text=text)
    line.maxLength=120
    line.ariaLabel='第'+(i+1)+'镜台词'
    const pair=make('b',name(c.actor)+' → '+name(c.target))
    if(body.genre==='fantasy')pair.append(make('small',describeAction(c,body.library)))
    r.append(make('small',i+1),pair,line)
    return r
  }))
  $('record').hidden=false
  $('record').onclick=()=>{
    const changed=beats.flatMap((c,i)=>c.text!==draft.beats[i].text?[i+1]:[])
    const locks=body.pins.map(p=>changed.includes(p.shot)&&p.text!==undefined?{...p,text:beats[p.shot-1].text}:p)
    $('script').close()
    job('prepare',{...body,pins:locks,reference:draft.reference,beats},undefined,{model:draft.model,pickups:changed})
  }
  $('script').showModal()
}
$('preview').onchange=async()=>{
  const preview=$('preview').value
  form()
  if(!take){
    if(draw&&cover)draw(preview==='hero'?{...cover,weather:$('weather').value}:{...await example('letter.take'),preview},preview==='hero'?coverFrame:18)
    return
  }
  if(take.genre==='fantasy'&&preview!=='hero'){say('本次风格将在重新生成剧情片时使用。');return}
  const f=frame
  commit(preview==='hero'?directTake(take):{...take,preview},selected,false)
  paint(f)
}
$('response').onchange=async()=>{
  const reaction=$('response').value
  const cues=take.cues.map((c,i)=>i===selected?{...c,reaction}:c)
  commit({...take,cues},selected,false)
  say('对手的反应已调整，沿用原配音')
  await playShot()
}
$('pause').onchange=async()=>{
  try{
    commit(pauseBefore(take,selected,+$('pause').value),selected,false)
    say('停顿已调整，沿用原配音。后续镜头随时长顺移。')
    await playShot()
  }catch(e){say(e.message)}
}
async function editDirection(change){
  const shot=selected+1
  const director={result:'unknown',...take.cues[selected].director,...change}
  if(change.result!==undefined)delete director.warded
  const cues=take.cues.map((c,i)=>i===selected?{...c,director}:c)
  const {leap,down,side}=director
  const direction={shot,result:requestedResult(director),...(take.genre==='fantasy'?{leap,down,side}:{})}
  const directions=[...(take.directions??[])]
  const index=directions.findIndex(d=>d.shot===shot)
  if(index!==-1)directions[index]=direction
  else if(take.pins?.some(p=>p.shot===shot))directions.push(direction)
  const pin=pins.find(p=>p.shot===shot)
  if(pin&&pin.action===cues[selected].skill){pin.direction=direction;form()}
  const updated=resolveWards({...take,cues,directions})
  const follow=updated.cues.flatMap((c,i)=>i>selected&&c.director?.warded!==take.cues[i].director?.warded?
    ['第 '+(i+1)+' 镜'+(c.director.warded?'改为护阵格挡':'恢复命中')]:[])
  commit(updated,selected,false)
  const message=updated.cues[selected].director.warded?'已保留命中设定。护阵仍在，本镜演格挡。先击中护阵者即可恢复命中。':
    change.result?'已改为舞台预演，游戏中的实际结果由宿主判定。配音保持不变。':'已调整第 '+shot+' 镜动作，沿用原配音。击倒只在命中后生效。'
  say(follow.length?follow.join('，')+'。'+message:message)
  await playShot()
}
$('outcome').onchange=()=>editDirection({result:$('outcome').value,source:'stage'})
$('leap').onchange=()=>editDirection({leap:$('leap').checked})
$('down').onchange=()=>editDirection({down:$('down').checked})
$('attitude').onchange=async()=>{
  const attitude=$('attitude').value
  const cues=take.cues.map((c,i)=>i===selected?{...c,attitude}:c)
  $('preview').value=take.preview==='hero'?'hero':'human'
  commit({...take,cues,preview:$('preview').value},selected,false)
  say('表演已调整，保留原台词和配音')
  await playShot()
}
$('rate').onchange=()=>{if(source)play(frame,range)}
$('loop').onclick=()=>{loop=!loop;$('loop').classList.toggle('active',loop);if(take&&loop)playShot()}
$('play').onclick=()=>source?stop():loop?playShot():play(frame>=take.frames-1?0:frame)
async function job(url,body,index,credit){
  if(busy)return
  stop();audio()
  busy=new AbortController()
  const started=performance.now()
  const update=()=>say((url==='plan'?'正在编排分镜':url==='extend'?'正在续演':index===undefined?'整段创作和配音':'正在重拍第 '+(index+1)+' 镜')+' · '+Math.round((performance.now()-started)/1000)+' 秒')
  const timer=setInterval(update,1000);update()
  $('cancel').hidden=false
  const buttons=Array.from(document.querySelectorAll('button:not(#cancel),input,textarea,select'))
  const states=buttons.map(b=>b.disabled)
  buttons.forEach(b=>b.disabled=true)
  let result
  try{
    const r=await fetch('/api/'+url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,scriptReview:$('review').checked}),signal:busy.signal})
    result=await r.json()
    if(!r.ok)throw Error(result.error)
    if(url!=='plan')validate(result)
  }catch(err){say(busy.signal.aborted?'已取消，作品保留原样':err.message);return}
  finally{busy=null;clearInterval(timer);$('cancel').hidden=true;buttons.forEach((b,i)=>b.disabled=states[i])}
  if(url==='plan'){
    say('草稿已就绪，尚未配音')
    readDraft(body,result)
  }else if(url==='extend'){
    commit(result,index,false)
    $('next').value=''
    if(loop){loop=false;$('loop').classList.remove('active')}
    say('已接上新一段，前 '+index+' 镜保持原样')
    await play(result.cues[index].frame)
  }else if(index===undefined){
    Object.assign(result,credit,{images:body.images,notes:[...notes],premise:$('story').value,library,preview:$('preview').value})
    commit(result);say('全片已就绪 · '+(take.frames/30).toFixed(1)+' 秒')
    if(loop){loop=false;$('loop').classList.remove('active')}
    $('view').value='auto'
    if($('cache').checked)await movie(true)
    else await play()
  }else{
    // 只同步原先锁定的这一镜，保留用户尚未提交的其他排演草稿。
    const old=take.pins?.find(p=>p.shot===index+1)
    const updated=result.pins?.find(p=>p.shot===index+1)
    const draft=pins.find(p=>p.shot===index+1)
    if(old&&updated&&draft&&['actor','action','target','text','intent'].every(k=>draft[k]===old[k])){
      Object.assign(draft,updated)
      draft.direction=result.directions?.find(d=>d.shot===index+1)
      form()
    }
    pendingCatalog=undefined
    commit(result,index,false)
    say('只改了第 '+(index+1)+' 镜，其他镜头的配音已保留')
    await playShot()
  }
}
function generateScene(url){
  const genre=$('genre').value
  if(genre==='fantasy'){
    if(people.length<2||new Set(people.map(p=>p.team)).size!==2)return say('玄幻战斗需要两个阵营，双方各安排至少一人。')
    if(!currentSkills.length)return say('请通过「补充信息」导入至少一个技能。')
  }
  const directions=pins.filter(p=>p.direction&&currentSkills.includes(p.action)).map(({shot,direction})=>({...direction,shot}))
  return job(url,{genre,story:[$('story').value,...notes].join('\n'),cast:people,skills:currentSkills,skillSeconds:seconds,
    pins:pins.map(({direction,...pin})=>pin),images,reference,voice:$('voice').value,library,
    preview:$('preview').value,weather:$('weather').value,shotCount:+$('length').value,directions})
}
$('make').onclick=()=>generateScene('prepare')
$('draft').onclick=()=>generateScene('plan')
$('extend').onclick=()=>job('extend',{take,story:$('next').value,reference,shotCount:Math.min(40-take.cues.length,+$('length').value)},take.cues.length)
$('cancel').onclick=()=>busy?.abort()
$('export').onclick=()=>movie(false)
$('watch').onclick=()=>movie(true)
$('back').onclick=()=>$('theater').close()
$('theater').onclose=()=>{
  $('movie').pause()
  URL.revokeObjectURL($('movie').src)
  $('movie').removeAttribute('src')
}
let decoderReady=false
async function primeMovie(v){
  if(decoderReady||!v.getVideoPlaybackQuality||v.duration<5)return
  const cover=make('div','首次放映 · 正在准备播放器')
  cover.id='prime';cover.setAttribute('role','status')
  $('theater').append(cover)
  const muted=v.muted
  v.muted=true
  try{
    await v.play()
    const start=performance.now()
    let lastDrop=0,dropped=0
    // Measure on this video's real presentation surface. No sound is sent to
    // the player until the first visible frame of the complete take.
    while(performance.now()-start<6500&&v.currentTime<v.duration-.7&&$('theater').open){
      await new Promise(resolve=>setTimeout(resolve,150))
      const q=v.getVideoPlaybackQuality()
      if(q.droppedVideoFrames!==dropped){dropped=q.droppedVideoFrames;lastDrop=v.currentTime}
      if(v.currentTime>=3&&v.currentTime-lastDrop>1)break
    }
    if(!$('theater').open)return
    v.pause()
    const q=v.getVideoPlaybackQuality()
    v.dataset.preroll=JSON.stringify({seconds:v.currentTime,total:q.totalVideoFrames,dropped:q.droppedVideoFrames})
    // Reset the media pipeline, including decoder statistics, at frame zero.
    await new Promise(resolve=>{
      const done=()=>{clearTimeout(timer);v.removeEventListener('canplaythrough',done);resolve()}
      const timer=setTimeout(done,1800)
      v.addEventListener('canplaythrough',done)
      v.load()
    })
    // Allow the first decoded surface to settle after load() resets the
    // decoder. This delay is paid once, while the warm-up cover is visible.
    await new Promise(resolve=>setTimeout(resolve,800))
    decoderReady=true
  }catch{
    if($('theater').open)v.currentTime=0
  }finally{v.muted=muted;cover.remove()}
}
async function movie(watch,sample){
  if(busy)return
  stop()
  const buttons=[...document.querySelectorAll('button:not(#cancel),input,select,textarea')]
  const states=buttons.map(el=>el.disabled)
  busy=new AbortController()
  buttons.forEach(el=>el.disabled=true)
  $('cancel').hidden=false
  $('sub').hidden=true
  try{
    const view=$('view').value
    if(sample&&take.preview===(heroSample(sample)?'hero':'human')&&view==='auto'&&$('movie').canPlayType('video/mp4; codecs="avc1.4D401F"')){
      // Only bundled, unedited samples have a matching offline render.
      // Any edit calls show(), which discards this cache.
      const r=await fetch('/review/'+sample+'.mp4',{signal:busy.signal})
      if(r.ok)cached={view,data:await r.blob()}
    }
    if(cached?.view!==view){
      const {renderMovie}=await import('./export.mjs')
      const data=await renderMovie(take,draw,$('screen'),view,
        n=>say('正在缓存影片　'+n+' / '+take.frames+' 帧'),busy.signal)
      cached={view,data}
    }
    const blob=cached.data
    if(watch){
      say('已缓存 '+take.frames+' 帧，正在准备放映')
      const loaded=ready($('movie'),'canplaythrough')
      // Restore the editor before starting the media clock. A new WebGL draw
      // during playback competes with the decoder during the first frames.
      paint(frame)
      const movieUrl=URL.createObjectURL(blob)
      $('movie').src=movieUrl
      await loaded
      busy.signal.throwIfAborted()
      // Wait for pending WebGL commands and Chrome's initial texture upload
      // before handing the screen to the decoder.
      const gl=$('screen').getContext('webgl2')
      if(gl&&!gl.isContextLost()){
        const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
        gl.flush()
        const deadline=performance.now()+3500
        while(fence&&gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED&&performance.now()<deadline){
          await new Promise(resolve=>setTimeout(resolve,16))
        }
        if(fence)gl.deleteSync(fence)
      }
      busy.signal.throwIfAborted()
      $('theater').showModal()
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      if(!$('theater').open)return
      delete $('movie').dataset.preroll
      await primeMovie($('movie'))
      if(!$('theater').open)return
      say('已缓存 '+take.frames+' 帧，可以重复放映和导出')
      await $('movie').play().catch(()=>say('点击影片开始播放'))
      return
    }
    const link=make('a')
    link.href=URL.createObjectURL(blob)
    link.download='月桥-'+Date.now()+(blob.type==='video/mp4'?'.mp4':'.webm')
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000)
    say('影片已导出 · '+take.frames+' 帧，30 fps')
  }catch(e){say(busy.signal.aborted?'已取消缓存，保留可编辑作品':'影片缓存失败。可直接播放，或改用支持 WebCodecs 的 Chrome / Edge · '+e.message)}
  finally{
    if(!$('theater').open&&$('movie').hasAttribute('src'))$('theater').onclose()
    buttons.forEach((el,i)=>el.disabled=states[i]);busy=null
    $('cancel').hidden=true;$('sub').hidden=false;if(!$('theater').open)paint(frame)
  }
}
$('retake').onclick=()=>{
  const a=$('act').value,s=(pendingCatalog??take).skills?.includes(a)
  job('revise',{take:{...take,...pendingCatalog,reference},index:selected,camera:$('camera').value,instruction:$('change').value,beat:{
    actor:$('who').value,target:$('target').value,text:$('dialog').value,action:s?'skill':a,skill:s?a:''}},selected)
}
$('save').onclick=()=>{
  const a=make('a');a.download='月桥-'+Date.now()+'.npc.json'
  a.href=URL.createObjectURL(new Blob([JSON.stringify(take)],{type:'application/json'}))
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
function openTake(data){
  commit(data)
  say('作品已打开，可以播放或逐镜改戏')
}
$('open').onclick=()=>$('project').click()
$('project').onchange=async e=>{
  try{
    const file=e.target.files[0];e.target.value=''
    if(!file)return
    const data=JSON.parse(await file.text())
    if(data.cues)openTake(data)
    else{setForm(data);say('设定已载入，可以生成演出')}
  }catch(err){say(err.message)}
}
async function example(name){
  const r=await fetch('/examples/'+name+'.json')
  if(!r.ok)throw Error('无法载入示例 '+name)
  return r.json()
}
$('fill').onclick=async()=>{
  const key=$('preset').value
  try{
    const spec=key.startsWith('eclipse')?key:key.startsWith('ferry')?'ferry':heroSample(key)?'afterbell':key==='moon'?'moon':'key'
    setForm(await example($('preset').selectedOptions[0].dataset.take||spec))
    say(pins.length?'示例设定已填入。修改指定镜头，或放开分镜交给 AI。':'示例设定已填入。修改剧情和角色后由 AI 编排全场。')
  }catch(e){say(e.message)}
}
async function loadSample(){
  const option=$('preset').selectedOptions[0],key=option.value,neural=$('voice').options.length>1
  const source=option.dataset.take||(heroSample(key)?key+'.take':key==='friday'?'friday.take':key==='key'?'dinner.take':(neural?'moonlight.take':'letter.take'))
  const data=await example(source)
  commit({...data,preview:data.preview??(heroSample(key)?'hero':'human')})
  $('view').value='auto'
  say('样片 · '+option.text+'　可以改表演、台词或动作')
  return key==='moon'||option.dataset.take?null:source.split('.')[0]
}
$('sample').onclick=async()=>{
  await audio()
  let sample
  try{sample=await loadSample()}catch(e){say(e.message);return}
  if($('cache').checked)await movie(true,sample)
  else await play()
}
function blank(){
  const {skills,skillSeconds,library}=cover
  const cast=['角色一','角色二','角色三','角色四'].map((name,i)=>dress({id:'abcd'[i],name,team:teams[i%2][0]},i))
  setForm({genre:'fantasy',preview:'hero',shotCount:12,cast,skills,skillSeconds,library})
}
$('blank').onclick=()=>{
  blank()
  say('已清空设定。写下新剧情后生成全场。'+(take?'现有成片仍可保存。':''))
  $('story').focus()
}
$('blank').disabled=$('fill').disabled=true
$('draft').disabled=$('make').disabled=$('sample').disabled=$('open').disabled=true
try{
  const [status,reel]=await Promise.all([fetch('/api/status').then(r=>r.json()),example('eclipse.take')])
  if(status.eclipseAI===false)$('preset').querySelector('option[value="eclipse-ai"]')?.remove()
  cover=reel
  const clash=cover.cues[1]
  coverFrame=clash.frame+Math.ceil(clash.director.arrival*cover.fps)+2
  blank()
  $('blank').disabled=$('fill').disabled=false
  $('local').textContent=status.remote?'外部模型服务':'本机生成'
  if(status.neural)$('voice').append(new Option('Qwen3-TTS · 较慢','qwen',true,true))
  draw=await film($('screen'))
  draw(cover,coverFrame)
  $('draft').disabled=$('make').disabled=$('sample').disabled=$('open').disabled=false
  if(window.__directorStudio===true){
    const {connectDirector}=await import('./directorEditor.mjs')
    connectDirector({state:()=>({take,busy,selected,pendingCatalog}),install:openTake,loadSample,say})
  }
  say('空白工程 · 写下剧情生成全场，或点「看成片」播放《破阵》。')
}catch(e){say('启动失败 · '+e.message);console.error(e)}
