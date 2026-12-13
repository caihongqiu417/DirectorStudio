import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { ArrowLeft, Boxes, Box, Brush, Building2, Camera, Check, ChevronDown, ChevronRight, CirclePlus, Crosshair, Ellipsis, Eye, EyeOff, FileImage, FileUp, Focus, FolderTree, GalleryVerticalEnd, ImagePlus, Images, Layers3, Lightbulb, Lock, MapPlus, Minus, Mountain, PackageOpen, Plus, Route, Search, Sparkles, Trees, Unlock, X, type LucideIcon } from 'lucide-react'
import {observe,type Body,type Board,type Node,type Item,type ImageMatch,type ImageBox} from '../sdk/index.js'
import {ImageRegion} from './image-region.js'
import { imageCanvas } from './files.js'
import { Btn, Empty, FileButton, Photo, Thumbnail, type Props } from './ui.js'
import { kinds, roles, type Tab } from './workspace.js'
import {Heart} from 'lucide-react'
import {groupTitle} from './sets/shelf.js'

const icons:Record<Body['kind'],LucideIcon>={building:Building2,path:Route,prop:Box,shape:Boxes,patch:Brush,light:Lightbulb,scatter:Trees}
const labels:Record<Tab,string>={scene:'物件',library:'素材',board:'参考图'}
export const norm=(s:string)=>s.toLowerCase().trim()
export function Sources({w}:Props){
  return <aside className="sources pane">
    <nav className="tabs">{(Object.keys(labels) as Tab[]).map(t=><button key={t} aria-selected={w.left===t}
      onClick={()=>{w.left=t;w.changed()}}>{labels[t]}</button>)}
      <Btn label="收起左栏" icon={X} onClick={()=>{w.drawer=undefined;w.changed()}}/></nav>
    {w.left==='scene'?<Hierarchy w={w}/>:w.left==='board'?<BoardList w={w}/>:<Library w={w}/>}
  </aside>
}
function SearchBar({value,set,hint}:{value:string,set:(s:string)=>void,hint:string}){
  return <div className="search"><Search size={14}/><input placeholder={hint} value={value} onChange={e=>set(e.target.value)}/>
    {value&&<Btn icon={X} label="清空搜索" onClick={()=>set('')}/>}</div>
}
function Hierarchy({w}:Props){
  const [find,set]=useState('')
  const [closed,close]=useState(new Set<string>())
  const names=useMemo(()=>new Map(w.doc.nodes.map(n=>[n.id,n.name])),[w.doc])
  const groups=useMemo(()=>{
    const result=new Map<string,Node[]>()
    for(const n of w.doc.nodes){
      if(find&&!norm([n.name,kinds[n.body.kind],n.note,n.group,n.id].join(' ')).includes(norm(find)))continue
      const key=n.group||kinds[n.body.kind]
      if(!result.has(key))result.set(key,[])
      result.get(key)!.push(n)
    }
    return result
  },[w.doc,find])
  const toggle=(key:string)=>{
    const next=new Set(closed)
    if(next.has(key))next.delete(key);else next.add(key)
    close(next)
  }
  return <>
    <div className="pad hrow"><SearchBar hint="查找场景对象" value={find} set={set}/>
      <Btn label="添加物件" icon={Plus} className="soft" onClick={()=>w.popup('add')} disabled={w.frozen}/></div>
    <div className="scroll extend">
      <div className="treeRoot"><Layers3 size={15}/><b>{w.doc.title}</b><small>{w.doc.nodes.length}</small></div>
      <button className="treeEnv" onClick={()=>{w.right='environment';w.changed()}}><Mountain size={15}/>地形与天空</button>
      {[...groups].map(([key,rows])=><div className="branch" key={key}>
        <button className="sub" onClick={()=>toggle(key)}>
          {closed.has(key)?<ChevronRight size={13}/>:<ChevronDown size={13}/>}<span>{groupTitle(key)}</span><small>{rows.length}</small>
        </button>
        {!closed.has(key)&&rows.map(n=>{
          const Icon=icons[n.body.kind],selected=w.selection.ids.includes(n.id)||w.expanded?.sourceId===n.id
          return <div key={n.id} className={'leaf'+(selected?' chosen':'')+(!n.visible?' muted':'')}>
            <button title={n.name+(n.rest?' · 放在 '+names.get(n.rest)+' 上':'')+(n.note?' · '+n.note:'')} disabled={w.frozen} className="leafTitle"
              onClick={e=>w.select(n.id,e.shiftKey||e.ctrlKey)} onDoubleClick={()=>w.view.frame(n.id)}>
              <Icon size={14}/><span>{n.name}</span>{n.rest&&<small>跟随</small>}
            </button>
            <Btn className={n.locked?'':'subtle'} icon={n.locked?Lock:Unlock} label={(n.locked?'解锁 ':'锁定 ')+n.name}
              disabled={w.frozen} onClick={()=>w.stage([{op:'lock',id:n.id,value:!n.locked}],(n.locked?'解锁 ':'锁定 ')+n.name)}/>
            <Btn className={n.visible?'subtle':''} icon={n.visible?Eye:EyeOff} label={(n.visible?'隐藏 ':'显示 ')+n.name}
              disabled={w.frozen||n.locked} onClick={()=>w.stage([{op:'replace',node:{...n,visible:!n.visible}}],(n.visible?'隐藏 ':'显示 ')+n.name)}/>
          </div>
        })}
      </div>)}
      {!groups.size&&(find?<Empty icon={Search} title="没有匹配的对象"/>:
        <Empty icon={FolderTree} title="场景还是空的">描述你想要的地方<br/>或去素材库挑一件东西</Empty>)}
    </div>
    <div className="sideEnd"><small>画面里有 {w.site?.objects.length??0} 件物品</small>
      <Btn icon={Focus} label="聚焦物件 F" onClick={()=>w.view.frame(w.first)}/></div>
  </>
}
type Credit={id:string,name:string,kind:string,authors:string[],license:string,source:string}
type QueryImage={subject:string,englishName:string,materials:string,features:string,hits?:ImageMatch[],photo?:string,box?:ImageBox}
function searchable(s:string){return norm(s).normalize('NFKC').replace(/[\s_,，.-]+/g,'')}
function similarity(terms:string[],fields:string[]){
  const keys=fields.map(searchable).filter(Boolean)
  // Rank exact bilingual labels first. A partial shared name can identify
  // alternatives, but must not auto-select or import an object.
  return Math.max(0,...terms.map(searchable).filter(Boolean).flatMap(t=>keys.map(k=>
    t===k?1:t.includes(k)||k.includes(t)?Math.min(t.length,k.length)/Math.max(t.length,k.length):0)))
}
function Library({w}:Props){
  const [find,set]=useState(''),[cat,choose]=useState('')
  const [picture,match]=useState<QueryImage>()
  const [crop,showCrop]=useState(false)
  const [credits,index]=useState(new Map<string,Credit>())
  const canRead=!!(w.status?.local&&w.status.ready&&w.status.vision)
  const canSee=w.status?.search||canRead
  useEffect(()=>{
    const controller=new AbortController()
    fetch('./data/credits.json',{signal:controller.signal}).then(r=>r.json()).then((rows:Credit[])=>{
      index(new Map(rows.filter(c=>c.kind==='models').map(c=>[c.id,c])))
    }).catch(()=>{if(!controller.signal.aborted)w.warn('暂时无法检索内置模型的作者和原名。')})
    return ()=>controller.abort()
  },[w])
  const byImage=(file:File)=>w.run('本机识别物件',async()=>{
    if(!canSee)throw Error('以图查找需要本机视觉模型。')
    const image=(await imageCanvas(file,960)).toDataURL('image/jpeg',.92)
    set('');choose('')
    if(w.status?.search){
      try{
        const [hits]=await w.searchImage(image)
        match({subject:'外形相似的款式',englishName:'',materials:'',features:'按图片和模型的外形排序，点一件试放',hits,photo:image})
        return
      }catch(e){
        if(!canRead||e instanceof Error&&e.name==='AbortError')throw e
        w.notice('外形比对暂时不可用，改用本机识别的物品名称查找。')
      }
    }
    const observation=await observe(async (payload,signal)=>{
      const res=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload),signal,redirect:'error'})
      const value=await res.json()
      if(!res.ok)throw Error(value.error)
      return value
    },{board:{id:'lookup',name:'素材检索',role:'asset',angle:''},image},AbortSignal.timeout(120000))
    match({...JSON.parse(observation.observation!),photo:image})
  })
  const custom=new Map(w.doc.assets.map(a=>[a.id,a]))
  const proposed=w.preview?.diff.fields.includes('assets')&&!w.compare
    ?w.doc.assets.find(a=>!w.session.world.assets.some(old=>old.id===a.id)):undefined
  const describe=(item:Item,variant?:number,rank?:number)=>{
    const own=custom.get(item.id),credit=credits.get(item.id)
    const labels=[item.name,item.id,credit?.name??'',...(own?.tags??[])]
    const more=[item.category,own?.source??credit?.source??'',own?.license??credit?.license??'',
      ...(credit?.authors??[]),item.variants?item.variants.length+'种变体':'']
    const score=rank??(picture?similarity([picture.subject,picture.englishName],labels):1)
    const terms=find.trim().split(/[\s，,]+/).map(searchable)
    const matches=terms.every(t=>[...labels,...more].some(v=>searchable(v).includes(t)))
    const title=[item.name,item.height+' m',...more].filter(Boolean).join(' · ')
    return {item,variant,score:matches?score:0,title}
  }
  const catalog=w.items,items=[...catalog.values()]
  const list=picture?.hits&&!proposed?picture.hits.flatMap(({id,variant,score})=>{
    const item=catalog.get(id)
    return item&&(!cat||item.category===cat)?[describe(item,variant,score)]:[]
  }).filter(r=>r.score>0).slice(0,12):items.filter(i=>proposed?i.id===proposed.id:!cat||i.category===cat)
    .map(item=>describe(item)).filter(row=>proposed||row.score>0).sort((a,b)=>b.score-a.score)
  return <>
    <div className="pad hrow"><SearchBar value={find} hint="找素材、标签、作者" set={set}/>
      <FileButton icon={FileImage} label={canSee?'本机以图查找':'以图查找需要本机视觉模型'} accept="image/png,image/jpeg,image/webp" disabled={!canSee||w.frozen} choose={byImage}>以图找</FileButton></div>
    {picture&&!proposed&&<div className="modelMatch">
      {picture.hits?<button className="pickRegion" disabled={w.frozen} onClick={()=>showCrop(true)}>
        <img src={picture.photo} alt=""/><span>{picture.box?'重新框选':'框选物件'}</span></button>:
        <span title={picture.features}>{picture.subject}</span>}
      {crop&&picture.photo&&<ImageRegion image={picture.photo} box={picture.box} close={()=>showCrop(false)} choose={box=>{
        showCrop(false)
        w.run('比对物件外形',async()=>{
          const [hits]=await w.searchImage(picture.photo!,box)
          set('');choose('');match({...picture,hits,box})
        })
      }}/>}
      <Btn label="取消以图查找" icon={X} onClick={()=>match(undefined)}/>
    </div>}
    <div className="hrow quick">
      <FileButton icon={FileUp} label="导入 GLB" accept=".glb" choose={w.uploadAsset} disabled={w.frozen}>导入</FileButton>
      <Btn icon={Sparkles} label="生成素材" onClick={()=>w.popup('generate')} disabled={w.frozen}>生成素材</Btn>
    </div>
    <Btn className="favoriteShelf" icon={Heart} label="我的搭配" disabled={w.frozen} onClick={w.favorites.browse}>我的搭配{w.favorites.tiles.length?' · '+w.favorites.tiles.length:''}</Btn>
    <div className="cats">{['',...new Set(items.map(i=>i.category))].map(c=>
      <button key={c} onClick={()=>choose(c)} className={c===cat?'active':''}>{c||'全部'}</button>)}</div>
    <div className="scroll extend">
      {proposed&&<div className="modelMatch modelReview">
        <strong>{proposed.name}</strong><small>{proposed.source} · {proposed.license}</small>
        <small>{proposed.height} m · 确认后可在场景中放置</small>
      </div>}
      <div className="gallery">{list.map(({item,title,variant})=>
        <button key={item.id+'-'+variant} onClick={()=>w.useAsset(item,variant)} className={w.hand?.body.kind==='prop'&&w.hand.body.asset===item.id&&(w.hand.body.variant??0)===(variant??0)?'chosen':''}
          title={title+' · '+(w.selection.stroke?.surface?'替换选中物件':w.selection.stroke?'沿笔迹摆放':'点击后放到场景中')} disabled={w.frozen}>
          <Thumbnail w={w} id={item.id} variant={variant}/><span className="tileName">{item.name}{item.variants&&variant!==undefined?' · 第 '+(variant+1)+' 款':''}</span>
        </button>)}</div>
      {!list.length&&<Empty icon={PackageOpen} title="没找到这样的素材">{picture?'清空文字筛选，或换一张主体清晰的图片。':'试试更短的名字，或导入自己的模型。'}</Empty>}
    </div>
    <div className="sideEnd"><small>{picture?.hits?'相似款式 · ':''}{list.length} 件 · {w.selection.stroke?.surface?'点击替换选中模型':w.selection.stroke?'点击铺到画过的地方':'点击后在场景里放置'}</small></div>
  </>
}
function BoardList({w}:Props){
  return <>
    <div className="hrow pad boardActions">
      <FileButton label="添加参考图片" icon={ImagePlus} choose={w.uploadBoard} accept="image/png,image/jpeg,image/webp" disabled={w.frozen}>添加图片</FileButton>
      <Btn label="用当前机位截取参考图" icon={Camera} onClick={()=>w.uploadBoard()} disabled={w.frozen}>拍摄</Btn>
    </div>
    <div className="scroll extend boardList">
      {w.doc.boards.map(b=><article key={b.id} className={w.selectedBoard===b.id?'chosen':''}>
        <button className="photo" title={b.name} onClick={()=>w.useBoard(b)}>
          <Photo blob={w.files.get(b.hash)}/><span>{roles[b.role]}</span>
        </button>
        <div className="hrow">
          <button className="check" aria-label={'使用参考图 '+b.name} aria-pressed={w.refs.has(b.id)}
            onClick={()=>w.toggleRef(b.id)} disabled={w.frozen}>{w.refs.has(b.id)&&<Check size={12}/>}</button>
          <b>{b.name}</b><Btn label="参考图设置" icon={Ellipsis} disabled={w.frozen} onClick={()=>w.editBoard(b)}/>
        </div>
        {b.angle&&<small>{b.angle}</small>}
      </article>)}
      {!w.doc.boards.length&&<Empty icon={Images} title="想参考哪张图？">放入草图、风景或物件照片。勾选的图片会和下一句话一起使用。</Empty>}
    </div>
    <div className="sideEnd"><small>{w.refs.size} 张参考图将用于下次指令</small></div>
  </>
}
