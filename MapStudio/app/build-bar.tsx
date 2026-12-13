import {Box,Building2,Circle,Cylinder,Grid2X2,Layers3,Lightbulb,Magnet,Minus,
 MousePointer2,Pipette,Plus,Redo2,RotateCw,Shapes,SlidersHorizontal,Undo2,X} from 'lucide-react'
import {surfaces,type Surface} from '../sdk/index.js'
import type {Hand} from './building.js'
import {Btn,Thumbnail,type Props} from './ui.js'
import './build-bar.css'

export const shapes:Hand[]=[
  {name:'方体',body:{kind:'shape',shape:'box'}},{name:'立柱',body:{kind:'shape',shape:'cylinder'}},
  {name:'圆球',body:{kind:'shape',shape:'sphere'}},{name:'尖锥',body:{kind:'shape',shape:'cone'}},
  {name:'拱门',body:{kind:'shape',shape:'arch'}},{name:'圆环',body:{kind:'shape',shape:'ring'}},
  {name:'建筑',body:{kind:'building'}},{name:'灯',body:{kind:'light'}}
]
function Parts({w}:Props){
  const b=w.build!,term=b.query.trim().toLowerCase()
  const options=[...w.items.values()].filter(v=>!term||(v.name+' '+v.category).toLowerCase().includes(term))
  return <section className="buildParts">
    <input aria-label="找零件" value={b.query} placeholder="找形状、家具、花草…" onChange={e=>w.tune(v=>v.query=e.target.value)}/>
    <div>{shapes.filter(p=>p.name.includes(term)).map(p=>{
      const Icon=p.body.kind==='building'?Building2:p.body.kind==='light'?Lightbulb:
        p.body.kind!=='shape'?Shapes:p.body.shape==='box'?Box:p.body.shape==='cylinder'?Cylinder:Circle
      return <button key={p.name} aria-label={'拿起'+p.name} onClick={()=>w.tune(v=>v.choose(structuredClone(p)))}>
        <Icon size={23}/>{p.name}</button>
    })}
    {options.map(i=><button key={i.id} aria-label={'拿起'+i.name} title={i.name} onClick={()=>w.tune(v=>
      v.choose({name:i.name,body:{kind:'prop',asset:i.id,solid:i.solid}}))}>
        <Thumbnail w={w} id={i.id}/><span>{i.name}</span></button>)}
    {!options.length&&!shapes.some(p=>p.name.includes(term))&&<p>换个词试试</p>}
    </div>
  </section>
}
function Fine({w}:Props){
  const b=w.build!,n=b.next,body=n.hand.body
  const number=(title:string,value:number,min:number,max:number,step:number,apply:(x:number)=>void)=>
    <label>{title}<input aria-label={title} type="number" step={step} min={min} max={max} key={value}
      defaultValue={value} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
      onBlur={e=>{const t=e.currentTarget,x=t.valueAsNumber
        if(!Number.isFinite(x)||x<min||x>max)t.value=String(value)
        else if(x!==value)w.tune(()=>apply(x))
      }}/></label>
  return <section className="buildFine">
    {number('转向 °',n.yaw,-360,360,1,x=>n.yaw=x)}
    {number('大小 %',Math.round(n.scale*100),1,5000,5,x=>n.scale=x/100)}
    {number('抬高 米',n.lift,-100,100,.01,x=>n.lift=x)}
    {b.mode!=='free'&&number('每格 米',b.step,.01,100,.05,x=>b.step=x)}
    {body.kind==='shape'&&<>
      {number('宽 米',body.width??2,.005,5000,.01,x=>body.width=x)}
      {number('深 米',body.depth??2,.005,5000,.01,x=>body.depth=x)}
      {number('高 米',body.height??2,.005,5000,.01,x=>body.height=x)}
      {body.shape==='box'&&<label>可站上去<input type="checkbox" checked={!!body.walkable}
        onChange={e=>w.tune(()=>{if(e.target.checked)body.walkable=true;else delete body.walkable})}/></label>}
      <label>材质<select aria-label="零件材质" value={body.surface??'stone'}
        onChange={e=>w.tune(()=>body.surface=e.target.value as Surface)}>
        {Object.entries(surfaces).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></label>
    </>}
    {body.kind!=='light'&&<label>染色<input aria-label="零件染色" type="color" value={n.tint}
      onChange={e=>w.tune(v=>v.next.tint=e.target.value)}/></label>}
  </section>
}

/** Keep precision optional. All controls operate on the next piece alone. */
export function BuildBar({w}:Props){
  const b=w.build
  if(!b||w.compare||w.lens==='walk')return null
  const n=b.next
  return <div className="buildBar" data-build-count={b.count}>
    {b.page==='choose'?<Parts w={w}/>:b.page==='precise'?<Fine w={w}/>:null}
    <div className="buildRow">
      <b>{n.hand.name}</b>
      <Btn icon={Shapes} label="换一件" active={b.page==='choose'}
        onClick={()=>w.tune(v=>v.page=v.page==='choose'?undefined:'choose')}>换一件</Btn>
      {!w.blank&&<Btn icon={Pipette} label="照着摆" active={b.page==='pick'}
        onClick={()=>w.tune(v=>v.page=v.page==='pick'?undefined:'pick')}>照着摆</Btn>}
      {!b.active?<Btn icon={Layers3} label="连着摆" active={b.repeat} onClick={()=>w.tune(v=>v.repeat=!v.repeat)}>连着摆</Btn>:
        <><Btn icon={Undo2} label="退一件" disabled={b.count<=1} onClick={()=>w.rewindPiece()}>退一件</Btn>
        <Btn icon={Redo2} label="重放一件" disabled={!b.canRedo} onClick={()=>w.rewindPiece(true)}/></>}
      <span className="spacer"/>
      <small aria-live="polite">{b.page==='pick'?'点场景里想要的那件':b.hint||(b.repeat?'每点一次放一件，一起确认':'点一下看效果')}</small>
      {!b.active&&<Btn icon={X} label="放下物件" onClick={()=>w.setTool('select')}/>}
    </div>
    <div className="buildRow">
      <div className="seg">{([['free','自由摆',MousePointer2],['edge','贴边',Magnet],['grid','对格子',Grid2X2]] as const).map(([id,title,Icon])=>
        <Btn key={id} icon={Icon} label={title} active={b.mode===id} onClick={()=>w.tune(v=>v.mode=id)}>{title}</Btn>)}</div>
      <span className="spacer"/>
      <Btn icon={RotateCw} label="转 90° R" onClick={()=>w.tune(v=>v.next.yaw=(n.yaw+90)%360)}>{n.yaw}°</Btn>
      <div className="seg">
        <Btn icon={Minus} label="小一点" disabled={n.scale<=.01} onClick={()=>w.tune(v=>v.next.scale=Math.max(1,Math.round(n.scale*100)-10)/100)}/>
        <button className="actualScale" aria-label="恢复原大" onClick={()=>w.tune(v=>v.next.scale=1)}>{Math.round(100*n.scale)}%</button>
        <Btn icon={Plus} label="大一点" disabled={n.scale>=50} onClick={()=>w.tune(v=>v.next.scale=Math.min(5000,Math.round(n.scale*100)+10)/100)}/>
      </div>
      <Btn icon={SlidersHorizontal} label="精细调整" active={b.page==='precise'}
        onClick={()=>w.tune(v=>v.page=v.page==='precise'?undefined:'precise')}>细调</Btn>
    </div>
  </div>
}
