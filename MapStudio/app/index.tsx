import { useEffect, useRef, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDownToLine, ChevronDown, CircleHelp, Download, FilePlus2, FolderOpen, Fullscreen, Maximize, Minimize, Redo2, Save, Undo2, X } from 'lucide-react'
import { Workspace } from './workspace.js'
import { mapEditor } from './director-editor.js'
import { Boxes, Trees, Sun, Route, Images } from 'lucide-react'
import { Btn, FileButton, type Props } from './ui.js'
import { Sources } from './sources.js'
import { Inspector } from './inspector.js'
import { BoardCanvas } from './boards.js'
import { Bars, Dock } from './workbench.js'
import { Dialogs } from './dialogs.js'
import './style.css'

function Header({w}:Props){
  return <header className="top">
    <div className="brand">
      <svg width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path d="M2 23l11-18 8 13h-4L13 11 6 23zm10 0L22 7l9 16H20l-2-3h7l-3-6-6 9zM5 25h23l-2 3H7z" fill="currentColor"/>
      </svg><strong>造境</strong>
    </div>
    <div className="topSep"/>
    <button className="projectTitle" title="在环境面板编辑工程信息" onClick={()=>{w.right='environment';w.changed();requestAnimationFrame(()=>document.querySelector('.inspector .scroll')?.scrollTo({top:9999,behavior:'smooth'}))}}>
      <span>{w.doc.title}</span><ChevronDown size={14}/></button>
    <Btn label="新建工程" icon={FilePlus2} disabled={w.frozen} onClick={()=>w.open()}/>
    <FileButton label="打开工程" accept=".zaojing,.json" icon={FolderOpen} disabled={w.frozen} choose={w.open}/>
    {!w.blank&&!!w.status?.works?.length&&<Btn label="逛逛作品" icon={Images} disabled={w.frozen} onClick={()=>w.popup('works')}/>}
    <div className="topSep"/>
    <Btn label="撤销 Ctrl+Z" icon={Undo2} disabled={w.frozen||!w.session.canUndo} onClick={()=>w.undo()}/>
    <Btn label="重做 Ctrl+Y" icon={Redo2} disabled={w.frozen||!w.session.canRedo} onClick={()=>w.undo(true)}/>
    <span className="spacer"/>
    <nav className="drawerTabs">
      <Btn label="我的物件" icon={Boxes} active={w.drawer==='sources'&&w.left==='scene'} onClick={()=>w.toggleDrawer('sources','scene')}>我的物件</Btn>
      <Btn label="素材库" icon={Trees} active={w.drawer==='sources'&&w.left==='library'} onClick={()=>w.toggleDrawer('sources','library')}>素材库</Btn>
      <Btn label="环境设置" icon={Sun} active={w.drawer==='inspector'&&w.right==='environment'} onClick={()=>w.toggleDrawer('inspector','environment')}>环境</Btn>
      <Btn label="试走" icon={Route} active={w.drawer==='inspector'&&w.right==='traversal'} onClick={()=>w.toggleDrawer('inspector','traversal')}>试走</Btn>
    </nav>
    <span className="spacer"/>
    <Btn label="操作指南" icon={CircleHelp} onClick={()=>w.popup('help')}/>
    <Btn label="净画面 Tab" icon={Maximize} onClick={()=>w.cleanView(true)}/>
    <div className="topSep"/>
    <Btn label="保存工程 Ctrl+S" icon={Save} disabled={w.frozen} onClick={w.save}>保存</Btn>
    <Btn label="导出" icon={Download} className="primary" disabled={w.frozen} onClick={()=>w.popup('export')}>导出</Btn>
  </header>
}

function shortcut(w:Workspace,e:KeyboardEvent){
  if(w.menu||e.isComposing)return
  if((e.target as Element).matches('input,textarea,select,[contenteditable]'))return
  if(e.key==='Tab'||e.key==='Escape'&&w.collapse){
    e.preventDefault();w.cleanView(!w.collapse);return
  }
  if(w.busy||w.lens==='walk')return
  if(w.favorites.hand&&!w.compare&&e.code==='KeyR'&&!e.ctrlKey&&!e.metaKey){
    w.favorites.adjust(0,0,e.shiftKey?15:90);return
  }
  if(w.build&&!w.compare){
    if(e.code==='Escape'&&w.build.page){w.tune(v=>v.page=undefined);return}
    if(e.code==='KeyR'&&!e.ctrlKey&&!e.metaKey){w.tune(b=>b.next.yaw=(b.next.yaw+90)%360);return}
    if(w.build.active&&(e.ctrlKey||e.metaKey)&&(e.code==='KeyZ'||e.code==='KeyY')){
      e.preventDefault()
      const redo=e.shiftKey||e.code==='KeyY'
      if(redo?w.build.canRedo:w.build.count>1)w.rewindPiece(redo)
      return
    }
  }
  if(w.preview){
    if(e.code==='Escape')w.decide(false)
    return
  }
  if(e.ctrlKey||e.metaKey){
    if(e.code==='KeyZ'){w.undo(e.shiftKey);e.preventDefault()}
    if(e.code==='KeyY'){w.undo(true);e.preventDefault()}
    if(e.code==='KeyS'){w.save();e.preventDefault()}
    if(e.code==='KeyD'&&w.first){e.preventDefault();w.action({action:'duplicate',target:'selection'},'复制物件')}
    return
  }
  if(e.key==='Escape'){w.setTool('select');w.select();w.warn('');w.selectedBoard=undefined;w.changed()}
  if(e.key==='Delete'&&w.first)w.remove()
  if(e.code==='KeyF')w.view.frame(w.first)
  const keys={KeyV:'select',KeyG:'move',KeyP:'line',KeyL:'loop',KeyB:'brush'} as const
  if(e.code in keys)w.setTool(keys[e.code as keyof typeof keys])
}
function Studio({w}:Props){
  useSyncExternalStore(w.subscribe,w.snapshot)
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    w.mount(ref.current!).then(()=>{
      if(w.embedded)window.directorEditor=mapEditor(w)
    }).catch(e=>w.warn(e.message))
    const key=(e:KeyboardEvent)=>{if(!w.view?.playing)shortcut(w,e)}
    const paste=(e:ClipboardEvent)=>{
      if(w.view?.playing||w.frozen||w.menu)return
      const file=Array.from(e.clipboardData?.files??[]).find(f=>isModel(f)||f.type.startsWith('image/'))
      if(file){e.preventDefault();drop(file)}
    }
    window.addEventListener('keydown',key)
    window.addEventListener('paste',paste)
    return ()=>{w.view?.dispose();window.removeEventListener('keydown',key);window.removeEventListener('paste',paste)}
  },[w])
  const isModel=(file:File)=>/\.glb$/i.test(file.name)||file.type==='model/gltf-binary'
  const drop=(file?:File)=>{
    if(w.view?.playing||w.frozen||w.menu||!file)return
    if(file.type.startsWith('image/'))w.uploadBoard(file)
    else if(isModel(file))w.uploadAsset(file)
    else w.open(file)
  }
  return <div className={'app'+(w.collapse?' full':'')} data-drawer={w.drawer??''} onDragOver={e=>e.preventDefault()}
      onDrop={e=>{e.preventDefault();drop(e.dataTransfer.files[0])}} data-ready={!!w.site&&!w.busy} data-rev={w.session.revision}>
    <Header w={w}/><Sources w={w}/>
    <main className={'viewport tool-'+w.tool+(w.welcome?' begin':'')+(w.status?.ready?'':' manualMode')}>
      <canvas tabIndex={0} aria-label="三维视口" ref={ref}/>
      {w.board&&!w.collapse&&<BoardCanvas w={w} board={w.board}/>}
      {w.collapse?w.preview?<div className="reviewMini floating">
        <Btn label={w.compare?'返回预览':'对照原版'} disabled={!!w.busy} onClick={w.compareVersion}>{w.compare?'返回预览':'看原版'}</Btn>
        <Btn label="返回确认" icon={Minimize} onClick={()=>w.cleanView(false)}>返回确认</Btn>
      </div>:<Btn label="退出净画面" icon={Minimize} className="leaveFull" onClick={()=>w.cleanView(false)}/>:
        <><Bars w={w}/><Dock w={w}/></>}
    </main>
    <Inspector w={w}/>
    <Dialogs w={w}/>
  </div>
}
const work=new Workspace(window.__directorStudio===true)
createRoot(document.getElementById('root')!).render(<Studio w={work}/>)
