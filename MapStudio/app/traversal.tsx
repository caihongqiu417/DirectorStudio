import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftRight, Download, Route, X } from 'lucide-react'
import { dist, horizontal, walker, type Compiled, type Rejection, type XZ } from '../sdk/index.js'
import { Btn, Group, Field, NumberBox, Options, type Props } from './ui.js'
import { clean, download, json } from './files.js'
import type { Answer, Probe } from './traversal-worker.js'
import { readRouteFile } from './travel-points.js'

const modes={auto:'自动找路',links:'直线试走',paths:'沿道路中心线',square:'方格绕行',hex:'六角格绕行'}
type Mode=keyof typeof modes
type Pin={at:XZ,path?:string,t?:number}
type Pair=[Pin?,Pin?]
const failures:Record<Rejection['reason'],string>={
  obstacle:'有阻挡',overhead:'净高不足',boundary:'超过边界',drop:'落差过大',step:'台阶过高',slope:'坡度过陡',
  water:'水深超限',narrow:'道路太窄',region:'禁行区域',unsupported:'路面低于地形',jump:'跳跃超限',
}
const number=(n:number)=>Number(n.toFixed(2))
const metres=(n:number)=>number(n)+' m'

/** A local pick surface also works while the main viewport is review-locked.
 * The map is a projection of the same scene proxies used for measurement. */
function Plan({site,pins,result,pick}:{site:Compiled,pins:Pair,result?:Answer,pick:(p:XZ)=>void}){
  const canvas=useRef<HTMLCanvasElement>(null),span=site.world.terrain.span
  useEffect(()=>{
    const ctx=canvas.current!.getContext('2d')!
    const size=canvas.current!.width,k=size/span
    ctx.setTransform(k,0,0,k,size/2,size/2)
    ctx.fillStyle='#101519'
    ctx.fillRect(-span/2,-span/2,span,span)
    const line=(points:XZ[],color:string,width:number)=>{
      ctx.beginPath()
      for(const p of points)ctx.lineTo(...p)
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
    }
    for(const r of site.ground.roads.values())if(r.node.visible)
      line(r.curve.points,r.route.use==='river'?'#395f78':site.ground.decks.includes(r)?'#455450':'#937354',Math.max(r.width,2/k))
    ctx.fillStyle='#807464'
    for(const {side} of site.sections??[]){
      if(!side)continue
      ctx.beginPath()
      for(const p of side.outline)ctx.lineTo(...p)
      ctx.closePath();ctx.fill()
    }
    for(const o of site.obstacles){
      ctx.save();ctx.translate(...o.center);ctx.rotate(-o.yaw*Math.PI/180)
      if(o.round){ctx.beginPath();ctx.arc(0,0,o.half[0],0,2*Math.PI);ctx.fill()}
      else ctx.fillRect(-o.half[0],-o.half[1],2*o.half[0],2*o.half[1])
      ctx.restore()
    }
    if(result&&'result' in result&&result.result.forward)line(result.result.forward.points.map(horizontal),'#94e5c9',6/k)
    pins.forEach((pin,i)=>{
      if(!pin)return
      ctx.fillStyle=i?'#ffc783':'#98dfca'
      ctx.beginPath();ctx.arc(...pin.at,23/k,0,Math.PI*2);ctx.fill()
      ctx.fillStyle='#111417';ctx.font='bold '+28/k+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle'
      ctx.fillText(i?'B':'A',...pin.at)
    })
  },[site,pins,result,span])
  return <canvas ref={canvas} width={540} height={540} aria-label="通行俯视图" title="依次点选 A 和 B"
    style={{width:'100%',display:'block',borderRadius:6,cursor:'crosshair'}} onClick={e=>{
      const r=e.currentTarget.getBoundingClientRect()
      pick([((e.clientX-r.left)/r.width-.5)*span,((e.clientY-r.top)/r.height-.5)*span])
    }}/>
}

export function Traversal({w}:Props){
  const site=w.site
  if(!site||site.world!==w.doc)return <small className="pad">正在准备可测量的场景…</small>
  const key=[w.doc.id,w.preview?.id,w.compare,w.session.revision].join('/')
  return <Panel w={w} site={site} key={key}/>
}

function Panel({w,site}:Props&{site:Compiled}){
  const [pins,setPins]=useState<Pair>([])
  const [mode,setMode]=useState<Mode>('auto')
  const [config,setConfig]=useState({radius:Number(walker.radius),height:Number(walker.height),wade:0,slope:90,spacing:1,margin:6})
  const [pending,start]=useState<Probe>()
  const [answer,finish]=useState<Answer>()
  const file=w.routeFile
  const stops=useMemo(()=>readRouteFile(file,site.world.id),[file,site])
  const [picked,setPicked]=useState<[string,string]>()
  const [following,follow]=useState(false)
  const pair=picked??stops?.pair
  const line=w.selection.stroke?.tool==='line'?w.selection.stroke.points:undefined
  const road=site.ground.decks.find(r=>r.node.id===w.first)
  const hit=w.selection.hit
  const grid=mode==='square'||mode==='hex'||mode==='auto'
  const result=answer&&'result' in answer?answer.result:undefined
  const route=result?.forward
  const deviation=route?.walk.maxError??0
  const follows=deviation<=config.radius
  const label=w.compare?'原版':w.preview?'预览':'已确认'
  const valid=pins[0]&&pins[1]&&dist(pins[0].at,pins[1].at)>.001
  useEffect(()=>{
    if(!pending)return
    const worker=new Worker(new URL('./traversal-worker.js',location.href),{type:'module'})
    let active=true
    const done=(value:Answer)=>{
      if(active&&w.site===site&&w.doc===pending.world){finish(value);start(undefined)}
    }
    worker.onmessage=e=>done(e.data)
    worker.onerror=()=>done({error:'测量模块加载失败，请重新构建工作台。'})
    worker.postMessage(pending)
    return ()=>{active=false;worker.terminate()}
  },[pending,w,site])
  useEffect(()=>{
    if(route)w.view.showRoute(route.points)
    return ()=>w.view.showRoute([])
  },[route,w])
  useEffect(()=>{
    if(result&&!w.preview&&site.world===w.session.world)w.navigation={world:site.world,data:result.data}
  },[result,site,w])
  function reset(next:Pair){
    follow(false)
    if(w.navigation?.world===site.world)w.navigation=undefined
    start(undefined);finish(undefined);setPins(next)
  }
  function choose(next:Pair){
    reset(next)
    if(next[0]&&next[1]&&dist(next[0].at,next[1].at)>.001)measure(next)
  }
  function followMap(endpoints=pair){
    if(!endpoints||!stops?.data||endpoints[0]===endpoints[1])return
    const {margin,...rules}=config
    reset([]);follow(true);setPicked(endpoints)
    start({world:site.world,assembly:w.assembly,data:stops.data,endpoints,automatic:false,
      rules:{...rules,mode:stops.data.links.length?'links':'paths'}})
  }
  function pick(pin:Pin){choose(pins[0]&&!pins[1]?[pins[0],pin]:[pin])}
  function hitPoint(at:XZ):Pin{
    if(!road)return {at}
    const t=road.curve.nearest(at).t
    return {at:road.curve.at(t).point,path:road.node.id,t}
  }
  const lastHit=useRef(hit)
  useEffect(()=>{
    const previous=lastHit.current
    lastHit.current=hit
    if(hit&&hit!==previous&&!w.busy)pick(hitPoint(hit))
  },[hit])
  function place(index:0|1,pin:Pin){
    const next:Pair=[...pins]
    next[index]=pin
    choose(next)
  }
  function useRoad(){
    if(!road)return
    const closed=dist(road.curve.points[0],road.curve.points.at(-1)!)<.001
    const pin=(t:number)=>({at:road.curve.at(t).point,path:road.node.id,t})
    const next:Pair=[pin(0),pin(closed?.5:1)]
    reset(next)
    setMode('paths')
    measure(next,'paths')
  }
  function measure(pins:Pair,method=mode){
    if(!pins[0]||!pins[1])return
    const [a,b]=[pins[0].at,pins[1].at],edge=site.world.terrain.span/2
    const {margin,...rules}=config
    if(rules.radius<=0||rules.height<=0||rules.wade<0||rules.slope<0||rules.slope>90||rules.spacing<=0||margin<=0)
      return finish({error:'请检查半径、身高、涉水、坡度与搜索范围。'})
    const corner=(s:number):XZ=>[0,1].map(i=>s*Math.min(edge,Math.max(s*a[i],s*b[i])+margin)) as XZ
    const markers=pins.map((pin,i)=>{
      const id=i?'B':'A'
      return pin!.path?{id,path:pin!.path,t:pin!.t!}:{id,at:pin!.at}
    })
    finish(undefined)
    const routeMode=method==='auto'?'links':method
    start({automatic:method==='auto',world:site.world,assembly:w.assembly,data:{worldId:site.world.id,markers,
      links:routeMode==='links'?[{id:'direct',from:'A',to:'B',twoWay:true}]:[]},
      rules:{...rules,mode:routeMode,window:method!=='links'&&method!=='paths'?[corner(-1),corner(1)]:undefined}})
  }
  const setting=(key:keyof typeof config,name:string,unit='m')=><Field name={name}>
    <NumberBox label={name} value={config[key]} min={0} set={v=>{reset(pins);setConfig({...config,[key]:v})}} unit={unit}/>
  </Field>
  const object=(id:string)=>site.byId.get(id)?.name??id
  return <>
    <div className="scroll extend">
      <Group title={'能走过去吗 · '+label} aside={<div className="hrow">
        <Btn label="交换起终点" icon={ArrowLeftRight} onClick={()=>following&&pair?followMap([pair[1],pair[0]]):choose([pins[1],pins[0]])}/>
        <Btn label="清除测量" icon={X} onClick={()=>reset([])}/>
      </div>}>
        {stops?.error&&<small role="alert">{stops.error}</small>}
        {stops?.data&&pair&&<div className="savedWalk">
          <div>{pair.map((id,i)=><select key={i} value={id} aria-label={i?'路线终点':'路线起点'}
            onChange={e=>{const next:[string,string]=[...pair];next[i]=e.target.value;reset([]);setPicked(next)}}>
            {stops.data.markers.map((m,k)=><option key={m.id} value={m.id} disabled={m.id===pair[1-i]}>
              {m.tags.at(-1)||'地点 '+(k+1)}
            </option>)}
          </select>)}</div>
          <Btn label="沿图中路线试走" className="soft" icon={Route} disabled={!!pending||!!w.busy} onClick={()=>followMap()}>沿图中路线试走</Btn>
        </div>}
        <Plan site={site} pins={following&&result?[{at:horizontal(result.from)},{at:horizontal(result.to)}]:pins} result={answer} pick={at=>pick({at})}/>
        <p>{pending?'正在试走…':following?'点小图可以另选一条路。':valid?'再点一次，重新选择起点。':pins[0]?'再点一下选择终点。':'在小图或场景里先点起点，再点终点。'}</p>
        {line&&line.length>1&&<Btn label="取笔迹两端" className="soft" onClick={()=>choose([{at:line[0]},{at:line.at(-1)!}])}>取笔迹两端</Btn>}
        {road&&<Btn label="取所选道路端点" className="soft" onClick={useRoad}>取道路两端 · 闭环取半圈</Btn>}
        <details><summary>更多设置 · {following?'随图路线':modes[mode]}</summary>
        {[0,1].map(i=><div className="hrow" key={i}>
          <Btn label={'取视口落点为 '+(i?'B':'A')} className="soft" disabled={!hit}
            onClick={()=>place(i as 0|1,hitPoint(hit!))}>取 {i?'B':'A'}</Btn>
          <small>{pins[i]?pins[i]!.at.map(number).join(' , ')+' m':'等待落点'}</small>
        </div>)}
        <Field name="方式"><Options value={mode} options={modes} set={m=>{reset(pins);setMode(m)}}/></Field>
        {grid&&<>{setting('spacing','格心间距')}{setting('margin','外扩搜索')}<small>在两点矩形外扩范围内，按每格最高路面找路。</small></>}
        {setting('radius','半径')}{setting('height','身高')}{setting('wade','允许水深')}{setting('slope','最大坡度','°')}
        </details>
      </Group>
      {answer&&'error' in answer&&<div role="alert" className="pad">{answer.error}</div>}
      {result&&<Group title={route?(follows?'能走到 · '+metres(route.length):'试走偏离路线'):'暂未找到通路'} aside={
        <Btn label="下载测量 JSON" icon={Download} onClick={()=>{
          if(w.site===site&&w.doc===site.world)download(json({version:1,state:label,revision:w.session.revision,...result}),clean(w.doc.title)+'-通行.json')
        }}/>
      }>
        <div role="status" style={{fontSize:12,lineHeight:1.95}}>
          {route?<><div>{!follows?'偏差超过半径，请检查转角与障碍。':result.directFailure?'直走'+failures[result.directFailure.reason]+'，已找到绕行路线。':!following&&result.rules.mode==='links'?'沿直线可以通过。':'沿图中路线可以通过。'}</div>
            <div>最窄处 {route.minWidth===null?'—':metres(route.minWidth)} · {route.minHeadroom===null?'上方无遮挡':'上方留空 '+metres(route.minHeadroom)}</div>
            <details><summary>查看沿途测量</summary>
            <div>绕行 {route.detour===null?'—':number(route.detour)+' 倍'} · 最大坡度 {number(route.maxSlope)}°</div>
            <div>上升 {metres(route.ascent)} · 下降 {metres(route.descent)}</div>
            <div>逐点试走最大偏差 {metres(deviation)}</div>
            {!!route.roads.length&&<div>经过 {route.roads.map(object).join('、')}</div>}
            </details>
          </>:<div>{result.outside.length?result.outside.join('、')+' 未落在路面上。':following?'检查沿途的阻挡，或换两个地点。':grid?'可扩大范围或减小格距再试。':mode==='paths'?'检查道路交点、桥面与高差。':'试试方格或六角格绕行。'}</div>}
          <div>返程 {result.reverse?(result.reverse.walk.maxError??0)>config.radius?'偏离路线':metres(result.reverse.length):'未找到'} · {result.sight?'看不见终点':'能看见终点'}</div>
        </div>
        {!route&&result.examples.slice(0,3).map((r,i)=><p key={i}>沿途检查发现{failures[r.reason]} {r.blocker&&object(r.blocker)}<br/>位置　{horizontal(r.at).map(number).join(' , ')} 米</p>)}
        <small>试走可能漏掉细小障碍。{result.rules.window&&result.rules.mode!=='links'?'只搜索了两点附近。':''}</small>
      </Group>}
    </div>
    <div className="commit"><Btn className="primary" label={pending?'停止测量':'测量通行'} icon={Route}
      disabled={!valid&&!following||!!w.busy} onClick={()=>pending?start(undefined):following?followMap():measure(pins)}>{pending?'停止测量':'重新试走'}</Btn></div>
  </>
}
