import {ArrowLeft,Box,Check,ChevronLeft,ChevronRight,Dices,Minus,Plus,RefreshCw,Sparkles,X} from 'lucide-react'
import {useState} from 'react'
import {type PatternPiece,type PatternFacing} from '../sdk/index.js'
import {pieceLabel} from './pattern-draft.js'
import {Btn,Thumbnail,type Props} from './ui.js'
import {shapes} from './build-bar.js'
import './pattern-panel.css'

function Palette({w}:Props){
  const d=w.pattern!,slot=d.slot!
  const [page,show]=useState(0)
  const {visible,more}=d.palette(shapes,page)
  return <>
    <div className="patternLine">
      {d.token&&<Btn label="收起选物" icon={ArrowLeft} onClick={()=>{d.slot=undefined;w.changed()}}/>}
      <input aria-label="找要摆的东西" placeholder={slot?'挑一种一起摆…':'找形状、花草、家具…'} value={d.query}
        onChange={e=>{d.query=e.target.value;show(0);w.changed()}}/>
      <Btn label="上一页物件" icon={ChevronLeft} disabled={!page} onClick={()=>show(page-1)}/>
      <Btn label="下一页物件" icon={ChevronRight} disabled={!more} onClick={()=>show(page+1)}/>
    </div>
    <div className="patternShelf">
      {visible.map(({p,label,caption,title},i)=>
        <button key={i} type="button" aria-label={label} title={title}
          onClick={()=>w.changePattern(d.next(p))}>
          <Piece w={w} piece={p}/><span>{caption}</span>
        </button>)}
      {!visible.length&&<small>没找到，换个词试试</small>}
    </div>
  </>
}
function Piece({w,piece}:Props&{piece:PatternPiece}){
  const b=piece.body
  return b.kind==='prop'?<Thumbnail w={w} id={b.asset} variant={b.variant}/>:<Box size={22}/>
}
function Ask({w}:Props){
  const d=w.pattern!
  return <form className="patternLine" onSubmit={e=>{
    e.preventDefault()
    if(d.text.trim())w.changePattern('ask')
  }}>
    <input aria-label="说说怎么摆" placeholder={d.plan?'比如，改成八件，朝左…':d.closed?'围一圈，椅子朝里面…':'比如，两种树隔着摆，一共六棵…'}
      value={d.text} onChange={e=>{d.text=e.target.value;w.changed()}}/>
    <button type="submit" className="btn primary" aria-label="按想法试摆" disabled={!d.text.trim()}>
      <Sparkles size={15}/>试试看</button>
  </form>
}
function Amount({w}:Props){
  const d=w.pattern!,{count}=d.input
  const num=d.amount??String(count)
  const step=(by:number)=>w.changePattern({count:count+by})
  return <form onSubmit={e=>{e.preventDefault();if(d.countAllowed&&d.pendingCount)w.changePattern({count:+num})}} className="amount">
    {d.pendingCount?<Btn label="恢复原数量" icon={X} onClick={()=>{d.amount=undefined;w.changed()}}/>:
      <Btn label="少一件" icon={Minus} disabled={count<=d.min} onClick={()=>step(-1)}/>}
    <input aria-label="一共摆几件" type="number" min={d.min} max={128} step="1" value={num}
      onChange={e=>{d.amount=e.target.value;w.changed()}}/>
    {d.pendingCount?<button type="submit" aria-label="试摆这个数量" className="btn primary" disabled={!d.countAllowed}><Check size={16}/>试摆</button>:
      <Btn label="多一件" icon={Plus} disabled={count>=128} onClick={()=>step(1)}/>}
  </form>
}
export function PatternPanel({w}:Props){
  const d=w.pattern
  if(!d||w.compare)return null
  const {pieces,facing,scale,variation,seed}=d.input
  const faces:Partial<Record<PatternFacing,string>>=d.closed?
    {inward:'朝里',outward:'朝外',forward:'顺着走',left:'沿笔迹朝左',right:'沿笔迹朝右',fixed:'同一方向'}:
    {forward:'顺着走',left:'朝左侧',right:'朝右侧',fixed:'同一方向'}
  const slot=(i:number)=>{d.slot=i;d.query='';d.prompt=false;w.changed()}
  const size=Math.round(100*scale!)
  return <div className="patternPanel" data-series={pieces.length}>
    {!d.plan?<div className="patternLine"><b>{d.title}</b><small>挑一样先看效果，还可以混搭</small>
      <span className="spacer"/><Btn label="返回笔迹" icon={ArrowLeft} onClick={w.closePattern}>返回</Btn></div>:
      <>
        <div className="patternLine">
          {pieces.map((p,i)=><div key={i} className="patternChip">
            <button type="button" disabled={d.pendingCount} aria-label={'换掉第'+(i+1)+'种'} title={'换掉'+pieceLabel(p)} onClick={()=>slot(i)}>
              <Piece w={w} piece={p}/><span>{pieceLabel(p)}</span>
            </button>
            {pieces.length>1&&!d.pendingCount&&<Btn label={'移去第'+(i+1)+'种'} icon={X}
              onClick={()=>w.changePattern({pieces:pieces.filter((_,j)=>i!==j)})}/>}
          </div>)}
          {pieces.length<4&&!d.pendingCount&&<Btn label="再混一种" icon={Plus} onClick={()=>slot(pieces.length)}>混搭</Btn>}
          {w.status?.ready&&!d.pendingCount&&<Btn label="说说怎么摆" icon={Sparkles} active={d.prompt}
            onClick={()=>{d.slot=undefined;d.prompt=!d.prompt;w.changed()}}>一句话</Btn>}
        </div>
        {d.slot===undefined&&<div className="patternLine">
          <Amount w={w} key={d.token}/>
          {d.pendingCount?<small role="status" className="patternNotice">{d.countAllowed?
            '现在是 '+d.input.count+' 件，先试摆新数量':'请填 '+d.min+' 到 128 之间的整数'}</small>:<>
          <select aria-label="面向哪里" value={facing} onChange={e=>w.changePattern({facing:e.target.value as PatternFacing})}>
            {Object.entries(faces).map(([value,name])=><option key={value} value={value}>{name}</option>)}
          </select>
          <div className="amount">
            <Btn label="整排缩小" icon={Minus} disabled={size<=10} onClick={()=>w.changePattern({scale:(size-10)/100})}/>
            <button type="button" title="恢复原大" aria-label="恢复整排原大" onClick={()=>w.changePattern({scale:1})}>{size}%</button>
            <Btn label="整排放大" icon={Plus} disabled={size>=500} onClick={()=>w.changePattern({scale:(size+10)/100})}/>
          </div>
          <Btn icon={Dices} label="大小和方向有点变化" active={!!variation}
            onClick={()=>w.changePattern({variation:variation?0:.16})}>{variation?'恢复整齐':'自然一点'}</Btn>
          {!!variation&&<Btn label="再换一次搭配" icon={RefreshCw} onClick={()=>w.changePattern({seed:(seed!+1)>>>0})}/>}
          <small>相隔约 {Number(d.plan.pitch.toFixed(2))} 米</small>
          </>}
        </div>}
        {d.plan.notes.length>0&&<small className="patternNotice" role="status">{d.plan.notes.join(' · ')}</small>}
      </>}
    {d.slot!==undefined&&<Palette w={w} key={d.slot}/>}
    {w.status?.ready&&!d.pendingCount&&(!d.plan||d.prompt)&&<Ask w={w}/>}
  </div>
}
