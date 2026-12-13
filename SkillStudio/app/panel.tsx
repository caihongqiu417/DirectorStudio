import {useRef,useState} from 'react'
import {ChevronDown,ChevronRight,LockKeyhole,LockKeyholeOpen,Plus,Trash2,PenTool,ArrowRightLeft} from 'lucide-react'
import {groups,fields,byPart,actorAt,type Character,type Part,type Field,type Project,type Changes} from '../sdk/document.js'
import {patternDefaults} from '../sdk/document.js'
import type {Skill,Form} from '../sdk/model.js'
import {formLibrary,createForm} from '../vfx/generator.js'
import {actorChoices} from '../motion/index.js'
import {importClip,motionIn} from './attachments.js'
import {generateMotion} from '../motion/service/index.js'

function NumberField({label,limits,value,onChange}:{label:string;limits:[number,number,number,string];value:number;onChange:(n:number)=>void}){
  const [min,max,step,unit]=limits
  return <label className="numberField"><span>{label}<output>{+value.toFixed(3)} {unit}</output></span>
    <input aria-label={label} type="range" value={value} min={min} max={max} step={step} onChange={e=>onChange(+e.target.value)}/></label>
}
const customRanges={
  count:['每层数量',1,12,1,'片'],layers:['层数',1,4,1,'层'],width:['宽长比',.05,.6,.005,''],
  curve:['弯曲',-1,1,.01,''],sweep:['后掠',-1,1,.01,''],spin:['自转',-6,6,.01,'弧度/秒'],flutter:['振动',0,6,.01,'次/秒']
} as const
function FormEditor({value,change}:{value:Form;change:(form:Form)=>void}){
  const pick=(k:keyof Form,label:string,values:Record<string,string>)=>
    <label className="selectField">{label}<select value={value[k]} onChange={e=>change({...value,[k]:e.target.value})}>
    {Object.entries(values).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
  return <>
    <label className="selectField">造型库<select value={formLibrary.findIndex(item=>Object.keys(value).every(key=>value[key as keyof Form]===item.form[key as keyof Form]))}
      onChange={e=>change(formLibrary[+e.target.value].form)}>
      <option disabled value="-1">我的造型</option>
      {formLibrary.map(({name},i)=><option key={name} value={i}>{name}</option>)}</select></label>
    {pick('symmetry','排列',{pair:'镜像',radial:'放射',spiral:'螺旋'})}
    {pick('blade','单片形状',{feather:'羽片',petal:'花瓣',plate:'甲片',spike:'尖晶'})}
    {pick('core','核心',{sphere:'球面',facet:'切面',empty:'镂空'})}
    {(Object.keys(customRanges) as (keyof typeof customRanges)[]).map(k=>{
      const [label,min,max,step,unit]=customRanges[k]
      return <NumberField key={k} label={label} limits={[min,max,step,unit]} value={value[k]} onChange={v=>change({...value,[k]:v})}/>
    })}
  </>
}
function MotionEditor({s,p,edit,propose}:{s:Skill;p:Project;edit:(patch:Changes)=>void;propose:(p:Project)=>void}){
  const [error,report]=useState('')
  const [prompt,write]=useState(''),[duration,span]=useState(2),[busy,work]=useState(false),[seed,vary]=useState(1)
  const [mode,select]=useState<'auto'|'model'|'library'>('auto')
  const revision=useRef(p);revision.current=p
  const a=s.animation,clips=motionIn(p,a?.source)?.clips??[]
  const clip=a?clips[a.index]:undefined
  async function attach(file:File,info=''){
    try{
      const {attachment:f,pack}=await importClip(file)
      if(revision.current!==p)throw Error('你刚才改过技能，请重新选择动作')
      const index=pack.clips.findIndex(c=>c.duration>.01)
      if(index<0)throw Error('文件不含有效动画')
      const animation={source:f.id,index,start:0,end:pack.clips[index].duration,speed:1}
      const skills=p.skills.map(k=>k.id===s.id?{...k,animation}:k)
      const motions=[...(p.motions??[]).filter(x=>x.id!==f.id&&skills.some(k=>k.animation?.source===x.id)),f]
      propose({...p,motions,skills});report(info)
    }catch(e){report(String(e))}
  }
  async function design(){
    work(true)
    try{
      const result=await generateMotion({text:prompt,mode:mode==='auto'&&seed>1?'model':mode,hand:s.hand,duration,seed})
      if(revision.current!==p)throw Error('你刚才改过技能，保留当前版本')
      await attach(new File([result.data],result.filename),result.source+' · '+result.prompt)
      vary(seed+1)
    }catch(e){report(String(e))}
    finally{work(false)}
  }
  return <>
    <label className="inputField">设计一个动作
      <input type="text" aria-label="动作描述" placeholder="例如，双手向前推" value={prompt} onChange={e=>write(e.target.value)}/></label>
    {prompt&&<>
      <label className="selectField">动作来源<select value={mode} onChange={e=>select(e.target.value as typeof mode)}>
        <option value="auto">先查库再生成</option><option value="model">新生成</option><option value="library">只用素材库</option></select></label>
      <NumberField label="动作长度" value={duration} limits={[.5,10,.1,'秒']} onChange={span}/>
      <button className="primary" disabled={busy} onClick={design}>{busy?'正在制作动作…':seed===1?'制作动作':'再做一版'}</button>
    </>}
    <label className="inputField">导入人形动作 · GLB / BVH
      <input type="file" aria-label="导入人形动作" accept=".glb,.bvh" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void attach(f)}}/></label>
    {error&&<small role="status">{error}</small>}
    {a&&clip&&<>
      <label className="inputField">动作片段<select aria-label="动作片段" value={a.index} onChange={e=>{
        const index=Number(e.target.value)
        edit({animation:{...a,index,start:0,end:clips[index].duration}})
      }}>{clips.map((v,i)=><option key={i} value={i}>{v.name}</option>)}</select></label>
      <NumberField label="从原片" limits={[0,Math.max(0,a.end-.01),.01,'秒']} value={a.start} onChange={start=>edit({animation:{...a,start}})}/>
      <NumberField label="到原片" limits={[Math.min(clip.duration,a.start+.01),clip.duration,.01,'秒']} value={a.end} onChange={end=>edit({animation:{...a,end}})}/>
      <NumberField label="动作速度" limits={[.25,3,.05,'倍']} value={a.speed} onChange={speed=>edit({animation:{...a,speed}})}/>
      <small>表演 {((a.end-a.start)/a.speed).toFixed(2)} 秒{(a.end-a.start)/a.speed<s.release+(s.count-1)*s.interval?' · 末次释放在动作结束后，请检查出手时间':''}</small>
      <button onClick={()=>edit({animation:undefined})}>恢复内置表演</button>
    </>}
  </>
}
export function Inspector({s,p,part,edit,propose,draw,toggleDraw,cameraTools}:{s:Skill;p:Project;part:Part;edit:(patch:Changes)=>void;propose:(p:Project)=>void;draw:boolean;toggleDraw:()=>void;cameraTools:React.ReactNode}){
  const [more,expand]=useState(false)
  const locked=p.locks.some(x=>x.id===s.id&&x.part===part)
  const all=byPart(part),first=all.slice(0,4),rest=all.slice(4)
  const phase=part==='action'?'charge':part==='trail'?'trail':part==='impact'?'impact':null
  const tone=phase?s.look?.[phase]:undefined
  const toneLabel=phase==='charge'?'蓄力色':phase==='trail'?'拖尾色':'绽放色'
  const changeLock=()=>propose({...p,locks:locked?p.locks.filter(l=>l.id!==s.id||l.part!==part):[...p.locks,{id:s.id,part}]})
  function field(k:Field){
    const {limits,label,options,type}=fields[k],v=s[k]
    const set=(value:unknown)=>edit(k==='shape'&&value==='custom'?{shape:'custom',form:s.form??formLibrary[0].form}:{[k]:value})
    if(limits)return <NumberField key={k} label={label} limits={limits} value={Number(v)} onChange={set}/>
    if(options)return <label className="selectField" key={k}>{label}<select aria-label={label} value={String(v)} onChange={e=>set(e.target.value)}>
      {Object.entries(options).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    if(type==='boolean')return <label className="selectField" key={k}>{label}<input type="checkbox" checked={!!v} onChange={e=>set(e.target.checked)}/></label>
    if(type==='color')return <label className="selectField" key={k}>{label}<span className="colorPicker">{v}<input type="color" value={String(v)} aria-label={label} onChange={e=>set(e.target.value)}/></span></label>
    return <label className="inputField" key={k+String(v)}>{label}<input type="text" defaultValue={String(v)} maxLength={42} placeholder={k==='name'?'给技能起个名字':'不同技能可填写同一个名字'}
      onBlur={e=>{const t=e.target.value.trim();if(k==='name'&&!t)e.target.value=String(v);else if(t!==v)set(t)}}
      onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label>
  }
  return <>
    <div className="row split"><h2>{groups[part]}</h2><button className="quiet" onClick={changeLock} aria-label={locked?'解锁':'锁定'}>{locked?<LockKeyhole/>:<LockKeyholeOpen/>}{locked?'已锁定':'锁定'}</button></div>
    <fieldset disabled={locked} className="fields">
      {part==='action'&&<label className="selectField">手持<select aria-label="手持" value={s.prop??'none'} onChange={e=>edit({prop:e.target.value as Skill['prop']})}>
        <option value="none">空手</option><option value="staff">月杖</option><option value="fan">羽扇</option><option value="blade">幻光刃</option>
      </select></label>}
      {part==='trail'&&<label className="selectField">展开方式<select aria-label="展开方式" value={s.pattern??'flight'} onChange={e=>edit(patternDefaults(s,e.target.value as NonNullable<Skill['pattern']>))}>
        <option value="flight">向外飞行</option><option value="sweep">近身光弧</option><option value="field">脚下法阵</option>
      </select></label>}
      {first.map(field)}
      {part==='impact'&&<label className="selectField">绽放形态<select aria-label="绽放形态" value={s.look?.burst??'bloom'}
        onChange={e=>edit({look:{...s.look,burst:e.target.value as NonNullable<Skill['look']>['burst']}})}>
        <option value="bloom">花开</option><option value="wave">涟漪</option><option value="spiral">旋涡</option><option value="shards">碎晶</option>
      </select></label>}
      {phase&&<div className="row split">
        <label className="selectField">{toneLabel}<span className="colorPicker">{tone??'跟随主色'}
          <input aria-label={toneLabel} type="color" value={tone??s.color} onChange={e=>edit({look:{...s.look,[phase]:e.target.value}})}/></span></label>
        {tone&&<button className="quiet" onClick={()=>edit({look:{...s.look,[phase]:undefined}})}>跟随主色</button>}
      </div>}
      {part==='casting'&&p.graph&&<small>联动由技能蓝图的连线控制</small>}
      {part==='casting'&&!p.graph&&<>
        <label className="selectField">下一招<select aria-label="下一招" value={s.link?.next??''} onChange={e=>edit({link:e.target.value?{when:'contact',wait:0,passive:false,...s.link,next:e.target.value}:undefined})}>
          <option value="">单独释放</option>
          {p.skills.filter(q=>q!==s).map(q=><option key={q.id} value={q.id}>{q.name}</option>)}
        </select></label>
        {p.skills.length===1&&<small>再创作一招，即可编排连招。</small>}
        {s.link&&<>
          <label className="selectField">接招条件<select value={s.link.when} onChange={e=>edit({link:{...s.link!,when:e.target.value as NonNullable<Skill['link']>['when']}})}>
            <option value="contact">命中角色</option><option value="active">状态生效</option><option value="finish">完成收势</option>
            <option value="miss">落空</option><option value="release">发出时</option></select></label>
          <NumberField label="延迟" limits={[0,15,.05,'秒']} value={s.link.wait} onChange={wait=>edit({link:{...s.link!,wait}})}/>
          <label className="selectField">被动触发，不打断动作<input type="checkbox" checked={s.link.passive} onChange={e=>edit({link:{...s.link!,passive:e.target.checked}})}/></label>
        </>}
      </>}
      {part==='action'&&<MotionEditor s={s} p={p} edit={edit} propose={propose}/>}
      {part==='stage'&&cameraTools}
      {part==='body'&&s.shape==='custom'&&<FormEditor value={s.form??createForm()} change={form=>edit({form})}/>}
      {part==='trail'&&<button aria-pressed={draw} onClick={toggleDraw}><PenTool/>{draw?'完成画线':'在画面中调弧线'}</button>}
      {!!rest.length&&<button className="more" aria-expanded={more} onClick={()=>expand(!more)}>{more?<ChevronDown/>:<ChevronRight/>}更多参数 · {rest.length}</button>}
      {more&&rest.map(field)}
    </fieldset>
  </>
}
export function CastPanel({p,id,pick,propose}:{p:Project;id:number;pick:(n:number)=>void;propose:(p:Project)=>void}){
  const current=p.actors.find(a=>a.id===id)??p.actors[0]
  const caster=p.actors[0]
  const change=(patch:Partial<Character>)=>propose({...p,actors:p.actors.map(a=>a===current?{...a,...patch}:a)})
  const add=()=>{
    const n=Math.max(...p.actors.map(a=>a.id))+1
    const angle=p.actors.length*2.4
    const r=2.1+Math.sqrt(p.actors.length)*.48
    const added=actorAt(n,actorChoices[(n-1)%actorChoices.length].id,1-caster.team,Math.cos(angle)*r,Math.sin(angle)*r)
    propose({...p,actors:[...p.actors,added]});pick(n)
  }
  return <>
    <div className="row split"><h2>试验场</h2><button className="quiet" disabled={p.actors.length>=64} onClick={add}><Plus/>加角色</button></div>
    <div className="roster">{p.actors.map((a,i)=><button key={a.id} aria-pressed={a.id===current.id} onClick={()=>pick(a.id)}>
      <i className={a.team===caster.team?'friend':'enemy'}/>{!i?'施法者':(a.team===caster.team?'队友 ':'对手 ')+a.id}</button>)}</div>
    <div className="fields">
      <label className="selectField">外形<select aria-label="外形" value={current.rig} onChange={e=>change({rig:e.target.value})}>{actorChoices.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
      {current!==caster&&<>
        <label className="selectField">阵营<select aria-label="阵营" value={current.team} onChange={e=>change({team:+e.target.value})}>
          <option value={caster.team}>友方</option><option value={1-caster.team}>对手</option></select></label>
        <label className="selectField">免疫状态<input type="checkbox" checked={current.immune} onChange={e=>change({immune:e.target.checked})}/></label>
        <NumberField label="横移速度" limits={[-1,1,.1,'米/秒']} value={current.velocity.z} onChange={z=>change({velocity:{x:0,y:0,z}})}/>
        <button onClick={()=>propose({...p,actors:[{...current,velocity:{x:0,y:0,z:0}},...p.actors.filter(a=>a!==current)]})}><ArrowRightLeft/>改为施法者</button>
        <button className="quiet" onClick={()=>{propose({...p,actors:p.actors.filter(a=>a!==current)});pick(caster.id)}}><Trash2/>移出场景</button>
      </>}
      <label className="selectField">环境<select aria-label="环境" value={p.scene} onChange={e=>propose({...p,scene:e.target.value as Project['scene']})}>
        <option value="court">云上庭院</option><option value="dusk">暮色悬庭</option><option value="mist">晨雾悬庭</option><option value="grove">林间空地</option></select></label>
      <label className="selectField">作品帧率<select aria-label="作品帧率" value={p.fps} onChange={e=>propose({...p,fps:+e.target.value as Project['fps']})}>
        {[24,30,60].map(v=><option key={v} value={v}>{v} 帧 / 秒</option>)}</select></label>
    </div>
  </>
}
