import {useState} from 'react'
import {surfaceChoices,type Item} from '../sdk/index.js'
import {Modal,Thumbnail,type Props} from './ui.js'

const name=(item:Item,variant:number)=>item.name+(item.variants?' · 第 '+(variant+1)+' 款':'')
export function RowPicker({w}:Props){
  const [at,select]=useState<number>()
  const row=w.row,site=w.site
  if(!row||!site)return null
  const body=at===undefined?undefined:row.nodes[at].body
  const options=at===undefined?[]:surfaceChoices(site.byId.get(row.parent)!,site.library)
  const preferred=body?.kind==='prop'?body.asset:undefined
  options.sort((a,b)=>Number(b.item.id===preferred)-Number(a.item.id===preferred)||
    Number(!!a.item.variants)-Number(!!b.item.variants))
  return <div className="rowPicks">
    <small>点物件换款</small>
    {row.nodes.map(({body,id},i)=>{
      if(body.kind!=='prop')return null
      const item=site.library.get(body.asset)!,variant=body.variant??0
      return <button key={id} aria-label={'换第 '+(i+1)+' 件 · '+name(item,variant)} onClick={()=>select(i)}>
        <Thumbnail w={w} id={item.id} variant={variant}/>{name(item,variant)}
      </button>
    })}
    {at!==undefined&&<Modal title={'换第 '+(at+1)+' 件 · 点选后重新预览'} close={()=>select(undefined)} wide>
      <section className="gallery repick">{options.map(({item,variant})=>{
        const current=body?.kind==='prop'&&item.id===body.asset&&(body.variant??0)===variant
        return <button key={item.id+'-'+variant} disabled={current} className={current?'chosen':''}
          onClick={()=>w.repick(at,item.id,variant)}>
          <Thumbnail w={w} id={item.id} variant={variant}/>
          <span className="tileName">{name(item,variant)}</span>
        </button>
      })}</section>
    </Modal>}
  </div>
}
