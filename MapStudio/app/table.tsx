import {useMemo,useState} from 'react'
import {Link2Off,Sparkles,Plus} from 'lucide-react'
import {detach,onSurface,supportSuggestions,type Node} from '../sdk/index.js'
import {Btn,Group,Thumbnail,type Props} from './ui.js'

const sides={any:'自动找空位',left:'左边',right:'右边',center:'中间',front:'前面',back:'后面'}
export function Table({w,node}:Props&{node:Node}){
  const [side,setSide]=useState<keyof typeof sides>('any')
  const [pick,setPick]=useState('')
  const site=w.site
  const links=useMemo(()=>site&&site.world===w.doc&&!node.locked?supportSuggestions(site,node):[],[site,w.doc,node])
  const choices=useMemo(()=>site?onSurface(node,site.library):[],[node,site])
  if(!site||site.world!==w.doc)return null
  const host=node.rest&&site.world.nodes.find(n=>n.id===node.rest)
  const item=choices.find(i=>i.id===pick)??choices[0]
  const children=w.doc.nodes.filter(n=>n.rest===node.id)
  return <>
    {host&&<Group title={'放在 '+host.name+' 上'}>
      <div className="hrow">
        <Btn label="选中下面的物件" onClick={()=>w.select(host.id)}>{host.name}</Btn>
        <Btn label="留在原处" icon={Link2Off} disabled={w.frozen||node.locked} onClick={()=>w.stage([{op:'replace',node:detach(site,node)}],'留在原处，不再跟着移动')}>不再跟随</Btn>
      </div>
    </Group>}
    {!!links.length&&<Group title="保持现在的位置">
      {links.map(link=><button key={link.rest} className="listItem" disabled={w.frozen}
        onClick={()=>w.stage([{op:'replace',node:link}],'跟着下方物件一起移动')}>跟着 {site.byId.get(link.rest!)?.name} 一起移动</button>)}
    </Group>}
    {item&&site.byId.has(node.id)&&!w.selection.stroke&&<Group title="往上摆东西"
      aside={w.status?.ready&&<Btn label="说说要摆什么" active={w.scope==='arrange'} icon={Sparkles} disabled={w.frozen} onClick={()=>{
        w.scope='arrange';w.roadCount=undefined;w.changed()
        document.querySelector<HTMLTextAreaElement>('[aria-label="场景指令"]')?.focus()
      }}>用一句话</Btn>}>
      <div className="hrow topChoice">
        <Thumbnail key={item.id} w={w} id={item.id}/>
        <div><select aria-label="要摆的东西" value={item.id} onChange={e=>setPick(e.target.value)}>
          {choices.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
        <select aria-label="摆在哪里" value={side} onChange={e=>setSide(e.target.value as keyof typeof sides)}>
          {Object.entries(sides).map(([id,text])=><option key={id} value={id}>{text}</option>)}
        </select></div>
      </div>
      <Btn icon={Plus} label="预览摆放" disabled={w.frozen} onClick={()=>w.action({action:'arrange',target:'selection',assets:[item.id],side},'摆上'+item.name)}>预览摆放</Btn>
      {!!children.length&&<div className="onTop">{children.map(n=><button key={n.id} disabled={w.frozen} onClick={()=>w.select(n.id)}>{n.name}</button>)}</div>}
    </Group>}
  </>
}
