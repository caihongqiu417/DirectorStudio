import './validation.js'
import {useEffect, useReducer, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Box, Check, Copy, DoorOpen, Download, FlipHorizontal2, FolderOpen, Grid2x2, MousePointer2,
  Move, PencilLine, Plus, Redo2, Split, Undo2, X} from 'lucide-react'
import {surfaces, type Surface} from '../../sdk/index.js'
import {Desk} from './desk.js'
import './style.css'

const kinds={wall:'立墙',solid:'拉实体',corridor:'搭回廊',deck:'铺栈道'}
const tips={
  draw:'依次点出转角，点回起点围合',select:'点一件选中，拖动看背面',
  extend:'从最后一点接着画',place:'点地面放置副本中心',move:'点地面移动组合中心',door:'点一下墙面或墙顶，给人留条路'
}
function Finish({name,value,set}:{name:string,value:Surface,set:(s:Surface)=>void}){
  return <label>{name}<select aria-label={name} value={value} onChange={e=>set(e.target.value as Surface)}>
    {Object.entries(surfaces).map(([v,l])=><option key={v} value={v}>{l}</option>)}
  </select></label>
}
function Controls({d}:{d:Desk}){
  const p=d.draft,deck=p.kind==='deck'||p.kind==='corridor'
  const slider=(key:'height'|'levels'|'thickness'|'width'|'bay'|'lift'|'rise'|'smooth',label:string,min:number,max:number,step:number)=>
    <label className="range"><span>{label}</span><input type="range" aria-label={label} value={p[key]} min={min} max={max} step={step}
      onChange={e=>d.change({[key]:+e.target.value})}/><output>{p[key]}{key==='levels'?' 层':key==='smooth'?'':' m'}</output></label>
  return <>
    {d.tool==='draw'&&<div className="types">{(Object.keys(kinds) as (keyof typeof kinds)[]).map(kind=>
      <button key={kind} aria-pressed={kind===p.kind} onClick={()=>d.change({kind,roof:kind!=='deck',surface:kind==='deck'||kind==='corridor'?'board':'plaster',rise:0})}>{kinds[kind]}</button>)}</div>}
    {d.editLine&&<>
      <div className="row"><span>{d.points.length} 个转角</span><button disabled={!d.points.length||d.tool==='extend'&&d.points.length<=d.active!.sketch.points.length&&!d.closed}
        onClick={()=>{if(d.closed)d.closed=false;else d.points.pop();d.mark()}}>退一点</button>
        <button aria-pressed={d.closed} disabled={d.points.length<3} onClick={()=>{d.closed=!d.closed;d.mark()}}>围起来</button></div>
      <button className="primary wide" disabled={d.points.length<2} onClick={()=>d.create()}><Box/>预览造型</button>
    </>}
    <h3>尺寸</h3>
    {slider('height','每层高',.5,8,.1)}
    {p.kind!=='solid'&&slider('thickness','厚度',.08,1.2,.02)}
    {slider('levels','层数',1,6,1)}
    {deck&&slider('width','走道宽',1,8,.1)}
    {slider('lift','离地高',0,8,.1)}
    {deck&&slider('rise','末端高差',-4,6,.1)}
    <div className="actions">
      <button onClick={()=>d.change({height:+(p.height+.3).toFixed(2)},'拉高一点')}><Plus/>拉高一点</button>
      <button aria-pressed={!!p.smooth} onClick={()=>d.change({smooth:p.smooth?0:.85},'顺着弯走')}>顺着弯走</button>
    </div>
    <label>加屋面<input aria-label="加屋面" type="checkbox" checked={p.roof} onChange={e=>d.change({roof:e.target.checked})}/></label>
    <details><summary>弯度、拼缝和开口</summary>
      {slider('smooth','弯度',0,1,.05)}
      {slider('bay','最长一节',.5,6,.1)}
      {deck&&<label>板缝 / 毫米<input aria-label="板缝" type="number" min="0" max="50" value={Math.round(p.gap*1000)} onChange={e=>d.change({gap:+e.target.value/1000})}/></label>}
      {p.openings.map((o,i)=><div className="door" key={o.edge}><small>第 {i+1} 处</small>
        {(['width','height'] as const).map(k=><label key={k}>{k==='width'?'净宽':'净高'} / 米
          <input type="number" aria-label={k==='width'?'净宽':'净高'} value={o[k]} min={.1} step={.1} onChange={e=>d.change({
            openings:p.openings.map(a=>a===o?{...o,[k]:+e.target.value}:a)})}/></label>)}
        <button onClick={()=>d.change({openings:p.openings.filter(a=>a!==o)},'封上开口')}>封上开口</button></div>)}
    </details>
    <h3>材质</h3>
    <Finish name="主材" value={p.surface} set={surface=>d.change({surface})}/>
    <Finish name="边框" value={p.trim} set={trim=>d.change({trim})}/>
    {p.roof&&<Finish name="屋面" value={p.tiles} set={tiles=>d.change({tiles})}/>}
  </>
}
function App(){
  const [,refresh]=useReducer(x=>x+1,0)
  const [d]=useState(()=>new Desk(refresh))
  const canvas=useRef<HTMLCanvasElement>(null),file=useRef<HTMLInputElement>(null)
  useEffect(()=>d.mount(canvas.current!),[d])
  const a=d.active,preview=d.current,n=d.node
  const individual=n&&!n.group&&(n.body.kind==='shape'||n.body.kind==='prop')
  const frozen=!!preview||d.busy
  const action=(tool:Parameters<typeof d.start>[0],label:string,icon:React.ReactNode,disabled=false)=>
    <button disabled={frozen||disabled} aria-pressed={d.tool===tool} onClick={()=>d.start(tool)}>{icon}{label}</button>
  return <main>
    <header>
      <strong><Box/>造境</strong><b>拼造型</b>
      <span className="file">{d.session.world.title}</span>
      <button disabled={frozen||!d.session.canUndo} onClick={()=>d.history('undo')}><Undo2/>撤销</button>
      <button disabled={frozen||!d.session.canRedo} onClick={()=>d.history('redo')}><Redo2/>重做</button>
      <i/>
      <input ref={file} type="file" hidden accept=".zaojing,.json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void d.open(f)}}/>
      <button disabled={frozen} onClick={()=>file.current?.click()}><FolderOpen/>打开</button>
      <button className="primary" disabled={frozen} onClick={()=>void d.save()}><Download/>保存工程</button>
    </header>
    <section inert={d.busy}>
      <canvas ref={canvas} aria-label="造型视口"/>
      <nav>
        {action('draw','画线',<PencilLine/>)}{action('select','选择',<MousePointer2/>)}
        {action('door','这里留口',<DoorOpen/>,!d.book.recipes.some(r=>r.parameters.kind==='wall'))}
        <i/>
        <button aria-pressed={d.grid} title="半米网格，转角吸附半径 35 厘米" onClick={()=>{d.grid=!d.grid;refresh()}}><Grid2x2/>吸附网格</button>
      </nav>
      <div className="camera">
        {(['plan','fit','front','back'] as const).map((m,i)=><button key={m} onClick={()=>d.view.view(m)}>
          {['俯视','看全','正面','背面'][i]}</button>)}
      </div>
      <div className={'notice'+(preview?' compare':'')} role="status">
        {d.error?<b className="error">{d.error}</b>:preview?<>{d.before?'正在对照原版':preview.mode==='undo'?'撤销预览':preview.mode==='redo'?'重做预览':preview.label}
        <small>新增 {preview.diff.added.length}　改动 {preview.diff.modified.length}　移除 {preview.diff.removed.length}</small>
        </>:<>{tips[d.tool]}<small>{d.status||'右键平移 · 滚轮缩放 · 细格 1 米'}</small></>}
        {preview&&<div className="actions">
          <button aria-pressed={d.before} onClick={()=>{d.before=!d.before;d.show()}}><FlipHorizontal2/>{d.before?'看预览':'看原版'}</button>
          <button onClick={()=>d.finish(false)}><X/>放弃</button>
          <button className="primary" disabled={d.before||!d.ready} onClick={()=>d.finish(true)}><Check/>采用</button>
        </div>}
      </div>
    </section>
    <aside><fieldset disabled={d.busy}>
      <div className="heading"><h2>{d.editLine?'画出走向':a||d.result?kinds[d.draft.kind]:n?'独立物件':'我的组合'}</h2>
        <small>{d.session.world.nodes.length} 件已确认</small></div>
      {d.result&&<div className="report">{d.result.feedback.map((f,i)=><div key={i}>{f.text}</div>)}</div>}
      {a&&!d.editLine&&<div className="types">
        {action('place','复制组合',<Copy/>)}{action('move','移动',<Move/>)}
        {action('extend','接着画',<PencilLine/>,a.sketch.closed)}
        <button disabled={frozen} onClick={()=>d.split()}><Split/>拆开</button>
      </div>}
      <fieldset disabled={!d.editing}>
        {(a||d.editLine)&&<Controls d={d}/>}
        {!d.editLine&&n&&(a||individual)&&<>
          <h3>只改这一件</h3><small>{n.name}</small>
          {n.body.kind==='shape'&&<Finish name="这一件" value={a?d.draft.finishes[n.id.slice(a.id.length+1)]??n.body.surface:n.body.surface}
            set={s=>d.finishOne(s)}/>}
          {a&&Object.hasOwn(a.parameters.finishes,n.id.slice(a.id.length+1))&&
            <button onClick={()=>{
              const finishes={...a.parameters.finishes}
              delete finishes[n.id.slice(a.id.length+1)]
              d.change({finishes},'沿用组合材质')
            }}>沿用组合材质</button>}
          {individual&&<label>换模型<select aria-label="换模型" value={n.body.kind==='prop'?n.body.asset:''} onChange={e=>d.model(e.target.value)}>
            <option value="" disabled>选一个模型</option>{Array.from(d.site.library.values()).filter(v=>v.source!=='procedural').map(v=>
              <option value={v.id} key={v.id}>{v.name}</option>)}</select></label>}
          {a&&<small>拆开后可以单独换模型</small>}
        </>}
      </fieldset>
      {a&&!d.editLine&&!preview&&a.parameters.openings.map((o,i)=>
        <button className="wide entry" key={o.edge} onClick={()=>void d.cross(o.edge)}>试走门洞 {i+1} · {o.width} × {o.height} 米</button>)}
      {!d.editLine&&!preview&&<>
        <h3>组合目录</h3>
        {d.book.recipes.length?d.book.recipes.map((r,i)=>
          <button className="entry" disabled={frozen} key={r.id} aria-pressed={a?.id===r.id}
            onClick={()=>d.select(d.session.world.nodes.find(v=>v.id.startsWith(r.id+'_'))?.id)}>
            <Box/>{kinds[r.parameters.kind]} {i+1} <small>{r.sketch.points.length} 点 · {r.parameters.levels} 层</small></button>):
          <p>点「画线」开始。至少落两点就能立一面墙。</p>}
      </>}
    </fieldset></aside>
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)
