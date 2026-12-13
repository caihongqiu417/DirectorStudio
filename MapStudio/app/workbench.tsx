import { useEffect, useLayoutEffect, useState } from 'react'
import { ArrowUp, ArrowUpRight, Box, Brush, Check, ChevronDown, CircleCheckBig, CircleDot, CircleHelp, CirclePlus, ClipboardCheck, Clock, Columns2, Crosshair, Eye, Focus, Footprints, Grip, Hand, Image, ImagePlus, Images, Info, Lasso, Library, LoaderCircle, Map as MapIcon, Maximize, Minus, MousePointer2, Move, Paintbrush, PenLine, Plus, Route, Scan, ScanLine, Sparkles, Split, Square, SquareDashed, Sun, TriangleAlert, Undo2, View, WandSparkles, X, type LucideIcon } from 'lucide-react'
import type { Lens, Tool } from '../renderer/viewport.js'
import type { Pass } from '../renderer/set.js'
import { Btn, FileButton, Photo, Thumbnail, type Props } from './ui.js'
import {BuildBar} from './build-bar.js'
import {SetActions,SetBar,Suggestions} from './sets/controls.js'
import {PatternPanel} from './pattern-panel.js'
import { isPen } from './workspace.js'
import { LivePanel } from './live.js'
import {RowPicker} from './row-picker.js'
import {Clarify,IdeaControls} from './idea-controls.js'
import {reviewFacts} from './review.js'
import {supportSurfaces,type AuthorScope} from '../sdk/index.js'

const lenses:[Lens,string,LucideIcon][]=[['orbit','自由看',Box],['map','从上看',MapIcon],['walk','走进去',Footprints]]
const passes:[Pass,string][]=[['block','看布局'],['surface','看材质'],['beauty','看全貌']]
const names:Record<Tool,string>={select:'选择',move:'移动',line:'画路线',loop:'圈起来',brush:'涂一涂',place:'放置'}
const tools:[Tool,string,LucideIcon][]=[['select','选择  V',MousePointer2],['move','移动  G',Move],['line','画线  P',PenLine],['loop','圈选  L',Lasso],['brush','笔刷  B',Brush]]
const guide={orbit:'右键旋转 · 中键平移 · 滚轮缩放',map:'右键平移 · 滚轮缩放',walk:'WASD 移动 · 拖动环视 · Shift 加速 · Esc 退出'}

export function Bars({w}:Props){
  const [fps,update]=useState(0)
  const [live,showLive]=useState(false)
  const available=w.status?.video&&!w.blank&&!w.board&&w.lens!=='map'
  useEffect(()=>{const handle=setInterval(()=>update(Math.round(w.view?.fps||0)),800);return ()=>clearInterval(handle)},[w])
  const board=w.board
  return <>
    {!board&&<div className="viewportTop">
      <nav className="seg floating">{lenses.map(([l,name,icon])=><Btn key={l} icon={icon} label={name} onClick={()=>w.setLens(l)}
          active={w.lens===l} disabled={!w.site}>{name}</Btn>)}</nav>
      {!w.blank&&<nav className="seg floating passes">{passes.map(([p,t])=><Btn key={p} label={t} active={p===w.pass} onClick={()=>w.setPass(p)}>{t}</Btn>)}
        {available&&<Btn label="AI 试画" active={live} icon={Sparkles} onClick={()=>showLive(!live)}>AI 试画</Btn>}
      </nav>}
    </div>}
    {!board&&!w.frozen&&w.returnCamera&&<Btn className="floating backToMap" icon={Focus} label="回原机位" onClick={w.returnToOverview}>回原机位</Btn>}
    {available&&live&&!w.busy&&<LivePanel w={w} close={()=>showLive(false)}/>}
    {w.lens!=='walk'&&<nav className="floating tools">
      {tools.map(([t,hint,icon])=><Btn key={t} label={hint} icon={icon} active={w.tool===t}
        disabled={w.frozen||!!board&&t==='move'} onClick={()=>w.setTool(t)}>{names[t]}</Btn>)}
      <i/>
      <Btn icon={Focus} label="聚焦 F" onClick={()=>{w.selectedBoard=undefined;w.view.frame(w.first)}}>看近处</Btn>
      <Btn icon={Plus} label="创建" onClick={()=>w.popup('add')} disabled={w.frozen}>添加</Btn>
    </nav>}
    {!w.frozen&&(w.tool==='brush'||w.tool==='loop')&&<div className="floating brushWidth seg">
      {(!board||board.role==='view')&&<>
        <Btn label="绘制地表" active={!w.view.surfacePen} onClick={()=>{w.view.surfacePen=false;w.select()}}>地表</Btn>
        <Btn label="选择可见物件" active={w.view.surfacePen} onClick={()=>{w.view.surfacePen=true;w.select()}}>可见物件</Btn>
      </>}
      {w.tool==='brush'&&(!w.view.surfacePen||board?.role==='plan')&&<>半径 <input type="range" value={w.radius} min={.25} max={Math.max(5,w.doc.terrain.span/5)} step={.25}
        onChange={e=>w.setRadius(e.target.valueAsNumber)}/><b>{w.radius} m</b></>}
    </div>}
    {w.welcome&&<div className="welcome">
      <div><span/>新地图<span/></div><h1>你想去什么地方？</h1>
      <p>{w.status?.ready?'写一句话就能开始，满意后再保留':'画条路或放件东西，满意后再保留'}</p>
    </div>}
    {!board&&<div className="viewInfo"><span>{guide[w.lens]}</span><span title={fps+' FPS'}>地图边长 {w.doc.terrain.span} 米</span></div>}
  </>
}

function StartChoices({w}:Props){
  return <div className="hrow startChoices">
        <FileButton icon={ImagePlus} label="从参考图开始" accept="image/png,image/jpeg,image/webp" choose={w.uploadBoard}>添加参考图</FileButton>
        <Btn icon={PenLine} label="画条路" onClick={()=>{w.setLens('map');w.add({kind:'path',points:[],use:'road'},'道路')}}>画条路</Btn>
        <Btn icon={Box} label="从资产开始" onClick={()=>{w.left='library';w.changed()}}>放件东西</Btn>
        <Btn icon={Library} label="挑一组搭配" onClick={w.favorites.browse}>挑搭配</Btn>
        <Btn icon={Grip} label="动手搭" onClick={()=>{
          w.setTool('place',{name:'方体',body:{kind:'shape',shape:'box'}})
          w.tune(b=>{b.repeat=true;b.mode='edge'})
        }}>动手搭</Btn>
          {!!w.status?.works?.length&&<Btn icon={Images} label="逛逛作品" onClick={()=>w.popup('works')}>逛逛作品</Btn>}
      </div>
}

function PenBar({w}:Props){
  const s=w.selection.stroke!
  const [plant,expand]=useState(false)
  if(plant&&!s.surface&&s.tool!=='line')return <div className="inkRow">
    <Btn label="返回笔迹选项" onClick={()=>expand(false)}>返回</Btn>
    <div className="plantTray">{[...w.items.values()].filter(i=>i.wildflower).map(i=>
      <Btn key={i.id} label={'种一片'+i.name} onClick={()=>w.useAsset(i)}>
        <Thumbnail w={w} id={i.id}/>{i.name}
      </Btn>)}</div>
    <Btn icon={X} label="清除笔迹" onClick={()=>w.select()}/>
  </div>
  return <div className="inkRow">
    <b>{s.surface?'选中了画面里的物件':s.tool==='line'?'沿线铺什么？':s.tool==='loop'?'圈里放什么？':'在这里做什么？'}</b>
    {s.surface?<small>仅修改命中对象 · 可在属性面板编辑</small>:s.tool==='line'?<>
      <Btn label="铺设道路" onClick={()=>w.add({kind:'path',use:'road',points:s.points},'道路')}>道路</Btn>
      <Btn label="比较走法" onClick={w.tryRoutes}>比较走法</Btn>
      <Btn label="摆一排" onClick={w.startPattern}>摆一排</Btn>
      <Btn label="开挖河道" onClick={()=>w.add({kind:'path',use:'river',points:s.points,width:5},'河道')}>河道</Btn>
      <Btn label="搭建围墙" onClick={()=>w.add({kind:'path',use:'wall',points:s.points,width:.38,height:2.4,surface:'stone'},'围墙')}>围墙</Btn>
    </>:<>
      <Btn label="种花草" onClick={()=>expand(true)}>种花草</Btn>
      {s.tool==='loop'&&<Btn label="沿圈摆" onClick={w.startPattern}>沿圈摆</Btn>}
      <Btn label="在笔迹上分布资产" onClick={()=>{w.left='library';w.changed()}}>批量摆放</Btn>
      <Btn label="抬升地形" onClick={()=>w.add({kind:'patch',area:[],mode:'raise',amount:1,fade:1.2},'坡地')}>升高地面</Btn>
      <Btn label="从轮廓拉伸" onClick={()=>w.add({kind:'shape',shape:'extrusion',area:[],height:2},'轮廓体')}>做成立体</Btn>
    </>}
    {!s.surface&&w.selected&&('area' in w.selected.body||w.selected.body.kind==='path')&&
      <Btn label="按笔迹更新轮廓" onClick={()=>w.action({action:'redraw',target:'selection'},'重画轮廓')}>重画</Btn>}
    <Btn icon={X} label="清除笔迹" onClick={()=>w.select()}/>
  </div>
}
const fields:Record<string,string>={sky:'光照',terrain:'地形',title:'名称',seed:'种子',story:'故事',boards:'参考图',assets:'资产',cameras:'机位',
  navigation:'路线',assembly:'拼装',attachments:'附件'}
const examples:Record<AuthorScope,string>={
  plant:'想种什么？可以混种，也可以说每片有多大…',
  ground:'地面是什么样？比如，中间留一块平地，四周是缓坡…',
  add:'要加点什么？比如，沿着小路放几棵树…',
  branches:'从哪里到哪里？每条路分别经过哪里？',
  parallel:'几条路，朝哪个方向？也可以指定路宽和间距。',
  loop:'这条路绕哪里一圈？也可以说说路宽和路面。',
  weather:'想要怎样的光线？比如，改成雨后的傍晚…',
  arrange:'想在上面摆什么？比如，左边放一盏灯，右边放两只碗…',
  selected:'想把选中的物件改成什么样？',
}
export function Dock({w}:Props){
  const p=w.preview,ids=w.selection.ids
  // Measure the actual panel only after it replaces the waiting message.
  useLayoutEffect(()=>{if(p&&!w.busy)w.previewReady(p.id)},[w,p?.id,w.busy])
  const first=w.selected??w.expanded
  const delta=p?.diff
  const pics=w.doc.boards.filter(b=>w.refs.has(b.id))
  const uploaded=!w.pendingProject&&!p?.diff.added.length&&!w.compare&&p?.diff.fields.includes('assets')?w.doc.assets.at(-1):undefined
  const ai=!!w.latest&&!!p&&w.plannedReview===p.id
  const facts=p&&!w.pendingProject?reviewFacts(w.session.world,p,w.site?.ground,w.site):[]
  return <div className="dock">
    {w.warning&&<div className="notification error"><TriangleAlert size={16}/><span>{w.warning}</span>
      {w.gradeOption&&<button className="tryGrade" onClick={w.tryGrade}>预览放宽到 {w.gradeOption.percent}%</button>}
      <Btn icon={X} label="关闭提示" onClick={()=>w.warn('')}/></div>}
    {w.toast&&!w.warning&&!w.busy&&<div className="notification">{w.toast}</div>}
    {w.busy?<div className="floating waiting"><LoaderCircle size={17} className="spinner"/>{w.busy}
      {w.canCancel&&<Btn label="停止请求" onClick={w.cancel}>停止</Btn>}
      {w.favorites.seeking&&<Btn label="停止找空地" onClick={w.favorites.cancelSeek}>停止</Btn>}
    </div>:p&&delta?<section className="review floating" data-review={p.id}>
      <div className="reviewTitle"><span><ScanLine size={15}/>{w.compare?'原场景':'待确认'}</span>
        <strong>{p.mode==='undo'?'撤销 · ':p.mode==='redo'?'重做 · ':''}{p.label}</strong>
        {!w.board&&!w.pendingProject&&w.lens!=='walk'&&!!(delta.modified.length+delta.added.length+delta.removed.length)&&
          <Btn label={w.reviewCamera?'回原机位':'看改动'} icon={Focus} onClick={w.inspectChanges}>{w.reviewCamera?'回原机位':'看改动'}</Btn>}
        {!w.board&&<Btn label="只看地图" icon={Eye} onClick={()=>w.cleanView(true)}>只看地图</Btn>}
        {ai&&<Btn icon={Info} label="查看完整规划" onClick={()=>w.popup('logs')}/>}
      </div>
      {uploaded&&<div className="fileDetails">模型高 {uploaded.height.toFixed(2)} 米
        {uploaded.bounds?'，宽 '+(uploaded.bounds.width*uploaded.height).toFixed(2)+' 米，深 '+(uploaded.bounds.depth*uploaded.height).toFixed(2)+' 米':
          '，占地半径 '+uploaded.radius.toFixed(2)+' 米'}</div>}
      {!!facts.length&&<div className="fileDetails actual" aria-label="实际改动">{facts.map((value,i)=><span key={i}>{value}</span>)}</div>}
      {w.assembled&&w.pendingProject&&!w.compare&&<div className="fileDetails">已保留拼装配方和拆件记录</div>}
      {ai&&!w.compare&&<RowPicker w={w}/>}
      {w.ideas.active&&<IdeaControls w={w}/>}
      {w.build?.active&&<BuildBar w={w}/>}
      {w.favorites.hand?.laid&&<SetBar w={w}/>}
      {w.pattern&&<PatternPanel w={w}/>}
      {(!!w.site?.notes.length||!!(ai&&w.latest?.notes.length))&&<details className="notes"><summary>查看参考和摆放记录</summary>
        {[...(ai?w.latest?.notes??[]:[]),...w.site?.notes??[]].map((note,i)=><p key={i}>{note}</p>)}
      </details>}
      <div className="reviewButtons"><div className="changeCount">
        {!!delta.added.length&&<span>新增 {delta.added.length}</span>}
        {!!delta.modified.length&&<span>更改 {delta.modified.length}</span>}
        {!!delta.removed.length&&<span>移除 {delta.removed.length}</span>}
        {delta.fields.map(k=><span key={k}>{fields[k]}</span>)}
      </div>
        <Btn icon={Columns2} label={w.compare?'返回预览':'对照原版'} active={w.compare} onClick={w.compareVersion}>{w.compare?'返回预览':'原版'}</Btn>
        <Btn label="放弃预览" onClick={()=>w.decide(false)}>放弃</Btn>
        <Btn label="确认写入" className="primary" icon={Check} disabled={w.compare||w.pattern?.pendingCount} onClick={()=>w.decide(true)}>确认修改</Btn>
      </div>
    </section>:w.favorites.hand&&w.lens!=='walk'?<section className="composer floating"><SetBar w={w}/></section>:
      w.pattern&&w.lens!=='walk'?<section className="composer floating"><PatternPanel w={w}/></section>:
      w.build&&w.lens!=='walk'?<section className="composer floating"><BuildBar w={w}/></section>:
      w.lens!=='walk'&&(!w.welcome||w.status?.ready)?<section className="composer floating">
      {w.selection.stroke&&<PenBar w={w}/>}
      {w.canImagine&&<Clarify w={w}/>}
      {(ids.length>0||w.hand||pics.length>0||w.selection.hit)&&<div className="tags">
        {w.hand&&<button onClick={()=>w.setTool('select')}><Move size={13}/>放置 {w.hand.name}<X size={12}/></button>}
        {(ids.length>0||w.selection.hit)&&<button onClick={()=>w.select()}>
          <Crosshair size={13}/>{ids.length===1?first?.name:ids.length?'已选 '+ids.length+' 件':'选中了地面'}<X size={12}/>
        </button>}
        {!!ids.length&&<SetActions w={w}/>}
        {pics.map(b=><button key={b.id} title={b.name+' · 点击取消引用'} onClick={()=>w.toggleRef(b.id)}>
          <Photo blob={w.files.get(b.hash)}/>{{style:'风格',plan:'平面',view:'视角',asset:'物件'}[b.role]} · <span className="referenceName">{b.name}</span><X size={12}/></button>)}
      </div>}
      <Suggestions w={w}/>
      {w.status?.ready&&<textarea rows={2} aria-label="场景指令" value={w.request} onChange={e=>{w.request=e.target.value;if(w.gradeOption)w.warn('');else w.changed()}}
        placeholder={w.scope?examples[w.scope]:w.selection.stroke?'说说想法，或直接预览这一笔…':w.blank?'一个模糊的想法也可以，比如“想有条小路”…':'想怎么改？可以点一件东西，或圈一块地方…'}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();w.plan()}}}/>}
      <div className="composeBottom">
        <FileButton label="添加图片" icon={Plus} className="attach" accept="image/png,image/jpeg,image/webp" choose={w.uploadBoard}/>
        <Btn label="参考图板" icon={Images} onClick={()=>{w.left='board';w.changed()}}>参考图</Btn>
        {w.status?.ready&&<select className="scope" aria-label="这次改什么" title="只限制这一次，确认后回到自由创作"
          value={w.scope??''} onChange={e=>{w.scope=(e.target.value||undefined) as AuthorScope|undefined;w.roadCount=undefined;w.changed()}}>
          <option value="">自由创作</option>
          <option value="ground" disabled={!!w.selection.stroke?.surface}>只改地形</option>
          <option value="plant" disabled={!!w.selection.stroke?.surface}>种花草</option>
          <option value="add" disabled={!!w.selection.stroke?.surface}>添路和物件</option>
          <option value="weather" disabled={!!w.selection.stroke}>只调光线和天气</option>
          {ids.length===1&&!w.selection.stroke&&!!supportSurfaces(w.selected,w.items).length&&<option value="arrange">往上摆东西</option>}
          <option value="selected" disabled={!ids.length}>只改所选</option>
          <optgroup label="只铺路" disabled={!!w.selection.stroke}>
            <option value="branches">同起点和终点</option>
            <option value="parallel">并排铺路</option>
            <option value="loop">绕一圈</option>
          </optgroup>
        </select>}
        {(w.scope==='branches'||w.scope==='parallel')&&<input className="roadCount" aria-label="道路条数" type="number"
          min="2" max="32" placeholder="几条" title="可留空，也可以指定要铺几条路" value={w.roadCount??''}
          onChange={e=>{w.roadCount=e.target.value===''?undefined:e.target.valueAsNumber;w.changed()}}/>}
        <span className="spacer"/>
        <button className="provider" onClick={()=>w.popup('help')} title={w.status?.model}>
          <i className={w.status?.ready?'live':''}/>{!w.status?.ready?'手动模式':w.status.local?'本机 AI':w.status.provider}
        </button>
        {w.status?.ready&&<Btn icon={Sparkles} label="生成预览" className="primary"
          disabled={!w.request.trim()&&!(w.canImagine&&(w.canAnswer||w.selection.stroke))} onClick={w.plan}>生成预览</Btn>}
      </div>
    </section>:null}
    {w.welcome&&<StartChoices w={w}/>}
  </div>
}
