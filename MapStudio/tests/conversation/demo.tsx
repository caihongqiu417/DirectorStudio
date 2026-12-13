/** Standalone integration fixture. All document and viewport actions go through
 * the real workbench. The recording fixture never starts a model server. */
import {useEffect,useRef,useSyncExternalStore} from 'react'
import {createRoot} from 'react-dom/client'
import {Box, Download, FolderOpen, Lasso, Map, Mountain, MousePointer2, Rotate3d} from 'lucide-react'
import {Workspace, kinds} from '../../app/workspace.js'
import {ConversationDock} from '../../app/conversation/index.js'
import type {Provider} from '../../sdk/index.js'
import '../../app/style.css'
import './demo.css'

const localOnly:Provider=async()=>{throw Error('演示未连接模型，这个要求需要完整规划器。')}
function Fixture({w}:{w:Workspace}){
  useSyncExternalStore(w.subscribe,w.snapshot)
  const canvas=useRef<HTMLCanvasElement>(null)
  const picker=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    void w.mount(canvas.current!).catch(e=>w.warn(e.message))
    // Freeze wind between edits during software rendering. Orbit, picking
    // and scene changes still cause fresh draws and are recorded in real time.
    if(location.search==='?record')w.view.paused=true
    return ()=>w.view.dispose()
  },[w])
  const busy=!!w.busy||!w.site
  const frozen=busy||!!w.preview
  const opposite=()=>{
    const {eye,target,...rest}=w.view.view()
    w.view.look({...rest,target,eye:[target[0]*2-eye[0],eye[1],target[2]*2-eye[2]]})
  }
  const diff=w.preview?.diff
  return <div className="turn-demo" data-ready={!busy} data-count={w.session.world.nodes.length}
      data-version={w.session.revision} data-preview={w.preview?.id??''} data-original={w.compare}>
    <header className="top">
      <div className="brand"><Mountain size={23}/><strong>造境</strong></div><div className="topSep"/>
      <span>{w.doc.title}</span>
      <span className="spacer"/>
      <small>本地编辑 · 模型未连接</small><div className="topSep"/>
      <input hidden type="file" ref={picker} accept=".zaojing,.json" aria-label="工程文件" onChange={event=>{
        const file=event.target.files?.[0]
        if(file&&!w.frozen)void w.open(file)
        event.target.value=''
      }}/>
      <button className="btn" disabled={frozen} onClick={()=>picker.current?.click()}><FolderOpen size={15}/>打开工程</button>
      <button className="btn primary" disabled={frozen} onClick={w.save}><Download size={15}/>保存工程</button>
    </header>
    <main>
      <canvas ref={canvas} tabIndex={0} aria-label="三维视口"/>
      <div className="turn-tools">
        <button className="btn" disabled={frozen} aria-pressed={w.tool==='select'} onClick={()=>w.setTool('select')}>
          <MousePointer2 size={15}/>点选</button>
        <button className="btn" disabled={frozen} aria-pressed={w.tool==='loop'} onClick={()=>w.setTool('loop')}><Lasso size={15}/>圈选</button>
        <div className="topSep"/>
        <button className="btn" disabled={busy} onClick={()=>w.setLens(w.lens==='map'?'orbit':'map')}><Map size={15}/>{w.lens==='map'?'透视':'俯视'}</button>
        <button className="btn" disabled={busy||w.lens==='map'} onClick={opposite}><Rotate3d size={15}/>转到背面</button>
        <button className="btn" disabled={busy} onClick={()=>w.view.frame(w.first)}>{w.first?'靠近所选':'重置视角'}</button>
        {(w.first||w.selection.stroke||w.selection.hit)&&<button className="btn" disabled={frozen}
          onClick={()=>w.select()}>清空选择</button>}
      </div>
      <footer>
        {w.busy||w.toast||'右键环绕 · 滚轮缩放'}
        <span className="spacer"/>{w.selection.stroke?'已圈选':w.first?'已选中 '+w.selection.ids.length+' 件':''}
        <span>{w.doc.terrain.span} 米 × {w.doc.terrain.span} 米</span>
      </footer>
    </main>
    <aside>
      <div className="turn-list-title"><Box size={17}/>场景物件<span className="spacer"/>
        <small>{w.compare?'原版':diff?'预览':'已确认'} · {w.doc.nodes.length} 件</small></div>
      <div className="turn-list">
        {!w.doc.nodes.length&&<p>从空地开始，先说说你想看到什么。</p>}
        {w.doc.nodes.map(n=><button className="btn" key={n.id} data-node={n.id} disabled={frozen} aria-pressed={w.selection.ids.includes(n.id)}
          onClick={e=>w.select(n.id,e.shiftKey)}>
          <small>{kinds[n.body.kind]}</small>{n.name}<span className="spacer"/>
          {diff&&!w.compare&&(diff.added.includes(n.id)?'新增':diff.modified.includes(n.id)?'修改':'')}
        </button>)}
      </div>
      {w.pendingProject?<div className="zj-turn">
        <strong>{w.preview?.label}</strong>
        {w.warning&&<div role="alert">{w.warning}</div>}
        <div className="zj-row"><button disabled={busy} onClick={w.compareVersion}>{w.compare?'回到预览':'看原版'}</button>
          <button disabled={busy} onClick={()=>w.decide(false)}>取消</button>
          <button className="zj-primary" disabled={busy||w.compare} onClick={()=>w.decide(true)}>确认打开</button></div>
      </div>:<ConversationDock w={w} provider={localOnly}/>}
    </aside>
  </div>
}
createRoot(document.getElementById('root')!).render(<Fixture w={new Workspace()}/>)
