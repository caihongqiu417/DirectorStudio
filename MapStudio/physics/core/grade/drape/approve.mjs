import {createSession} from '../../take.mjs'
import {propose,digest} from './index.mjs'
const need=(ok,msg)=>{if(!ok)throw Error(msg)}
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)

// The host supplies a trusted, locally verified measurement. No project is written here.
export async function review(input,bundle){
  const source=structuredClone(input)
  const {request,version:v,evidence:e,stamp,binary}=structuredClone(bundle)
  const {project,token}=await propose(source,{...request,...v.options})
  const n=source.frames.length
  need(v.options.skin?.actor&&v.options.skin?.stamp===stamp&&stamp===request.stamp&&e.input===stamp&&e.binary===binary&&hash(binary)&&
    hash(e.proof)&&v.proof===e.proof&&e.token===token&&token===v.token&&token!==stamp,'检测记录与本次预览不符')
  need(n>=2&&e.intervals===n-1&&e.rows.length===n&&e.rows.every((r,i)=>r.tick===i&&
    Number.isSafeInteger(r.checks)&&r.checks>=0&&r.flags===0&&Number.isFinite(r.mm)&&r.mm>0)&&
    e.flags===0&&e.checks===e.rows.reduce((n,r)=>n+r.checks,0),'有相交、未决或缺少帧间检测')
  need(v.limited===0&&v.pinError===0&&v.hits.length>0&&v.hits.every((t,i)=>Number.isSafeInteger(t)&&
    t>=0&&t<n&&(!i||v.hits[i-1]<t)),'有求解截断、挂点偏差或缺少触碰')
  const session=createSession(source)
  let head=stamp
  const mode=()=>session.canUndo?'undo':session.canRedo?'redo':'edit'
  function preview(){
    const change=mode()
    const {id}=change==='edit'?session.propose(project):session[change]()
    return {id,mode:change,base:head,target:change==='undo'?stamp:token}
  }
  return {
    get project(){return session.project},
    get hash(){return head},
    preview,
    discard(id){session.discard(id)},
    async confirm(current,{id,base,target,confirm}){
      const actual=await digest(structuredClone(current))
      need(confirm===true&&base===actual&&actual===head&&target===(mode()==='undo'?stamp:token),'请核对当前版本和预览，再明确确认')
      const copy=session.approve(id)
      head=target
      return copy
    }
  }
}
