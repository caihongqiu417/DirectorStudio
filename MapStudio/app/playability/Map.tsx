import { useEffect, useRef, useState } from 'react'
import { horizontal, walk, traversalSchema, type XZ, type Compiled, type Journey, type Obstacle } from '../../sdk/index.js'
import type { Pins, Result, ViewMode } from './probe.js'

type Props={
  site:Compiled,pins:Pins,mode:ViewMode,result?:Result,span:number,center:XZ,flip:boolean,
  highlight?:string,original?:Obstacle,disabled:boolean,onPick:(point:XZ)=>void,playing:boolean,stop:()=>void,
}
const mint='#70e6bb',orange='#ffbe69',purple='#c6adff',red='#ff7869'
const delta=(a:XZ,b:XZ)=>Math.hypot(a[0]-b[0],a[1]-b[1])

/** Replay the actual SDK foot positions at 3 m/s of planned path length.
 * A missed step is kept as a miss, never snapped back onto the route. */
function useWalk(site:Compiled,result:Result|undefined,route:Journey|null|undefined,playing:boolean,stop:()=>void){
  const [foot,show]=useState<XZ>()
  useEffect(()=>{
    if(!playing||!route||!result){show(undefined);return}
    const cfg=traversalSchema.parse(result.rules.traversal??{})
    const p=route.points
    let feet=p[0],i=1,spent=0,handle=0
    const start=performance.now()
    function frame(t:number){
      const progress=(t-start)*.003
      while(i<p.length){
        const a=p[i-1],b=p[i],dx=b[0]-a[0],dz=b[2]-a[2]
        const length=Math.hypot(dx,b[1]-a[1],dz)
        if(spent+length>progress)break
        feet=walk(site,feet,dx,dz,cfg.radius,cfg.step,cfg)
        spent+=length
        i++
      }
      show(horizontal(feet))
      if(i<p.length||progress<spent+1.5)handle=requestAnimationFrame(frame)
      else stop()
    }
    handle=requestAnimationFrame(frame)
    return ()=>cancelAnimationFrame(handle)
  },[site,result,route,playing,stop])
  return foot
}

export function PlayMap({site,pins,mode,result,span,center,flip,highlight,original,disabled,onPick,playing,stop}:Props){
  const ref=useRef<SVGSVGElement>(null)
  const [[w,h],resize]=useState([900,700])
  useEffect(()=>{
    const target=ref.current!
    const observer=new ResizeObserver(([v])=>resize([v.contentRect.width,v.contentRect.height]))
    observer.observe(target)
    return ()=>observer.disconnect()
  },[])
  const sign=flip?-1:1,k=Math.max(1,Math.min(w,h))/span
  const project=([x,z]:XZ):XZ=>[w/2+(x-center[0])*k*sign,h/2+(z-center[1])*k*sign]
  const unproject=([u,v]:XZ):XZ=>[(u-w/2)/(k*sign)+center[0],(v-h/2)/(k*sign)+center[1]]
  const step=10**Math.ceil(Math.log10(12/k))
  const origin=project([0,0]),edge=site.world.terrain.span/2
  const [x0,y0]=project([-edge*sign,-edge*sign])
  const routes=result?.report.routes,main=routes?.[0]
  const chosen=mode==='share'?routes?.[2]?.journey:mode==='rear'?main?.flank:main?.journey
  const foot=useWalk(site,result,chosen,playing,stop)
  const line=(pts:XZ[],color:string,width:number,dash?:string)=><polyline points={pts.map(project).join(' ')}
    stroke={color} strokeWidth={width} fill="none" strokeDasharray={dash} strokeLinejoin="round" strokeLinecap="round"/>
  const path=(journey:Journey|null|undefined,color:string)=>journey&&<>
    {line(journey.points.map(horizontal),'#0c2228',8)}
    {line(journey.points.map(horizontal),color,4)}
  </>
  const probes=mode==='share'?routes?.slice(2):routes?.slice(0,1)
  const [a,b]=pins,range=result?.rules.routes[0].rear?.radius
  const window=result?.rules.traversal?.window
  function label(p:XZ,text:string,color:string,r:number){
    const [x,y]=project(p)
    return <g key={text} transform={'translate('+x+' '+y+')'}>
      <circle r={r} fill={color} stroke="#0f282b" strokeWidth={3}/>
      <text fontSize={15} fontWeight={750} textAnchor="middle" y={5} fill="#142326">{text}</text>
    </g>
  }
  return <svg ref={ref} aria-label="点选地图" className="pl-map" style={{cursor:disabled?'default':'crosshair'}}
    onClick={e=>{
      if(disabled)return
      const rect=e.currentTarget.getBoundingClientRect()
      const p=unproject([e.clientX-rect.left,e.clientY-rect.top])
      if(Math.max(...p.map(Math.abs))<=edge)onPick(p)
    }}>
    <defs>
      {[1,5].map(n=><pattern key={n} id={'pl-grid'+n} x={origin[0]} y={origin[1]} width={step*k*n} height={step*k*n} patternUnits="userSpaceOnUse">
        <path d={'M 0 '+step*k*n+' V 0 H '+step*k*n} stroke={n===1?'#224046':'#315055'} strokeWidth={1.2} fill="none"/>
      </pattern>)}
      <pattern id="pl-hatch" patternUnits="userSpaceOnUse" width="9" height="9" patternTransform="rotate(45)">
        <rect width="9" height="9" fill="#723f38"/><rect width="3" height="9" fill="#a15248"/>
      </pattern>
    </defs>
    {['#193338','url(#pl-grid1)','url(#pl-grid5)'].map(fill=>
      <rect key={fill} x={x0} y={y0} width={edge*2*k} height={edge*2*k} fill={fill} stroke="#476265"/>)}
    {window&&<rect x={project(window[flip?1:0])[0]} y={project(window[flip?1:0])[1]}
      width={(window[1][0]-window[0][0])*k} height={(window[1][1]-window[0][1])*k}
      fill="#8cebc40a" stroke="#558185" strokeDasharray="3 6"/>}
    {[...site.ground.roads.values()].filter(r=>r.node.visible).map(r=>
      <g key={r.node.id}>{line(r.curve.points,r.node.id===highlight?red:r.route.use==='river'?'#28658a':
        site.ground.decks.includes(r)?'#58665d':'#aa896b',Math.max(1,k*r.width))}
        {site.ground.decks.includes(r)&&line(r.curve.points,'#a7b49b',1,'6 6')}</g>)}
    {site.obstacles.map((o,i)=>{
      const [x,z]=project(o.center),[rx,rz]=o.half.map(n=>n*k),focus=o.id===highlight,moved=o.id===original?.id
      return <g key={i} transform={'translate('+x+' '+z+') rotate('+(-o.yaw)+')'}
        stroke={focus?red:moved?mint:'#c7b89c'} strokeWidth={focus||moved?2:1} fill={focus?'url(#pl-hatch)':moved?'#38695d':'#746d5e'}>
        {o.round?<circle r={rx}/>:<rect x={-rx} y={-rz} width={rx*2} height={rz*2}/>}
      </g>
    })}
    {original&&<g transform={'translate('+project(original.center)+') rotate('+(-original.yaw)+')'}
      stroke={orange} fill="none" strokeWidth={2} strokeDasharray="5 5">
      {original.round?<circle r={original.half[0]*k}/>:<rect x={-original.half[0]*k} y={-original.half[1]*k}
        width={original.half[0]*2*k} height={original.half[1]*2*k}/>}
    </g>}
    {mode==='rear'&&a&&b&&range&&delta(a,b)>0&&<g transform={'translate('+project(b)+') rotate('+Math.atan2((b[1]-a[1])*sign,(b[0]-a[0])*sign)*180/Math.PI+')'}>
      <circle r={k*range} fill="#f087752a" stroke={red} strokeDasharray="4 4"/>
      <path fill="#74edbc70" stroke={mint} transform={'scale('+k*range+')'} strokeWidth={1/(k*range)}
        d="M0 0 L0.5 -0.866 A1 1 0 0 1 0.5 0.866 Z"/>
    </g>}
    {probes?.map(r=><g key={r.id}>{line([horizontal(r.start),horizontal(r.end)],r.directFailure?red:'#8bb3b5',2,'6 7')}</g>)}
    {mode==='rear'&&main?.journey&&line(main.journey.points.map(horizontal),'#89a6a6',2,'3 5')}
    {path(chosen,mode==='rear'?purple:mint)}
    {mode==='share'&&path(routes?.[3]?.journey,orange)}
    {probes?.map(r=>r.directFailure&&<g key={r.id}>{label(horizontal(r.directFailure.at),'×',red,12)}</g>)}
    {pins.map((p,i)=>p&&label(p,'ABC'[i],[mint,orange,purple][i],16))}
    {foot&&<circle cx={project(foot)[0]} cy={project(foot)[1]} r={8} fill="white" stroke="#172e37" strokeWidth={3}/>}
    <g transform={'translate(24 '+(h-22)+')'} stroke="#c1dbd8">
      <path d={'M0 -6 V0 H'+step*5*k+' v-6'} fill="none"/>
      <text y={-11} stroke="none" fill="#c1dbd8" fontSize={12}>{Number((5*step).toFixed(3))} m</text>
    </g>
  </svg>
}
