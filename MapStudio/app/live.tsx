import {useEffect,useRef,useState} from 'react'
import {X} from 'lucide-react'
import {liveMonitor} from '../renderer/live.js'
import {Btn,type Props} from './ui.js'

export function LivePanel({w,close}:Props&{close:()=>void}){
  const [steps,setSteps]=useState(3)
  const [info,setInfo]=useState('正在启动本机模型…')
  const [started,setStarted]=useState(false)
  const output=useRef<HTMLCanvasElement>(null)
  const world=w.doc
  const temporal=w.status?.temporal
  const pass=w.pass,revision=w.session.revision,cut=w.view.cameraCut
  const needsInput=temporal&&pass==='beauty'
  useEffect(()=>{
    setStarted(false)
    if(needsInput)return
    setInfo('正在生成…')
    const target=output.current!
    let last=0
    const monitor=liveMonitor(target,steps,({frameMs})=>{
      if(performance.now()-last>500||!last){
        last=performance.now()
        setInfo(Math.round(frameMs)+' 毫秒')
        setStarted(true)
      }
    },message=>{setStarted(false);setInfo(message)},temporal&&pass!=='beauty'?{pass,revision}:undefined)
    const picture=(src:HTMLCanvasElement)=>{
      if(w.doc===world&&w.site?.world===world&&!w.busy&&w.pass===pass&&w.view.cameraCut===cut)void monitor.request(src)
    }
    w.view.onPicture=picture
    return ()=>{
      if(w.view.onPicture===picture)w.view.onPicture=undefined
      monitor.close()
    }
  },[w,world,pass,w.lens,steps,temporal,needsInput,revision,cut])
  return <aside className="livePanel floating">
    <div><strong>{temporal?'AI 试色':'AI 试画'}</strong><small>{temporal?'试色可能滞后，走路看主画面':'可能画错细节，走路看主画面'}</small>
      <Btn label="关闭试画" icon={X} onClick={close}/></div>
    <canvas ref={output} width={512} height={288} aria-label="本机试画" hidden={!started||needsInput}/>
    <div><div className="seg">
      {temporal?<><Btn label="用材质试色" active={pass==='surface'} onClick={()=>w.setPass('surface')}>用材质</Btn>
        <Btn label="用白模试色" active={pass==='block'} onClick={()=>w.setPass('block')}>用白模</Btn></>:<>
      <Btn label="贴近原图" active={steps===3} onClick={()=>setSteps(3)}>贴近原图</Btn>
      <Btn label="多些变化" active={steps===2} onClick={()=>setSteps(2)}>多些变化</Btn>
      </>}
    </div>{started&&!needsInput&&<small>{info}</small>}</div>
    {needsInput?<p role="status">选一种画面试色，原场景和工程保持不变。</p>:!started&&<p role="status">{info}</p>}
  </aside>
}
