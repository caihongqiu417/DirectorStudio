const weatherLabels={auto:'随地图',clear:'晴天',wind:'大风',rain:'雨天',snow:'雪天',fog:'雾天'}
const groundLabels={grass:'草地',snow:'积雪',mud:'泥地',ice:'冰面',sand:'沙地',soil:'土路',stone:'石地'}
const surfaces={any:'任意地表',...groundLabels,wood:'木板',water:'水面'}
const triggers={step:'迈步',land:'落地',sprint:'冲刺',cast:'施放技能',hit:'技能命中',enter:'踏入地表'}
const effects={gust:'阵风',snow:'积雪',ice:'结冰',wet:'湿润',dry:'干燥',dust:'扬尘',wave:'涟漪',leaves:'落叶',melt:'融化'}
const paths={
  air:'M3 8h11a3 3 0 1 0-3-3M4 12h15a2.5 2.5 0 1 0-2.5-2.5M3 16h9a3 3 0 1 1-3 3',
  auto:'M2 6l6-3 8 3 6-3v15l-6 3-8-3-6 3zM8 3v15M16 6v15',
  clear:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
  rain:'M6 14a4 4 0 0 1-.2-8 6.5 6.5 0 0 1 12.4 1.8A3.2 3.2 0 0 1 19 14M9 13l-2 5M14 13l-3 8M18 16l-2 5',
  snow:'M12 2v20M9 4l3 3 3-3M9 20l3-3 3 3M3.4 7l17.2 10M3.8 11l4-1.5L7 5M17 19l-.8-4.5 4-1.5M3.4 17L20.6 7M7 19l.8-4.5-4-1.5M20.2 11l-4-1.5L17 5',
  fog:'M6 5h8M2 10h12M18 10h4M4 15h3M11 15h10M7 20h10',
  pin:'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 0 1 14 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  play:'M7 4l13 8-13 8z',x:'M6 6l12 12M6 18L18 6',add:'M5 12h14M12 5v14',
  trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  down:'M6 9l6 6 6-6'
}
const icon=key=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[key]+'"/></svg>'
const options=(select,items,value)=>{
  for(const [key,text] of items)select.append(new Option(text,key))
  select.value=value
}
const allowSkill=when=>when==='cast'||when==='hit'
const maxRules=12

// A draft is local to this opening. The host owns both the saved project and any live preview.
export function createPanel({skills=[],read,preview,place,leave}){
  const dialog=document.createElement('dialog')
  dialog.id='interactionPanel'
  dialog.lang='zh-CN'
  dialog.setAttribute('aria-labelledby','interactionTitle')
  dialog.innerHTML=`
    <div class="ip-top">
      ${icon('air')}<h2 id="interactionTitle">环境交互</h2>
      <span class="ip-status">试玩暂停</span>
      <button type="button" class="ip-close" aria-label="关闭面板" title="关闭面板　Esc">${icon('x')}</button>
    </div>
    <div class="ip-tabs" role="tablist" aria-label="编辑环境">
      <button id="ipSceneTab" role="tab" aria-controls="ipScene">场景设置</button>
      <button id="ipRulesTab" role="tab" aria-controls="ipRules">条件规则 <span class="ip-count"></span></button>
    </div>
    <div class="ip-scroll">
      <div role="tabpanel" id="ipScene" aria-labelledby="ipSceneTab">
        <div class="ip-part">
          <h3>天气</h3>
          <div class="ip-weather" role="group" aria-label="天气"></div>
          <label class="ip-range"><span>风速</span><input name="speed" type="range" min="0" max="20" step="0.1"><output></output></label>
          <label class="ip-range"><span>风向</span><input name="angle" type="range" min="0" max="360" step="1"><output></output></label>
          <label class="ip-range"><span>交互音量</span><input name="volume" type="range" min="0" max="1" step="0.01"><output></output></label>
        </div>
        <div class="ip-part">
          <label class="ip-row"><strong>地面试验</strong><select name="surface"></select></label>
          <p class="ip-muted">选择地表材质，试走时对比脚感和环境反馈。</p>
          <label class="ip-row"><strong>人物姿态响应</strong><input type="checkbox" name="procedural"></label>
          <p class="ip-muted">让人物随坡度、移动和外力调整动作。</p>
        </div>
        <div class="ip-part">
          <div class="ip-row"><h3>出生点</h3><span id="ipSpawn" class="ip-muted"></span></div>
          <div class="ip-buttons">
            <button id="ipHere">${icon('pin')}使用当前位置</button>
            <button id="ipDefault">恢复默认</button>
          </div>
        </div>
      </div>
      <div role="tabpanel" id="ipRules" aria-labelledby="ipRulesTab" hidden>
        <div class="ip-row ip-rule-bar">
          <p class="ip-muted">满足条件时触发环境响应</p>
          <button id="ipAdd">${icon('add')}添加规则</button>
        </div>
        <div id="ipList"></div>
        <p hidden class="ip-empty">还没有规则。可以试试在草地上冲刺时卷起落叶。</p>
      </div>
    </div>
    <div class="ip-footer">
      <div hidden class="ip-error" role="alert"></div>
      <div class="ip-row">
        <p class="ip-muted">试走后可采用或放弃</p>
        <button class="ip-primary" id="interactionPreview">${icon('play')}预览试走</button>
      </div>
    </div>`
  document.body.append(dialog)
  const $=s=>dialog.querySelector(s)
  const tabs=[...dialog.querySelectorAll('[role="tab"]')]
  const list=$('#ipList'),error=$('.ip-error'),add=$('#ipAdd')
  const surface=$('[name=surface]')
  const ranges={speed:n=>n.toFixed(1)+' m/s',angle:n=>n+'°',volume:n=>Math.round(n*100)+'%'}
  let draft,disposed=false
  function message(text=''){
    error.textContent=text
    error.hidden=!text
  }
  function activate(tab){
    for(const t of tabs){
      t.setAttribute('aria-selected',t===tab)
      t.tabIndex=t===tab?0:-1
      $('#'+t.getAttribute('aria-controls')).hidden=t!==tab
    }
    $('.ip-scroll').scrollTop=0
  }
  for(const tab of tabs){
    tab.onclick=()=>activate(tab)
    tab.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
      e.preventDefault()
      const next=e.key==='Home'?tabs[0]:e.key==='End'?tabs[1]:tabs.find(t=>t!==tab)
      activate(next)
      next.focus()
    }
  }
  function weather(key){
    draft.weather=key
    for(const b of $('.ip-weather').children)b.setAttribute('aria-pressed',b.dataset.weather===key)
  }
  for(const [key,label] of Object.entries(weatherLabels)){
    const b=document.createElement('button')
    b.dataset.weather=key
    b.innerHTML=icon(key==='wind'?'air':key)+label
    b.onclick=()=>weather(key)
    $('.ip-weather').append(b)
  }
  options(surface,Object.entries({auto:'随地图',...groundLabels}),'auto')
  surface.onchange=()=>draft.surface=surface.value
  function spawn(p){
    draft.spawn=p?structuredClone(p):null
    $('#ipSpawn').textContent=p?'X '+p.x.toFixed(2)+'　Z '+p.z.toFixed(2):'地图默认'
    $('#ipDefault').disabled=!p
  }
  $('#ipHere').onclick=()=>{
    try{
      const p=place()
      if(!p||![p.x,p.z,p.yaw].every(Number.isFinite))throw Error('当前站位不可用，请换个位置。')
      spawn(p)
      message()
    }catch(e){message(e.message)}
  }
  $('#ipDefault').onclick=()=>spawn(null)
  function ruleEditor(rule,index){
    const box=document.createElement('details')
    box.className='ip-rule'
    box.innerHTML=`
      <summary><span>${String(index+1).padStart(2,'0')}</span><strong></strong>${icon('down')}</summary>
      <div class="ip-fields">
        <label>事件<select name="when"></select></label>
        <label>地表<select name="on"></select></label>
        <label>指定技能<select name="skillId"></select></label>
        <label>响应<select name="effect"></select></label>
      </div>
      <div class="ip-fields ip-three">
        <label>半径（米）<input type="number" name="radius" required min="0.3" max="12" step="any"></label>
        <label>持续（秒）<input type="number" name="duration" required min="0.25" max="30" step="any"></label>
        <label>强度<input type="number" name="strength" required min="0.1" max="3" step="any"></label>
      </div>
      <div class="ip-rule-actions"><button>${icon('trash')}删除规则</button></div>`
    const field=name=>box.querySelector('[name='+name+']')
    const skill=field('skillId')
    const choices=[['','任意技能'],...skills.map(s=>[s.id,s.name||s.id])]
    if(rule.skillId&&!choices.some(([id])=>id===rule.skillId))choices.push([rule.skillId,'原技能已移除'])
    options(skill,choices,rule.skillId||'')
    function summary(){
      skill.disabled=!allowSkill(rule.when)
      if(skill.disabled)rule.skillId=skill.value=''
      skill.title=skill.selectedOptions[0]?.textContent||''
      const who=rule.skillId?' · '+skill.title:''
      const text=surfaces[rule.on]+' · '+triggers[rule.when]+who+'　→　'+effects[rule.effect]
      const title=box.querySelector('summary strong')
      title.textContent=text
      title.title=text
    }
    for(const [name,values] of Object.entries({when:triggers,on:surfaces,effect:effects})){
      options(field(name),Object.entries(values),rule[name])
    }
    for(const select of box.querySelectorAll('select'))select.onchange=()=>{
      rule[select.name]=select.value
      summary()
    }
    summary()
    for(const input of box.querySelectorAll('input')){
      input.value=Number.isFinite(rule[input.name])?rule[input.name]:''
      input.title=input.min+' – '+input.max
      input.oninput=()=>rule[input.name]=input.valueAsNumber
    }
    box.querySelector('button').onclick=()=>{
      draft.rules.splice(index,1)
      renderRules(Math.min(index,draft.rules.length-1))
      const next=list.children[index]?.querySelector('summary')??add
      next.focus()
      message()
    }
    return box
  }
  function renderRules(expanded=0){
    const n=draft.rules.length
    $('.ip-count').textContent=n+' / '+maxRules
    $('.ip-empty').hidden=n!==0
    add.disabled=n>=maxRules
    add.title='最多 '+maxRules+' 条'
    list.replaceChildren(...draft.rules.map(ruleEditor))
    if(list.children[expanded])list.children[expanded].open=true
  }
  add.onclick=()=>{
    if(draft.rules.length>=maxRules)return
    draft.rules.push({when:'sprint',on:'grass',effect:'leaves',radius:2,strength:1,duration:2,skillId:''})
    renderRules(draft.rules.length-1)
    const last=list.lastElementChild
    last.querySelector('summary').focus({preventScroll:true})
    last.scrollIntoView({block:'nearest'})
  }
  $('#interactionPreview').onclick=()=>{
    const bad=list.querySelector('input:invalid')
    if(bad){
      activate(tabs[1])
      bad.closest('details').open=true
      bad.focus()
      bad.reportValidity()
      return
    }
    try{
      preview(structuredClone(draft))
    }catch(e){
      message(e.message||'无法预览，请检查输入。')
      return
    }
    close()
  }
  dialog.addEventListener('keydown',e=>{
    e.stopPropagation()
    if(e.key==='F5')e.preventDefault()
    if(e.isComposing||e.metaKey||e.altKey||e.ctrlKey)return
    if(e.key==='Escape'||e.code==='KeyG'){
      e.preventDefault()
      if(!e.repeat)close()
    }
  })
  dialog.addEventListener('cancel',e=>{e.preventDefault();close()})
  $('.ip-close').onclick=close
  function open(){
    if(disposed||dialog.open)return
    draft=structuredClone(read())
    message()
    weather(draft.weather)
    surface.value=draft.surface
    const procedural=$('[name=procedural]')
    procedural.checked=draft.procedural!==false
    procedural.onchange=()=>{draft.procedural=procedural.checked}
    for(const [key,format] of Object.entries(ranges)){
      const input=$('[name='+key+']')
      input.setAttribute('aria-label',input.previousElementSibling.textContent)
      const display=()=>{
        input.nextElementSibling.textContent=format(input.valueAsNumber)
        input.setAttribute('aria-valuetext',input.nextElementSibling.textContent)
      }
      input.value=draft[key]
      input.oninput=()=>{
        draft[key]=input.valueAsNumber
        display()
      }
      display()
    }
    spawn(draft.spawn)
    renderRules()
    activate(tabs[0])
    dialog.showModal()
    dialog.focus({preventScroll:true})
    $('.ip-scroll').scrollTop=0
  }
  function close(){
    if(!dialog.open)return
    dialog.close()
    draft=null
    leave()
  }
  function dispose(){
    if(disposed)return
    disposed=true
    if(dialog.open)dialog.close()
    dialog.remove()
    draft=null
  }
  return {open,close,dispose}
}
