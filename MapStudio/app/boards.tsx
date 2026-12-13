import { useRef, useState, type PointerEvent } from 'react'
import { ArrowLeft, CircleDot, Compass, Crosshair, ImagePlus, Link, PencilLine, Scan, Trash2 } from 'lucide-react'
import { dist, horizontal, planPoint, scalePlan, simplify, type Board, type XZ } from '../sdk/index.js'
import { Btn, Field, Modal, NumberBox, Options, Photo, type Props } from './ui.js'
import { canDrawOn, isPen, roles } from './workspace.js'

const hints={
  style:'参考这张图的颜色、光线和质感。可以多选几张。',
  plan:'可以直接在图上画路、圈地。默认把图片的长边当作地图的边长。',
  view:'把场景转到和图中一样的角度，再记住视角。这样就能在图上圈出要改的地方。',
  asset:'想找什么物件？用一张能看清它的图片。',
}
function uv(e:PointerEvent):XZ{
  const box=e.currentTarget.getBoundingClientRect()
  return [Math.max(0,Math.min(1,(e.clientX-box.left)/box.width)),Math.max(0,Math.min(1,(e.clientY-box.top)/box.height))]
}
export function BoardForm({w}:Props){
  const [b,set]=useState(w.pendingBoard!)
  const [pin,choose]=useState<number>()
  // Keep incomplete distances local. A cleared field must never silently
  // submit the last accepted scale while the user is still typing.
  const [distance,setDistance]=useState<string>()
  const validDistance=distance===undefined||Number.isFinite(Number(distance))&&Number(distance)>=.001
  const update=(part:Partial<Board>)=>{
    if(part.pins||part.role)setDistance(undefined)
    set({...b,...part})
  }
  const existing=w.doc.boards.some(x=>x.id===b.id)
  return <Modal title={existing?'参考图设置':'添加参考图'} close={()=>w.popup()} wide>
    <div className="boardForm"><div>
      <div className={'imageEditor '+(pin===undefined?'':'pinning')} onPointerDown={e=>{
        if(pin===undefined)return
        const point=uv(e)
        const pins=[...b.pins]
        try{
          pins[pin]={uv:point,at:planPoint(b,point,w.doc.terrain.span)}
          planPoint({...b,pins},[.5,.5],w.doc.terrain.span)
          update({pins});choose(pins.length===1?1:undefined);w.warn('')
        }catch{w.warn('两个位置太近了，请点远一点。')}
      }}>
        <Photo blob={w.files.get(b.hash)}/>
        {b.role==='plan'&&b.pins.length===2&&<svg className="ruler" viewBox="0 0 1 1" preserveAspectRatio="none">
          <line vectorEffect="non-scaling-stroke" x1={b.pins[0].uv[0]} y1={b.pins[0].uv[1]} x2={b.pins[1].uv[0]} y2={b.pins[1].uv[1]}/>
        </svg>}
        {b.role==='plan'&&b.pins.map((p,i)=><span key={i} className="pin" style={{left:p.uv[0]*100+'%',top:p.uv[1]*100+'%'}}>{'AB'[i]}</span>)}
      </div>
      <small>{b.width} × {b.height} px</small>
    </div><section>
      <Field name="名称"><input value={b.name} onChange={e=>update({name:e.target.value})}/></Field>
      <Field name="用途"><Options options={roles} value={b.role} set={role=>{choose(undefined);update({role})}}/></Field>
      <p>{hints[b.role]}</p>
      <label>想保留什么？<textarea rows={2} placeholder="选填，比如屋顶的颜色" value={b.angle} onChange={e=>update({angle:e.target.value})}/></label>
      {b.role==='view'&&<><Btn icon={Link} label="绑定当前三维机位" onClick={()=>update({camera:w.view.view()})}>
        {b.camera?'已记住 · 换个视角':'记住当前视角'}</Btn></>}
      {b.role==='plan'&&<>
        <div className="hrow">{[0,1].map(i=>
          <Btn key={i} label={'标定点 '+'AB'[i]} disabled={i>b.pins.length} active={pin===i} icon={Crosshair} onClick={()=>choose(i)}>
            {b.pins[i]?'重选':'选择'}{'AB'[i]}点
          </Btn>)}
          {!!b.pins.length&&<Btn label="清除标定" onClick={()=>{choose(undefined);update({pins:[]});w.warn('')}}>清除</Btn>}
        </div>
        <p>{pin!==undefined?'在图上点一下，选作 '+'AB'[pin]+' 点。':b.pins.length===2?'填入这两点之间的实际距离，图的中心保持不动。':'知道两处相距多远？选出这两点就能定大小。'}</p>
        {b.pins.length===2&&<Field name="实际距离"><span className="number">
          <input aria-label="两点实际距离" type="number" min=".001" step="any" aria-invalid={!validDistance}
            value={distance??Number(dist(b.pins[0].at,b.pins[1].at).toFixed(4))}
            onChange={e=>{
              const value=e.target.valueAsNumber
              setDistance(e.target.value)
              if(!Number.isFinite(value)||value<.001)return
              try{set({...b,pins:scalePlan(b,value)});w.warn('')}catch(e){w.warn((e as Error).message)}
            }}/>
          <small>米</small>
        </span></Field>}
        {!validDistance&&<p className="danger">请填入两点间的距离，至少 0.001 米。</p>}
        {!!b.pins.length&&<details><summary>按地图坐标对齐</summary>
          <p>X 向右，Z 向下，单位为米。</p>
          {b.pins.map((p,i)=><div className="hrow" key={i}>{'AB'[i]}
          {p.at.map((v,j)=><NumberBox key={j} label={'AB'[i]+'XZ'[j]} value={v} unit={'XZ'[j]} set={value=>{
            const pins=structuredClone(b.pins);pins[i].at[j]=value;update({pins})
          }}/>)}
        </div>)}
        </details>}
      </>}
    </section></div>
    <footer>{existing&&<Btn icon={Trash2} label="移除参考图" onClick={()=>w.stage([{op:'removeBoard',id:b.id}],'移除参考图')}>移除</Btn>}
      <Btn label="预览参考图" className="primary" icon={Scan} disabled={!b.name||!validDistance} onClick={()=>{
        try{if(b.role==='plan')planPoint(b,[0,0],w.doc.terrain.span);w.storeBoard(b)}
        catch(e){w.warn((e as Error).message)}
      }}>预览参考图</Btn>
    </footer>
    {w.warning&&<p className="danger">{w.warning}</p>}
  </Modal>
}

export function BoardCanvas({w,board}:Props&{board:Board}){
  const [ink,set]=useState<XZ[]>([])
  const pen=useRef<XZ[]>([])
  const tool=w.tool,drawing=ink.length?ink:w.boardInk
  const space=canDrawOn(board)
  const project=(u:XZ):XZ|undefined=>{
    if(board.role==='plan')return planPoint(board,u,w.doc.terrain.span)
    if(!board.camera)return
    const hit=w.view.pick(u,true,board.camera)
    if(hit)return horizontal(hit.point)
  }
  const end=(e:PointerEvent)=>{
    if(!e.currentTarget.hasPointerCapture(e.pointerId))return
    e.currentTarget.releasePointerCapture(e.pointerId)
    const pts=pen.current
    set([]);pen.current=[]
    if(!isPen(tool)||w.frozen)return
    try{
      if(board.role==='view'&&board.camera&&w.view.surfacePen&&tool!=='line'){
        w.mark(w.view.traceObjects(pts,tool,board.camera),pts)
        return
      }
      const coords=pts.map(project)
      if(coords.some(p=>!p))throw Error('有笔迹落在天空或画面之外，请在可见表面重画。')
      const points=simplify(coords as XZ[],.06)
      if(points.length<(tool==='loop'?3:tool==='line'?2:1))throw Error('请拖动鼠标完成笔迹。')
      w.mark({points,radius:w.radius,tool},pts)
    }catch(e){w.warn((e as Error).message)}
  }
  const coords=drawing.map(p=>p[0]*1000+','+p[1]*1000).join(' ')
  return <div className="boardCanvas">
    <div className="hrow"><Btn label="返回三维场景" icon={ArrowLeft} onClick={()=>{w.selectedBoard=undefined;w.changed()}}>返回场景</Btn>
      <b>{board.name}</b><small>{roles[board.role]}</small>
      <Btn label="标定与设置" icon={Compass} onClick={()=>w.editBoard(board)} disabled={w.frozen}/></div>
    <div className="photoStage">
      <div className={'drawable '+(space&&isPen(tool)?'pinning':'')}
        onPointerDown={e=>{
          if(w.frozen||e.button!==0)return
          if(!space){w.notice('要在图上绘制，请先设为平面图或绑定视角。');return}
          if(!isPen(tool)){w.notice('先在工具栏选择画线、圈选或笔刷。');return}
          e.currentTarget.setPointerCapture(e.pointerId)
          pen.current=[uv(e)];set([...pen.current])
        }} onPointerMove={e=>{
          if(!e.currentTarget.hasPointerCapture(e.pointerId))return
          const p=uv(e),last=pen.current.at(-1)!
          if(Math.hypot(p[0]-last[0],p[1]-last[1])>.002){pen.current.push(p);set(pen.current.slice())}
        }} onPointerUp={end} onPointerCancel={()=>{pen.current=[];set([])}}>
        <Photo blob={w.files.get(board.hash)}/>
        {drawing.length>0&&<svg viewBox="0 0 1000 1000" preserveAspectRatio="none">
          {(ink.length?tool:w.selection.stroke?.tool)==='loop'?<polygon points={coords}/>:<polyline points={coords}/>}
        </svg>}
      </div>
    </div>
    <small>{space?'圈画会映射到场景，可返回三维查看落点':hints[board.role]}</small>
  </div>
}
