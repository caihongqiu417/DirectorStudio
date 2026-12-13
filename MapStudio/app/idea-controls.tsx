import {ArrowLeft,ArrowRight,ArrowUp,Plus,X} from 'lucide-react'
import {Btn,type Props} from './ui.js'
import './idea-controls.css'

export function Clarify({w}:Props){
  const q=w.ideas.prompt
  if(!q)return null
  return <div className="clarify" role="status">
    <div><small>{q.request}</small>
      {q.turn.answer!=='selection'&&q.turn.ambiguities[0]&&<span>{q.turn.ambiguities[0]} </span>}
      {q.turn.question}
    </div>
    <Btn label="结束提问" icon={X} onClick={()=>{w.ideas.prompt=undefined;w.changed()}}/>
  </div>
}

export function IdeaControls({w}:Props){
  const ideas=w.ideas,active=ideas.active,option=ideas.current
  if(!active||!option||w.compare)return null
  const reason=option.origin?.turn.assumptions??[]
  const item=w.site?.byId.get(ideas.focus??'')
  const details=[...reason,...option.details]
  return <div className="ideas">
    {(active.options.length>1||active.parent||ideas.forward||ideas.canVary)&&<div className="alternatives">
      {active.parent&&<Btn icon={ArrowLeft} label="回到上一轮" onClick={()=>w.changeOption()}>上一步</Btn>}
      {ideas.forward&&<Btn icon={ArrowRight} label="返回下一轮" onClick={()=>w.changeOption('forward')}>下一步</Btn>}
      {(active.options.length>1||ideas.canVary)&&active.options.map((o,i)=>
        <button key={i} type="button" aria-label={'第 '+(i+1)+' 种 · '+o.label} aria-pressed={i===active.index}
          onClick={()=>i!==active.index&&w.changeOption(i)} title={o.label}>
          <b>{i+1}</b><span>{o.label}</span>
        </button>)}
      {ideas.canVary&&<Btn label="再来一种" icon={Plus} onClick={w.tryAnother}>再来一种</Btn>}
    </div>}
    {option.facts&&<div className="ideaStats">{option.facts.join('　')}</div>}
    {details.length>0&&<details className="notes"><summary>这次怎样安排</summary>
      {details.map((value,i)=><p key={i}>{value}</p>)}</details>}
    <Clarify w={w}/>
    {option.origin&&w.lens!=='walk'&&<div className="continueIdea">
      {item&&<Btn label="清除追改对象" icon={X} onClick={()=>w.hit(null,false)}>{item.name}</Btn>}
      <input aria-label="继续修改预览" value={ideas.text}
        onChange={e=>{ideas.text=e.target.value;w.changed()}}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();w.imagine()}}}
        placeholder={item?'想怎么改这件？':'还想怎么改？也可以点一件再说…'}/>
      <Btn icon={ArrowUp} label="继续预览" disabled={!ideas.text.trim()&&!w.canAnswer} onClick={w.imagine}>再试试</Btn>
    </div>}
  </div>
}
