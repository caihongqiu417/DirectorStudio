import {useLayoutEffect,useRef} from 'react'
import {flushSync} from 'react-dom'
import {projectSchema,type Project,type Session} from '../sdk/document.js'
import {openProject} from './files.js'
import {prepare} from './attachments.js'

type Editor={
  save():Promise<Uint8Array>
  open(bytes:Uint8Array):Promise<void>
}
declare global {
  interface Window { __directorStudio?:boolean; directorEditor?:Editor }
}
export const inDirector=window.__directorStudio===true

// Keep the same handle when React redraws. The caller can save immediately
// after awaiting open(), including through a reference it already retained.
export function useDirectorEditor(session:Session,busy:boolean,replace:(next:Project)=>void){
  const live=useRef({session,busy,replace})
  useLayoutEffect(()=>{live.current={session,busy,replace}})
  useLayoutEffect(()=>{
    if(!inDirector)return
    let opening=false
    function check(){
      if(live.current.session.pending)throw Error('请先采用或放弃技能预览')
      if(live.current.busy)throw Error('技能工作台正在处理，请稍后重试')
      return live.current
    }
    const editor:Editor={
      async save(){
        if(opening)throw Error('正在打开技能工程')
        return new TextEncoder().encode(JSON.stringify(projectSchema.parse(check().session.accepted),null,2))
      },
      async open(bytes){
        if(opening)throw Error('正在打开技能工程')
        const {session}=check(),revision=session.revision
        opening=true
        try{
          const file=new File([new Uint8Array(bytes)],'project.skillproject')
          const next=await prepare(await openProject(file))
          const current=check()
          if(current.session!==session||session.revision!==revision)
            throw Error('读取期间工程有新修改，请重新打开')
          flushSync(()=>current.replace(next))
        }finally{opening=false}
      }
    }
    window.directorEditor=editor
    return ()=>{if(window.directorEditor===editor)delete window.directorEditor}
  },[])
}
