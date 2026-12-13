import {useState} from 'react'
import {ArrowDown,ArrowLeft,ArrowRight,ArrowUp,Check,Download,FileUp,Heart,RotateCcw,RotateCw,Sparkles,Split,Trash2,X} from 'lucide-react'
import {Btn,FileButton,Modal,type Props} from '../ui.js'
import {matchingSets,type Draft,type Tile} from './shelf.js'
import {dist} from '../../sdk/index.js'
import './favorites.css'

export function Keep({w,draft}:Props&{draft:Draft}){
  const {world}=draft.project
  const [title,setTitle]=useState(world.title),[side,setSide]=useState(0)
  const extra=world.nodes.length-(draft.picked??world.nodes.length)
  return <Modal title={draft.picked?'收藏这份搭配':'导入搭配'} close={w.favorites.close} wide>
    <section className="keepSet">
      <div className="setPortrait"><img alt="搭配实物预览" src={draft.photos[side]}/>
        <Btn icon={RotateCw} label={side?'看正面':'看背面'} onClick={()=>setSide(1-side)}>{side?'看正面':'看背面'}</Btn></div>
      <div>
        <label>给它起个名字<input aria-label="搭配名字" value={title} maxLength={80} onChange={e=>setTitle(e.target.value)}/></label>
        <p>{world.nodes.length} 件物品{extra>0&&' · 自动带上 '+extra+' 件相连的物品'}</p>
        <ul>{world.nodes.map(n=><li key={n.id}>{n.name}{n.rest&&<small>随{world.nodes.find(o=>o.id===n.rest)?.name}</small>}</li>)}</ul>
        <small>只收藏眼前的物件和素材。原地图、路线和其它记录都留在原处。</small>
      </div>
    </section>
    <footer><small role="status">{w.warning||w.busy||'保存在这个浏览器里，换设备前可以导出。'}</small><span className="spacer"/>
      <Btn label="取消收藏" disabled={w.frozen} onClick={w.favorites.close}>取消</Btn>
      <Btn className="primary" label="确认收藏" icon={Check} disabled={w.frozen||!title.trim()} onClick={()=>w.favorites.keep(title,side)}>确认收藏</Btn>
    </footer>
  </Modal>
}
export function MySets({w}:Props){
  const [query,find]=useState(''),[removing,remove]=useState('')
  const [ideas,show]=useState<Tile[]>()
  const {tiles,choices}=w.favorites
  const list=ideas??matchingSets(choices,query)
  const canAsk=w.status?.local&&w.status.ready
  const ask=()=>w.favorites.recommend(query,show)
  return <Modal title="我的搭配" close={w.favorites.close} wide>
    <section className="hrow filterSets">
      <input type="search" aria-label="搜索我的搭配" placeholder={canAsk?'搜物件，或告诉我想做什么…':'输入搭配名或里面的物件'} value={query}
        disabled={w.frozen} onChange={e=>{find(e.target.value);show(undefined);remove('')}}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&query.trim()&&canAsk)ask()}}/>
      {canAsk&&(w.favorites.searching?<Btn label="停止挑选" onClick={w.favorites.stop}>停止</Btn>:
        <Btn icon={Sparkles} label="帮我挑" disabled={w.frozen||!query.trim()} onClick={ask}>帮我挑</Btn>)}
      <FileButton label="导入搭配" icon={FileUp} accept=".zaojing" disabled={w.frozen} choose={w.favorites.import}>导入搭配</FileButton>
    </section>
    <section className="setLegend">{ideas?'本机 AI 推荐':query?'搜索结果':'收藏和现成搭配'} · {list.length} 份
      {query?<button disabled={w.frozen} onClick={()=>{show(undefined);find('');remove('')}}>看全部</button>:
        <span>选中物件后点「收藏搭配」，按住 Shift 可以多选</span>}</section>
    <section className="mySets">
      {!list.length?<p>{!ideas&&canAsk?'没找到这个名字，点「帮我挑」试试按用途找。':'没找到合适的搭配，试试别的说法。'}</p>:list.map(t=>
        <article key={t.key}>
          <button className="setPick" aria-label={'试放 '+t.title} disabled={w.frozen||removing===t.key} onClick={()=>w.favorites.pick(t)}>
            <img src={t.cover} alt=""/><strong>{t.title}</strong>
            <small>{t.saved?'已收藏':'现成搭配'} · {t.names.length} 件 · 点击试放</small>
          </button>
          <div>{removing===t.key?<><Btn label="保留搭配" disabled={w.frozen} onClick={()=>remove('')}>保留</Btn>
            <Btn label="确认移出收藏" className="caution" disabled={w.frozen} onClick={()=>{show(undefined);remove('');w.favorites.remove(t)}}>确认移出</Btn></>:
            <><Btn label={'导出搭配 '+t.title} disabled={w.frozen} icon={Download} onClick={()=>w.favorites.save(t)}>导出</Btn>
            {!!t.saved&&<Btn label={'移出收藏 '+t.title} disabled={w.frozen} icon={Trash2} onClick={()=>remove(t.key)}/>}</>}
          </div>
        </article>)}
    </section>
    <footer><small role="status">{w.warning||w.busy||(removing&&list.some(t=>t.key===removing)?'只移出本机收藏，已经摆好的地图不受影响。':
      tiles.length?'每次放下都是独立的一份。想带去别的设备，可以单独导出。':'点一份搭配，再点地图试放。可以保留整组，也可以拆开来改。')}</small></footer>
  </Modal>
}
export function SetActions({w}:Props){
  const n=w.selected
  if(n?.body.kind==='building'&&n.body.entry!=='closed'&&w.selection.ids.length===1&&w.expanded)
    return <Btn label="看屋里" onClick={w.inspectRoom}>看屋里</Btn>
  if(!n||w.selection.ids.length===1&&!['prop','shape','light'].includes(n.body.kind))return null
  return <>
    <Btn icon={Heart} label="收藏搭配" onClick={w.favorites.capture}>收藏搭配</Btn>
    {n.body.kind==='prop'&&!n.rest&&n.snap==='surface'&&
      <Btn label="整平脚下" onClick={w.favorites.level}>整平脚下</Btn>}
    {w.favorites.grouped&&<Btn icon={Split} label="拆开这组" onClick={w.favorites.split}>拆开这组</Btn>}
  </>
}

export function Suggestions({w}:Props){
  if(!w.canImagine||w.selection.ids.length||w.selection.stroke||w.ideas.prompt)return null
  const list=matchingSets(w.favorites.choices,w.request,true).slice(0,3)
  if(!list.length)return null
  return <div className="setSuggestions">我的搭配
    {list.map(t=><button key={t.key} title={'试放 '+t.title} onClick={()=>w.favorites.pick(t,true)}>
      <img alt="" src={t.cover}/><span>{t.title}</span>{w.selection.hit?'放这里':'试放'}</button>)}
  </div>
}

export function SetBar({w}:Props){
  const hand=w.favorites.hand
  if(!hand||w.compare)return null
  const {adjust}=w.favorites,laid=hand.laid
  const distance=laid&&hand.tried?dist(hand.tried,laid.at):0
  return <div className="setBar">
    <img src={hand.tile.cover} alt=""/>
    {!laid&&<div><strong>{hand.tile.title}</strong><small>点空地或屋内地板 · 按 R 旋转</small></div>}
    {laid&&<><span>挪 10 厘米</span>
      <Btn label="往左挪" icon={ArrowLeft} onClick={()=>adjust(-.1)}/><Btn label="往右挪" icon={ArrowRight} onClick={()=>adjust(.1)}/>
      <Btn label="往前挪" icon={ArrowUp} onClick={()=>adjust(0,.1)}/><Btn label="往后挪" icon={ArrowDown} onClick={()=>adjust(0,-.1)}/></>}
    <span className="spacer"/>
    {!laid&&hand.tried&&!hand.room&&<Btn className="soft" label="帮我找附近空地" onClick={w.favorites.nearby}>找附近空地</Btn>}
    <Btn label="左转 15 度" icon={RotateCcw} onClick={()=>adjust(0,0,15)}>15°</Btn>
    <Btn label="右转 90 度" icon={RotateCw} onClick={()=>adjust(0,0,-90)}>90°</Btn>
    {hand.canSettle&&<label title="每件落地的物品跟随脚下地形，桌上摆件仍随桌子">
      <input type="checkbox" checked={laid?.settle??hand.settle} onChange={()=>adjust(0,0,0,true)}/>各自落地</label>}
    {!laid&&<Btn icon={X} label="收起搭配" onClick={()=>w.setTool('select')}/>}
    {distance>.005&&<small className="setDistance">距离你点的位置 {distance.toFixed(2)} 米</small>}
    {hand.room&&laid&&<small className="setDistance">摆在一楼。以后挪房子时，屋里的物件需要单独移动。</small>}
  </div>
}
