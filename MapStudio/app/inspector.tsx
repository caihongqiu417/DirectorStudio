import { useState } from 'react'
import { Aperture, BookmarkPlus, BoxSelect, Camera, Check, ChevronDown, Copy, Link2Off, Lock, MousePointer2, Scan, Sparkles, Split, Trash2, Unlock } from 'lucide-react'
import { surfaces, detach, relocate, opening, defaultGradeLimit, type Node, type XYZ, type View, type Body, type Op } from '../sdk/index.js'
import { Btn, Empty, Field, Group, Knob, NumberBox, Options, Thumbnail, type Props } from './ui.js'
import { kinds, type Panel } from './workspace.js'
import { Table } from './table.js'
import {groupTitle} from './sets/shelf.js'
import { Traversal } from './traversal.js'
import { X } from 'lucide-react'

const forms={plane:'平原',hills:'丘陵',valley:'山谷',ridge:'山脊',island:'岛屿',shore:'海岸',basin:'盆地',dunes:'沙丘'}
const seasons={spring:'春',summer:'夏',autumn:'秋',winter:'冬'}
const roof={hip:'四坡',gable:'双坡',swept:'飞檐',flat:'平顶',spire:'尖塔',terrace:'露台',open:'露天'}
const frame={timber:'木构',arch:'拱廊',beam:'框架',glass:'玻璃幕墙',colonnade:'柱廊',ruin:'残垣',portal:'宽门高窗'}
const use={road:'道路',bridge:'桥梁',river:'河道',fence:'围栏',wall:'围墙',stairs:'台阶',rail:'护栏'}
const mode={raise:'抬升／下挖',level:'平整',paint:'涂材质',clear:'清除植被',water:'水面',protect:'保护区'}
const shape={box:'方体',cylinder:'柱体',sphere:'球体',cone:'锥体',arch:'拱门',ring:'圆环',extrusion:'轮廓拉伸'}
const tabs:Record<Panel,string>={object:'调整',environment:'环境',camera:'视角',traversal:'通行'}
const title=(key:string)=>({width:'宽度',depth:'进深',height:'高度',floors:'层数',floorHeight:'层高',porch:'门廊进深',
  roof:'屋面',frame:'构造',wall:'立面',trim:'梁柱',tiles:'屋瓦',glow:'窗光',detail:'细节',stepped:'逐层收分',
  entry:'首层通行',use:'用途',surface:'表面',curve:'曲线平滑',border:'边缘构件',solid:'行走碰撞',asset:'模型',shape:'形状',walkable:'可站上去',
  density:'株 / 100㎡',spacing:'最小间距',minScale:'最小缩放',maxScale:'最大缩放',maxSlope:'最大坡度',
  seed:'分布种子',avoidRoads:'避开道路',mode:'笔刷模式',amount:'强度 / 高度',fade:'边缘过渡',
  type:'类型',power:'光强',distance:'作用距离',color:'颜色',cone:'锥角',variant:'变体'} as Record<string,string>)[key]??key
const meters=new Set(['width','depth','height','floorHeight','porch','spacing','amount','fade','distance'])
const advanced=new Set(['seed','minScale','maxScale','maxSlope','stepped','border','solid','variant','curve','detail','cone','fade'])

export function Inspector({w}:Props){
  const id=[w.session.revision,w.doc.id,w.preview?.id,w.compare].join('/')
  return <aside className="pane inspector">
    <nav className="tabs">{(Object.keys(tabs) as Panel[]).map(k=>
      <button key={k} aria-selected={w.right===k} onClick={()=>{w.right=k;w.changed()}}>{tabs[k]}</button>)}
      <Btn label="收起右栏" icon={X} onClick={()=>{w.drawer=undefined;w.changed()}}/></nav>
    {w.right==='traversal'?w.drawer==='inspector'&&w.site&&<Traversal w={w}/>:w.right==='environment'?<Environment key={id} w={w}/>:w.right==='camera'?<Cameras key={id} w={w}/>:<ObjectPanel w={w} key={id+w.first}/>}
  </aside>
}
function Apply({w,disabled=false,onClick,label='预览修改'}:Props&{onClick:()=>void,disabled?:boolean,label?:string}){
  return <div className="commit"><Btn label={label} icon={Scan} className="soft" disabled={disabled||w.frozen} onClick={onClick}>{label}</Btn></div>
}
function Environment({w}:Props){
  const [terrain,land]=useState(w.doc.terrain),[sky,air]=useState(w.doc.sky)
  const [story,tell]=useState(w.doc.story),[name,title]=useState(w.doc.title),[seed,setSeed]=useState(w.doc.seed)
  function changes():Op[]{
    const list:Op[]=[]
    if(sky!==w.doc.sky)list.push({op:'sky',values:sky})
    if(terrain!==w.doc.terrain)list.push({op:'terrain',values:terrain})
    if(story!==w.doc.story||name!==w.doc.title||seed!==w.doc.seed)list.push({op:'info',values:{title:name,story,seed}})
    return list
  }
  return <>
    <div className="scroll extend"><fieldset disabled={w.frozen}>
      <Group title="光照与气氛">
        <div className="timeChoices">{([['清晨',7],['午后',14],['傍晚',17],['夜晚',21]] as const).map(([name,hour])=>
          <Btn key={name} label={name} active={Math.abs(sky.hour-hour)<.5}
            onClick={()=>air({...sky,hour})}>{name}</Btn>)}</div>
        <Knob name="时间" min={0} max={24} step={.1} value={sky.hour} set={hour=>air({...sky,hour})} unit="h"/>
        <Field name="季节"><Options label="季节" value={sky.season} options={seasons} set={season=>air({...sky,season})}/></Field>
        <Knob name="亮度" min={-4} max={4} value={sky.exposure} set={exposure=>air({...sky,exposure})}/>
        <Knob name="冷暖" min={-1} value={sky.warmth} set={warmth=>air({...sky,warmth})}/>
        <Knob name="云量" value={sky.cloud} set={cloud=>air({...sky,cloud})}/>
        <Knob name="雾气" value={sky.haze} set={haze=>air({...sky,haze})}/>
        <Knob name="湿度" value={sky.wet} set={wet=>air({...sky,wet})}/>
        <details><summary>更多光照设置</summary>
          <Knob name="太阳方向" max={360} step={1} value={sky.azimuth} set={azimuth=>air({...sky,azimuth})} unit="°"/>
          <Knob name="日光强度" max={5} value={sky.sun} set={sun=>air({...sky,sun})}/>
          <Knob name="风力" value={sky.wind} set={wind=>air({...sky,wind})}/>
        </details>
      </Group>
      <Group title="地形">
        <Field name="地貌"><Options value={terrain.form} options={forms} set={form=>land({...terrain,form})}/></Field>
        <Field name="边长"><NumberBox value={terrain.span} min={12} max={4096} set={span=>land({...terrain,span})} unit="m"/></Field>
        <Field name="高差"><NumberBox value={terrain.relief} min={0} max={500} set={relief=>land({...terrain,relief})} unit="m"/></Field>
        <Field name="地表"><Options value={terrain.ground} options={surfaces} set={ground=>land({...terrain,ground})}/></Field>
        <Knob name="草量" value={terrain.cover} set={cover=>land({...terrain,cover})}/>
        <Field name="水面"><span className="hrow">
          <input type="checkbox" checked={terrain.water!==null} onChange={e=>land({...terrain,water:e.target.checked?0:null})}/>
          {terrain.water!==null?<NumberBox value={terrain.water} set={water=>land({...terrain,water})} unit="m"/>:<small>未启用</small>}
        </span></Field>
        <details><summary>更多地形参数</summary>
          <Field name="整平门前台阶"><input type="checkbox" aria-label="整平门前台阶" checked={!!terrain.gradeEntries}
            onChange={e=>land({...terrain,gradeEntries:e.target.checked})}/></Field>
          <Field name="山形"><Options value={terrain.profile} options={{weathered:'风化山脊',legacy:'原始尖脊'}} set={profile=>land({...terrain,profile})}/></Field>
          <Field name="陡坡"><Options value={terrain.steep} options={surfaces} set={steep=>land({...terrain,steep})}/></Field>
          <Field name="高处"><Options value={terrain.high} options={surfaces} set={high=>land({...terrain,high})}/></Field>
          <Knob name="尺度频率" value={terrain.frequency} min={.1} max={12} step={.1} set={frequency=>land({...terrain,frequency})}/>
          <Knob name="地形朝向" value={terrain.bearing} max={360} step={1} unit="°" set={bearing=>land({...terrain,bearing})}/>
        </details>
      </Group>
      <Group title="工程信息">
        <Field name="名称"><input value={name} onChange={e=>title(e.target.value)}/></Field>
        <details><summary>随机变化</summary><Field name="种子"><NumberBox value={seed} min={0} step={1} set={setSeed}/></Field></details>
        <textarea aria-label="场景故事" rows={4} placeholder="这里发生过什么？留下会影响场景设计的线索。" value={story} onChange={e=>tell(e.target.value)}/>
      </Group>
    </fieldset></div>
    <Apply w={w} disabled={!changes().length} onClick={()=>w.stage(changes(),'调整环境与场景信息')} label="预览环境"/>
  </>
}

export function Vector({name,value,set}:{name:string,value:XYZ,set:(p:XYZ,index:number)=>void}){
  return <div className="vector"><small>{name}</small><div>{['X','Y','Z'].map((k,i)=>
    <label key={k}><em>{k}</em><NumberBox label={name+k} value={value[i]} set={v=>{const p:XYZ=[...value];p[i]=v;set(p,i)}}/></label>)}</div></div>
}

function ObjectPanel({w}:Props){
  const [draft,edit]=useState(w.selected)
  const [explicitY,markY]=useState(false)
  const sample=w.expanded
  const count=w.selection.ids.length
  if(!count)return <Empty icon={MousePointer2} title="选择场景对象">单击物件查看属性<br/>按住 Shift 可以多选</Empty>
  if(count>1)return <div className="scroll extend"><Group title={'已选择 '+count+' 个对象'}>
    <p>输入指令批量修改，也可以复制或移除选中对象。</p>
    <div className="hrow"><Btn icon={Copy} label="复制所选" disabled={w.frozen} onClick={()=>w.action({action:'duplicate',target:'selection'},'复制所选')}>复制</Btn>
      <Btn icon={Trash2} label="移除所选" disabled={w.frozen} onClick={()=>w.remove()}>移除</Btn></div>
    {w.selection.ids.slice(0,80).map(id=><button className="listItem" key={id} onClick={()=>w.select(id)}>{w.site?.byId.get(id)?.name??id}</button>)}
  </Group></div>
  const flower=sample?.body.kind==='prop'&&w.items.get(sample.body.asset)?.wildflower
  if(!draft&&sample)return <Group title={flower?'这一丛':'散布实例'}>
    {sample.body.kind==='prop'&&<Thumbnail w={w} id={sample.body.asset}/>}
    <h3>{sample.name}</h3><p>{flower?'直接移动或说出改法，只改这一丛。':'可独立提取，也可以直接对它使用移动工具或输入指令。'}</p>
    <Btn icon={Split} label="提取为独立物件" disabled={w.frozen} onClick={()=>w.split(sample.id)}>{flower?'单独编辑这一丛':'提取为独立物件'}</Btn>
    <Btn label="选择散布区域" onClick={()=>w.select(sample.sourceId)}>{flower?'选整片花草':'选择散布区域'}</Btn>
  </Group>
  if(!draft)return <Empty icon={BoxSelect} title="此视图中没有该物件"/>
  const moved=w.site&&w.selected&&draft!==w.selected?relocate(w.site,w.selected,draft,explicitY):draft
  const change=(p:Partial<Node>)=>edit({...draft,...p})
  const b=draft.body
  const assign=(key:string,value:unknown)=>{
    const body={...b,[key]:value} as Body
    if(body.kind==='prop'&&key==='asset'||body.kind==='scatter'&&key==='assets')delete body.variant
    if(body.kind==='path'&&body.use!=='road')delete body.gradeLimit
    if(body.kind==='shape'&&(body.shape!=='box'||!body.walkable))delete body.walkable
    change({body})
  }
  const options:Record<string,Record<string,string>>={wall:surfaces,trim:surfaces,tiles:surfaces,surface:surfaces,roof,frame,use,mode,shape,type:{point:'点光源',spot:'聚光灯'},
    entry:{closed:'封闭',front:'正门开放',through:'前后贯通'},asset:Object.fromEntries([...w.items.values()].map(i=>[i.id,i.name]))}
  const grove=b.kind==='scatter'?b.grove:undefined
  const props=Object.entries(b).filter(([key])=>key!=='grove')
  const entrances=b.kind==='path'&&b.use==='road'?w.doc.nodes.flatMap(n=>{
    if(n.body.kind!=='building'||n.body.entry==='closed'||!n.visible)return []
    const front={value:n.id+'|front',label:n.name+' · 正门'}
    return n.body.entry==='through'?[front,{value:n.id+'|back',label:n.name+' · 后门'}]:[front]
  }):[]
  if(b.kind==='prop'&&b.height===undefined)props.push(['height',w.items.get(b.asset)!.height])
  if(b.kind==='shape'&&b.shape==='box'&&b.walkable===undefined)props.push(['walkable',false])
  return <>
    <div className="scroll extend">
      <Group title={grove?'整片花草':kinds[b.kind]} aside={<div className="hrow">
        <Btn label="聚焦所选" icon={Scan} onClick={()=>w.view.frame(draft.id)}/>
        <Btn icon={draft.locked?Lock:Unlock} label={draft.locked?'解锁':'锁定'} disabled={w.frozen}
          onClick={()=>w.stage([{op:'lock',id:draft.id,value:!draft.locked}],draft.locked?'解锁物件':'锁定物件')}/>
        <Btn icon={Copy} label="复制物件" disabled={w.frozen} onClick={()=>w.action({action:'duplicate',target:'selection'},'复制物件')}/>
        <Btn icon={Trash2} label="移除物件" disabled={draft.locked||w.frozen} onClick={()=>w.remove()}/>
      </div>}>
        <fieldset disabled={draft.locked||w.frozen}>
          <Field name="名称"><input value={draft.name} onChange={e=>change({name:e.target.value})}/></Field>
          <Field name="色调"><input type="color" value={draft.tint} onChange={e=>change({tint:e.target.value})}/></Field>
          <details><summary>分组和备注</summary>
          <Field name="分组"><input value={groupTitle(draft.group)} readOnly={!!w.favorites.grouped}
            title={w.favorites.grouped?'点「拆开这组」后可以换组':undefined} placeholder="按类型" onChange={e=>change({group:e.target.value})}/></Field>
          <textarea aria-label="物件备注" rows={2} value={draft.note} placeholder="道具来历或使用痕迹" onChange={e=>change({note:e.target.value})}/>
          </details>
        </fieldset>
      </Group>
      {draft.body.kind==='prop'&&draft===w.selected&&<Table w={w} node={draft}/>}
      <fieldset disabled={draft.locked||w.frozen}>
        <details className="group"><summary>精确调整位置、方向和大小</summary>
          <Vector name={draft.anchor?'沿路偏移 · m':draft.rest?'相对位置 · m':'位置 · m'} value={draft.position} set={(position,index)=>{
            if(index===1)markY(true)
            change({position})
          }}/>
          {moved!==draft&&<small>移出路面后将落地，预览时 Y 为 {Number(moved.position[1].toFixed(4))} m。手动输入 Y 可指定高度。</small>}
          <Vector name="旋转 · °" value={draft.rotation} set={rotation=>change({rotation})}/>
          <Vector name="缩放" value={draft.scale} set={scale=>change({scale})}/>
          {!draft.rest&&<Field name="高度基准"><Options options={{surface:'相对地面',absolute:'绝对海拔'}} value={draft.snap} set={snap=>change({snap})}/></Field>}
          {draft.anchor&&<>
            <Knob name="沿线位置" value={draft.anchor.t} set={t=>change({anchor:{...draft.anchor!,t}})}/>
            <Field name="侧向偏移"><NumberBox value={draft.anchor.side} unit="m" set={side=>change({anchor:{...draft.anchor!,side}})}/></Field>
            <Btn icon={Link2Off} label="解除关联" onClick={()=>edit(detach(w.site!,draft))}>解除路径关联</Btn>
          </>}
        </details>
        <Group title="外观和大小">
          {b.kind==='building'&&b.frame==='portal'&&<small>
            {b.entry==='closed'?'入口关闭。可在下方打开正门或前后门。':
              '门内可用宽度 '+(opening(b).clear*draft.scale[0]).toFixed(2)+' 米，高度 '+(opening(b).clearance*draft.scale[1]).toFixed(2)+' 米。'}
          </small>}
          {b.kind==='path'&&b.use==='road'&&<>
            <Field name="整平路面">
              <input type="checkbox" aria-label="整平路面" checked={b.gradeLimit!==undefined}
                onChange={e=>assign('gradeLimit',e.target.checked?defaultGradeLimit:undefined)}/>
            </Field>
            {b.gradeLimit!==undefined&&<>
              <Knob name="最大坡度" min={2} max={100} step={1} unit="%" value={Number((100*b.gradeLimit).toFixed(3))}
                set={v=>assign('gradeLimit',v/100)}/>
              <small>水平走 100 米，最多升降 {Number((100*b.gradeLimit).toFixed(3))} 米。两端不动，沿路的地面会跟着变。</small>
            </>}
          </>}
          {b.kind==='path'&&(entrances.length>0||b.door)&&<>
            <Field name="终点接到"><select aria-label="终点接到" value={b.door?b.door.building+'|'+b.door.side:''}
              onChange={e=>{
                const [building,side]=e.target.value.split('|')
                assign('door',building?{building,side}:undefined)
              }}>
              <option value="">自由放置</option>
              {entrances.map(({value,label})=><option key={value} value={value}>{label}</option>)}
            </select></Field>
            {b.door&&<small>终点会跟随门口。选「自由放置」可解除关联。</small>}
          </>}
          {b.kind==='prop'&&<Thumbnail w={w} id={b.asset} variant={b.variant}/>}
          {b.kind==='scatter'&&b.variant!==undefined&&<Thumbnail w={w} id={b.assets[0]} variant={b.variant}/>}
          {grove&&b.kind==='scatter'&&<>
            <div className="plantKinds">{b.assets.map(id=><span key={id}><Thumbnail w={w} id={id}/>{w.items.get(id)?.name}</span>)}</div>
            <Knob name="疏密" max={100} step={1} unit="%" value={Number((100*grove.abundance).toFixed(2))}
              set={v=>assign('grove',{...grove,abundance:v/100})}/>
            <Knob name="每片大小" min={.25} max={80} step={.25} unit="m" value={grove.clump}
              set={clump=>assign('grove',{...grove,clump})}/>
            <small>调低疏密会减少数量，留下的花草仍在原处。</small>
          </>}
          {(['常用','更多'] as const).map(mode=>{
            const more=mode==='更多'
            const entries=props.filter(([key,v])=>key!=='kind'&&key!=='door'&&key!=='gradeLimit'&&v!==undefined&&!Array.isArray(v)&&(!!grove||advanced.has(key))===more)
            const fields=entries.map(([key,v])=>{
            if(key==='kind'||v===undefined||Array.isArray(v))return null
            if(['glow','detail','stepped','curve'].includes(key))
              return <Knob key={key} name={title(key)} value={Number(v)} set={d=>assign(key,d)}/>
            return <Field key={key} name={title(key)}>
              {options[key]?<Options options={options[key]} value={String(v)} set={d=>assign(key,d)}/>:
                typeof v==='number'?<NumberBox value={v} unit={meters.has(key)?'m':undefined} set={d=>assign(key,d)}/>:
                typeof v==='boolean'?<input type="checkbox" checked={v} onChange={e=>assign(key,e.target.checked)}/>:
                <input type={key==='color'?'color':'text'} value={String(v)} onChange={e=>assign(key,e.target.value)}/>}
            </Field>
            })
            return more?(fields.length>0&&<details key={mode}><summary>更多设置</summary>{fields}</details>):fields
          })}
          {b.kind==='scatter'&&grove&&<details><summary>换品种或混种</summary>
            <div className="plantChoices">{[...w.items.values()].filter(i=>i.wildflower||b.assets.includes(i.id)).map(i=>
              <Btn key={i.id} label={i.name} active={b.assets.includes(i.id)} disabled={b.assets.includes(i.id)?b.assets.length===1:b.assets.length>=16}
                onClick={()=>assign('assets',b.assets.includes(i.id)?b.assets.filter(v=>v!==i.id):[...b.assets,i.id])}>{i.name}</Btn>)}
            </div></details>}
          {b.kind==='scatter'&&!grove&&<Field name="混合资产"><select multiple value={b.assets} onChange={e=>assign('assets',[...e.target.selectedOptions].map(o=>o.value))}>
            {[...w.items.values()].map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>}
          {(b.kind==='path'||'area' in b&&b.area)&&<details><summary>控制点 · X / Z</summary>
            {(b.kind==='path'?b.points:b.area!).map((p,i,pts)=><div className="hrow" key={i}>
              <small>{i+1}</small>{b.kind==='path'&&b.door&&i===pts.length-1?<small>跟随门口</small>:p.map((n,j)=><NumberBox key={j} value={n} set={v=>{
                const next=structuredClone(pts);next[i][j]=v;assign(b.kind==='path'?'points':'area',next)
              }}/>)}</div>)}
          </details>}
        </Group>
      </fieldset>
    </div>
    <Apply w={w} disabled={draft.locked||draft===w.selected} onClick={()=>w.stage([{op:'replace',node:moved}],'修改 '+draft.name)}/>
  </>
}
function Cameras({w}:Props){
  const [name,setName]=useState('')
  const [draft,edit]=useState<View|undefined>()
  const list=w.doc.cameras
  const save=()=>{
    const next={name:name||'机位 '+(list.length+1),view:w.view.view()}
    w.stage([{op:'info',values:{cameras:list.concat(next)}}],'保存 '+next.name)
  }
  return <div className="scroll extend">
    <Group title="取景">
      <div className="hrow"><input value={name} placeholder="机位名称" onChange={e=>setName(e.target.value)}/>
        <Btn icon={BookmarkPlus} label="保存当前机位" className="soft" disabled={w.frozen} onClick={save}/></div>
      <div className="hrow"><Btn icon={Camera} label="截取视口" onClick={w.capture}>截图</Btn>
        <Btn icon={Aperture} label="调节机位" onClick={()=>edit(w.view.view())}>精确调节</Btn></div>
      {draft&&<>
        <Vector name="镜头位置 · m" value={draft.eye} set={eye=>edit({...draft,eye})}/>
        <Vector name="注视点 · m" value={draft.target} set={target=>edit({...draft,target})}/>
        <Knob name="视场角" value={draft.fov} min={10} max={120} step={1} set={fov=>edit({...draft,fov})}/>
        <Btn label="取景预览" icon={Scan} onClick={()=>w.view.look(draft)}>取景预览</Btn>
      </>}
    </Group>
    <Group title={'已保存 · '+list.length}>
      {list.map(({name,view},i)=><div key={i} className="hrow">
        <button className="listItem" onClick={()=>{w.selectedBoard=undefined;w.view.look(view);edit(undefined)}}><small>{String(i+1).padStart(2,'0')}</small>{name}</button>
        <Btn icon={Trash2} label={'移除 '+name} disabled={w.frozen}
          onClick={()=>w.stage([{op:'info',values:{cameras:list.filter((_,k)=>k!==i)}}],'移除 '+name)}/>
      </div>)}
      {!list.length&&<p>保存构图后，可在修改环境或比较版本时返回相同机位。</p>}
    </Group>
  </div>
}
