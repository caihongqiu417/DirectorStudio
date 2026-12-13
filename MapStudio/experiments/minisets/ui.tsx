import './validation.js'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Archive,ArrowLeftRight,Box,Boxes,Check,Copy,Download,Focus,FolderOpen,
  Layers,Minus,Plus,Redo2,RotateCcw,RotateCw,Scan,Undo2,Upload,X} from 'lucide-react'
import {Session,blank,supportSurfaces,type World,type XZ,type Proposal} from '../../sdk/index.js'
import {clean,download,openProject,referenced,saveProject,type Project} from '../../app/files.js'
import {assemblyBytes} from '../../app/project-layers.js'
import {Tabletop} from './view.js'
import {byWords,capture,groupHere,isMiniGroup,miniSite,placeCard,putProp,readCard,splitHere,stage,type Plan} from './sdk.js'
import './ui.css'

type Doc={session:Session,project:Project,manifest?:unknown}
type Card={project:Project,cover:string}
type Review={label:string,project:Project,ids:string[],notes:string[],accept:()=>void|Promise<void>,
  cancel?:()=>void,focus?:boolean}
const make=(project:Project):Doc=>{
  const data=assemblyBytes(project.extensions)
  return {session:new Session(project.world),project,manifest:data?JSON.parse(new TextDecoder().decode(data)):undefined}
}
function fresh(terrain:'plane'|'hills'|'dunes'){
  const w=blank(({plane:'空白石坪',hills:'缓坡草地',dunes:'沙丘'})[terrain])
  w.terrain={...w.terrain,form:terrain,ground:terrain==='plane'?'paving':terrain==='hills'?'meadow':'sand',
    relief:terrain==='plane'?0:terrain==='hills'?1.6:3}
  return make({world:w,media:new Map()})
}
const format=(v:number)=>Number(v.toFixed(3))
const bundle=(p:Project)=>saveProject(p.world,p.media,p.extensions)
const openShelf=()=>new Promise<IDBDatabase>((ok,no)=>{
  const r=indexedDB.open('zaojing-minisets',1)
  r.onupgradeneeded=()=>r.result.createObjectStore('cards')
  r.onsuccess=()=>ok(r.result)
  r.onerror=()=>no(r.error)
})
async function storage(card?:Card,remove=false){
  const db=await openShelf()
  try{
    return await new Promise<Card[]>((ok,no)=>{
      const tx=db.transaction('cards',card?'readwrite':'readonly')
      const store=tx.objectStore('cards')
      if(card){
        const key=card.project.world.id
        if(remove)store.delete(key)
        else store.add(card,key)
      }
      const all=store.getAll()
      tx.oncomplete=()=>ok(all.result)
      tx.onabort=()=>no(Error('本机没有存下这张卡，请检查是否已存在或空间不足。'))
    })
  }finally{db.close()}
}

function App(){
  const [doc,setDoc]=useState(()=>fresh('plane')),session=doc.session
  const [history,setHistory]=useState<{back:Doc[],forward:Doc[]}>({back:[],forward:[]})
  const [review,setReview]=useState<Review>(),[original,setOriginal]=useState(false)
  const [ids,select]=useState<string[]>([]),[cards,setCards]=useState<Card[]>([])
  const [shelfAction,shelfUndo]=useState<{card:Card,remove:boolean}>()
  const previousCamera=useRef<(()=>void)|null>(null)
  const [asset,choose]=useState(''),[card,setCard]=useState<Card>()
  const [angle,rotateInput]=useState('0'),[coords,input]=useState(['0','0'])
  const yaw=Number(angle),point:XZ=[Number(coords[0]),Number(coords[1])]
  const move=(p:XZ)=>input(p.map(v=>String(format(v))))
  const turn=(v:number)=>rotateInput(String(v))
  const [name,rename]=useState('我的小景'),[command,write]=useState('')
  const [tab,page]=useState('常用'),[busy,wait]=useState(false),[ready,setReady]=useState(false)
  const [error,warn]=useState(''),[message,tell]=useState('选一件小物，再点地面试放。')
  const [icons,setIcons]=useState<Record<string,string>>({})
  const focusOnce=useRef(false)
  const canvas=useRef<HTMLCanvasElement>(null),stageView=useRef<Tabletop|null>(null)
  const open=useRef<HTMLInputElement>(null),importCard=useRef<HTMLInputElement>(null)
  const site=useMemo(()=>miniSite(session.world,doc.manifest),[session.world,doc.manifest])
  const current={...doc.project,world:session.world}
  const showing=review&&!original?review.project:current
  const shown=review&&!original?review.ids:ids
  const nodes=current.world.nodes,one=ids.length===1?nodes.find(n=>n.id===ids[0]):undefined
  const all=nodes.filter(n=>site.byId.has(n.id)&&['shape','light','prop'].includes(n.body.kind))
  const active=asset?site.library.get(asset):undefined
  const selected=active?.name??card?.project.world.title
  const top=one&&!one.group&&supportSurfaces(one,site.library).length>0
  const common=['teatable','stool','jar','bowl','lanternOil','vase','crate','basket','books','desk','generator','boxes']
  const list=tab==='常用'?common.map(id=>site.library.get(id)!):[...site.library.values()].filter(i=>i.category===tab)
  const locked=!!review||busy
  const run=(fn:()=>unknown)=>{
    if(busy)return
    warn('')
    try{
      const p=fn()
      if(p instanceof Promise){
        wait(true)
        p.catch(e=>warn(e.message)).finally(()=>wait(false))
      }
    }catch(e){warn((e as Error).message)}
  }

  useEffect(()=>{
    stageView.current=new Tabletop(canvas.current!)
    storage().then(setCards).catch(()=>warn('浏览器没有开放本地作品架。'))
  },[])
  useEffect(()=>{
    const view=stageView.current!
    let stopped=false
    setReady(false)
    const bytes=assemblyBytes(showing.extensions)
    Promise.resolve().then(()=>view.show(showing.world===session.world?site:
      miniSite(showing.world,bytes?JSON.parse(new TextDecoder().decode(bytes)):undefined),showing.media,
      shown,focusOnce.current&&!original)).then(()=>{if(!stopped){setReady(true);focusOnce.current=false}})
      .catch(e=>{if(!stopped)warn('无法显示这版，未写入。'+e.message)})
    return ()=>{stopped=true}
  },[showing.world,shown.join(','),original])
  const iconKey=(id:string)=>current.world.assets.find(a=>a.id===id)?.hash??id
  useEffect(()=>{
    let stop=false
    const load=async()=>{
      for(const item of list){
        if(stop)return
        const key=iconKey(item.id)
        if(icons[key])continue
        try{
          const url=await stageView.current!.tile(site,current.media,item.id)
          if(!stop)setIcons(prev=>({...prev,[key]:url}))
        }catch{if(!stop)warn('无法加载「'+item.name+'」。')}
      }
    }
    void load()
    return ()=>{stop=true}
  },[tab,doc])
  const inspect=(r:Review)=>{
    previousCamera.current=r.focus?stageView.current!.bookmark():null
    focusOnce.current=!!r.focus;setOriginal(false);setReview(r);setReady(false)
  }
  const preview=(p:Proposal,next:string[],notes:string[],project=current,focus=false)=>{
    inspect({label:(p.mode==='undo'?'撤销 · ':p.mode==='redo'?'重做 · ':'')+p.label,ids:next,
      project:{...project,world:p.world},notes,focus,
      accept:()=>{
        session.approve(p.id)
        doc.project={...project,world:session.world}
        select(next.filter(k=>p.world.nodes.some(n=>n.id===k)))
        if(p.mode==='edit')setHistory(h=>({...h,forward:[]}))
        if(!card)choose('')
      },cancel:()=>session.discard(p.id)})
  }
  const propose=(p:Plan,project=current,focus=false)=>{
    const next=stage(session,p,doc.manifest)
    preview(next,p.ids,p.notes,project,focus)
  }
  const changeDoc=(next:Doc,label:string,mode:'new'|'back'|'forward'='new')=>{
    inspect({label,project:{...next.project,world:next.session.world},ids:[],focus:true,
      notes:['保留本机作品架','切换后可以撤销'],accept:()=>{
        setHistory(({back,forward})=>mode==='back'?{back:back.slice(0,-1),forward:[...forward,doc]}:
          {back:[...back,doc],forward:mode==='forward'?forward.slice(0,-1):[]})
        setDoc(next);select([]);choose('');setCard(undefined);move([0,0]);turn(0)
      }})
  }
  const undo=(forward:boolean)=>{
    if(forward?session.canRedo:session.canUndo){
      const p=forward?session.redo():session.undo()
      preview(p,[...p.diff.added,...p.diff.modified],[])
    }else changeDoc((forward?history.forward:history.back).at(-1)!,forward?'再次切换工程':'返回上一份工程',forward?'forward':'back')
  }
  const confirm=async()=>{
    const r=review!
    await r.accept()
    setReview(undefined);tell('已确认 · '+r.label)
  }
  const discard=()=>{
    focusOnce.current=false;previousCamera.current?.();review?.cancel?.();setReview(undefined);setOriginal(false);tell('已放弃，工程没有变化。')
  }
  const chooseCard=(c:Card)=>{
    page('作品卡');setCard(c);choose('');select([]);turn(0);warn('');tell('点地面，或填坐标试放整组。')
  }
  const saveCard=async(record:Card,remove=false)=>{
    const all=await storage(record,remove)
    setCards(all)
    if(remove)setCard(undefined)
    else chooseCard(all.find(c=>c.project.world.id===record.project.world.id)!)
    shelfUndo({card:record,remove:!remove})
    previousCamera.current?.()
  }
  const shelfReview=(c:Card,remove:boolean)=>inspect({
    label:(remove?'从作品架移除':'恢复')+'「'+c.project.world.title+'」',
    project:c.project,ids:c.project.world.nodes.map(n=>n.id),focus:true,
    notes:['不影响工程中的副本','本页可撤回最近一次作品架操作'],accept:()=>saveCard(c,remove)
  })
  const collect=(project:Project)=>{
    if(project.extensions?.size)throw Error('含额外制作附件，请先打开工程再选物件。')
    const world=readCard(project.world)
    if(cards.some(c=>c.project.world.id===world.id))throw Error('这张卡已在作品架。')
    const saved={world,media:referenced(world,project.media)}
    inspect({label:'收藏「'+world.title+'」',project:saved,ids:world.nodes.map(n=>n.id),focus:true,
      notes:['只存入本机作品架','原工程位置不变'],accept:async()=>{
        const record={project:saved,cover:stageView.current!.snapshot()}
        await saveCard(record)
      }})
  }
  const drop=(at:XZ,parent?:string)=>{
    if(!parent&&(!angle||coords.some(c=>!c)))throw Error('请填好落点和转角。')
    move(at)
    if(card){
      const media=new Map([...current.media,...card.project.media])
      const p=placeCard(site,card.project.world,at,yaw,new Set(media.keys()))
      propose(p,{...current,media},true)
    }else if(asset)propose(putProp(site,asset,at,yaw,parent))
    else throw Error('请先选一件小物或一张卡。')
  }
  const pick=(id:string,multi=false)=>{
    const n=all.find(n=>n.id===id)
    if(!n){select([]);return}
    select(multi?ids.includes(id)?ids.filter(i=>i!==id):[...ids,id]:[id])
    choose('');setCard(undefined);warn('')
  }
  useEffect(()=>{
    stageView.current!.pick=(id,p,multi)=>{
      if(!locked&&ready)run(()=>{
        if(id&&asset&&!multi&&supportSurfaces(site.byId.get(id),site.library).length)drop(p,id)
        else if(id&&all.some(n=>n.id===id))pick(id,multi)
        else if(selected)drop(p)
        else {move(p.map(format) as XZ);select([]);tell('已选落点，选件小物来试试。')}
      })
    }
  })
  const openFile=(file:File,asCard:boolean)=>run(async()=>{
    const project=await openProject(file)
    if(asCard)collect(project)
    else changeDoc(make(project),'打开「'+project.world.title+'」')
  })
  const group=one?.group
  const desc=shown.length?shown.length+' 件':''
  return <main data-ready={ready&&!busy} data-preview={!!review}>
    <header>
      <h1><Boxes size={26}/> 小景工坊</h1><span className="sep"/><b>{current.world.title}</b>
      <small>{nodes.length} 件</small>
      <nav>
        <button disabled={locked||!session.canUndo&&!history.back.length} onClick={()=>run(()=>undo(false))}><Undo2/>撤销</button>
        <button disabled={locked||!session.canRedo&&!history.forward.length} onClick={()=>run(()=>undo(true))}><Redo2/>重做</button>
        <select aria-label="新建地形" value="" disabled={locked} onChange={e=>{
          const next=fresh(e.target.value as 'plane'|'hills'|'dunes')
          run(()=>changeDoc(next,'新建「'+next.session.world.title+'」'))
        }}><option value="" disabled>＋ 新地形</option><option value="plane">空白石坪</option><option value="hills">缓坡草地</option><option value="dunes">沙丘</option></select>
        <button disabled={locked} onClick={()=>open.current!.click()}><FolderOpen/>打开工程</button>
        <button className="accent" disabled={busy} onClick={()=>run(async()=>download(await bundle(current),clean(current.world.title)+'.zaojing'))}><Download/>保存工程</button>
        {[open,importCard].map((ref,i)=><input hidden key={i} ref={ref} type="file" accept=".zaojing,.json" onChange={e=>{
          const f=e.target.files?.[0];if(f)openFile(f,i===1);e.target.value=''
        }}/>)}
      </nav>
    </header>
    <aside className="left">
      <div className="tabs">
        <button className={tab!=='作品卡'?'on':''} disabled={locked} onClick={()=>{page('常用');setCard(undefined)}}><Box/>小物库</button>
        <button className={tab==='作品卡'?'on':''} disabled={locked} onClick={()=>{page('作品卡');choose('')}}><Archive/>作品卡 {cards.length}</button>
      </div>
      {tab==='作品卡'?<>
        <button className="wide" disabled={locked} onClick={()=>importCard.current!.click()}><Upload/>导入作品卡</button>
        {shelfAction&&<button disabled={locked} onClick={()=>run(()=>shelfReview(shelfAction.card,shelfAction.remove))}>
          <Undo2/>{shelfAction.remove?'撤回收藏':'恢复刚移除的卡'}</button>}
        <div className="shelf">{!cards.length&&<p>先在场景里选几件物品，再点「存成作品卡」。</p>}
        {cards.map(c=><article key={c.project.world.id}>
          <button disabled={locked} className={'cover '+(card===c?'on':'')} onClick={()=>chooseCard(c)}>
            <img src={c.cover}/>{c.project.world.title} · {c.project.world.nodes.length} 件
          </button>
          <div className="row"><button onClick={()=>run(async()=>download(await bundle(c.project),clean(c.project.world.title)+'.卡.zaojing'))}><Download/>导出卡</button>
          <button disabled={locked} onClick={()=>run(()=>shelfReview(c,true))}>移除</button></div>
        </article>)}</div>
      </>:<>
      <select value={tab} aria-label="小物分类" disabled={locked} onChange={e=>page(e.target.value)}>
        {['常用',...new Set([...site.library.values()].map(i=>i.category))].map(k=><option key={k}>{k}</option>)}
      </select>
      <div className="tiles">{list.map(item=><button key={item.id} disabled={locked} data-asset={item.id}
        className={asset===item.id?'on':''} onClick={()=>{choose(item.id===asset?'':item.id);setCard(undefined);warn('');tell('点地面试放，也可以直接点一张桌子放在上面。')}}>
        {icons[iconKey(item.id)]?<img src={icons[iconKey(item.id)]}/>:<i/>}{item.name}
      </button>)}</div></>}
      <section className="place">
        <h2>{selected||'选择一件小物'}{selected&&<button disabled={locked} aria-label="取消放置" onClick={()=>{choose('');setCard(undefined)}}><X/></button>}</h2>
        <div className="row coord">{['X 米','Z 米'].map((k,i)=><label key={k}>{k}<input type="number" step=".1" aria-label={k} value={coords[i]}
          disabled={locked} onChange={e=>{const p=[...coords];p[i]=e.target.value;input(p)}}/></label>)}</div>
        <div className="row spin">
          <button aria-label="右转 45 度" disabled={locked} onClick={()=>turn(yaw-45)}><RotateCw/></button>
          <input aria-label="旋转角度" type="number" step="15" value={angle} disabled={locked} onChange={e=>rotateInput(e.target.value)}/>°
          <button aria-label="左转 45 度" disabled={locked} onClick={()=>turn(yaw+45)}><RotateCcw/></button>
        </div>
        <button className="wide primary" disabled={!selected||locked} onClick={()=>run(()=>drop(point))}><Copy/>{card?'试放整组':'试放在地面'}</button>
        {asset&&top&&<button className="wide warm" disabled={locked} onClick={()=>run(()=>drop(point,one!.id))}><Plus/>放在{one!.name}上</button>}
      </section>
    </aside>
    <section className="viewer">
      <canvas ref={canvas}/>
      <div className="lens"><button onClick={()=>stageView.current?.home()}><Scan/>回到中心</button>
        <button disabled={!shown.length} onClick={()=>stageView.current?.center(shown)}><Focus/>看近些</button>
        <button onClick={()=>stageView.current?.flip()}><ArrowLeftRight/>看背面</button>
      </div>
      <div className={'badge '+(review?'draft':'')}>{!ready?'正在摆放…':review?original?'原版':'预览 · 未写入':'已确认'} {desc}</div>
      <div className="feedback" aria-live="polite">
        {error&&<div className="error">{error}</div>}
        {review?<section className="review">
          <h2>{review.label}</h2><small>{review.notes.join(' · ')||'确认后才更新工程'}</small>
          <div className="row">
            <button onClick={()=>setOriginal(!original)} disabled={busy}><ArrowLeftRight/>{original?'返回预览':'对照原版'}</button>
            <button disabled={busy} onClick={()=>run(discard)}>放弃</button>
            <button className="primary" disabled={!ready||busy||original} onClick={()=>run(confirm)}><Check/>确认</button>
          </div>
        </section>:<div className="hint">{message}</div>}
      </div>
    </section>
    <aside className="right">
      <h2><Layers/>场景物件 <small>{ids.length} 已选</small></h2>
      <div className="row">
        <button disabled={locked} onClick={()=>select(all.map(n=>n.id))}>全选</button>
        <button disabled={locked} onClick={()=>select([])}>清空选择</button>
      </div>
      <div className="tree">{!all.length&&<p>这里还是空的。<br/>从左边挑第一件物品吧。</p>}
        {all.map(n=><div key={n.id} className={'member '+(ids.includes(n.id)?'on':'')} data-piece={n.id}>
          <input type="checkbox" aria-label={'勾选'+n.name} checked={ids.includes(n.id)} disabled={locked} onChange={()=>pick(n.id,true)}/>
          <button disabled={locked} onClick={()=>pick(n.id)}>{n.rest?'↳ ':''}{n.name}
            <small>{n.rest?'在'+site.byId.get(n.rest)?.name+'上':n.group?n.group.split(' #')[0]:n.locked?'已锁定':'独立'}</small>
          </button>
        </div>)}</div>
      {one&&<section className="adjust">
        <h2>{one.name}<small>{site.byId.get(one.id)!.position.map(format).join(' / ')} 米</small></h2>
        {group?<><p>{group.split(' #')[0]}</p>
          <button className="wide" disabled={locked} onClick={()=>select(nodes.filter(n=>n.group===group).map(n=>n.id))}>选中整组</button>
          <button className="wide" disabled={locked||!isMiniGroup(group)} onClick={()=>run(()=>propose(splitHere(site,one.id)))}><Minus/>拆开这组</button>
        </>:<>
          <small>东为 +X，南为 +Z</small>
          <form onSubmit={e=>{e.preventDefault();run(()=>propose(byWords(site,one.id,command)))}}>
            <input value={command} disabled={locked} onChange={e=>write(e.target.value)} placeholder="向东 3 厘米 / 左转 15 度"/>
            <button className="wide" disabled={locked||!command}>试调这一件</button>
          </form>
        </>}
      </section>}
      <section className="make">
        <h2><Boxes/>我的组合</h2>
        <input aria-label="作品名称" value={name} maxLength={80} disabled={locked} onChange={e=>rename(e.target.value)}/>
        <button className="wide" disabled={locked||ids.length<2} onClick={()=>run(()=>propose(groupHere(site,ids,name)))}>在原地成组</button>
        <button className="wide primary" disabled={locked||ids.length<2} onClick={()=>run(()=>collect({world:capture(site,ids,name),media:current.media}))}><Archive/>存成作品卡</button>
      </section>
    </aside>
    <footer>拖动旋转视角　·　右键平移　·　滚轮缩放　·　按住 Shift 多选<span>米制　/　保存只含已确认内容</span></footer>
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)
