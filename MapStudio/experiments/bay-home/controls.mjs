import * as T from 'three'
import {compile,onSurface,supportSurfaces} from '../../sdk/index.ts'
import {saveProject,download} from '../../app/files.ts'
import {isMiniGroup} from '../minisets/sdk.ts'
import {carry,byEdge,addToTop,pave,pavingLine,exchange} from './edit.ts'
import {day,dusk} from './village.mjs'
const $=s=>document.querySelector(s)
export async function controls(ui){
  const {canvas,gl,draw,choose,shots}=ui
  const picks=$('#picks'),groups=$('#groups'),table=$('#support'),paths=$('#paths'),decor=$('#decor'),change=$('#change')
  const buttons=()=>Array.from(document.querySelectorAll('button,select'))
  const status=$('output')
  const verified=()=>new Set(ui.media.keys())
  const pending=()=>ui.session?.preview||ui.opening
  const connect=(id,fn)=>$('#'+id).onclick=()=>act(fn)
  const small=(target,text,fn,id)=>{
    const b=document.createElement('button')
    b.textContent=text
    b.onclick=()=>act(fn)
    b.id=id
    target.append(b)
  }
  let site,waiting=false
  function refresh(){
    const {session,opening,original}=ui
    if(site?.world!==session.world){
      site=compile(session.world)
      const nodes=site.world.nodes.filter(n=>n.visible&&!n.locked)
      choose(groups,[...new Set(nodes.map(n=>n.group).filter(isMiniGroup))].map(k=>[k,k.split(' #')[0]]))
      choose(paths,nodes.filter(n=>n.body.kind==='path'&&n.body.use==='road')
        .sort((a,b)=>Number(!!b.body.door)-Number(!!a.body.door)).map(n=>[n.id,n.body.door?
          n.name+' · '+(site.byId.get(n.body.door.building)?.name??'门口'):n.name]))
      const tops=nodes.filter(n=>(!n.group||isMiniGroup(n.group))&&supportSurfaces(n,site.library).length&&onSurface(n,site.library).length)
      choose(table,tops.map(n=>[n.id,n.name+' · '+nodes.filter(m=>m.rest===n.id).length+' 件']))
      choose(decor,nodes.filter(n=>n.rest&&(!n.group||isMiniGroup(n.group))).map(n=>[n.id,n.name]))
      choose(change,[...site.library.values()].filter(a=>a.bounds&&a.height<=.52&&a.category!=='林下').map(a=>[a.id,a.name]))
      refill()
    }
    const p=pending()
    for(const b of buttons())b.disabled=!!p&&!['views','compare','confirm','cancel'].includes(b.id)
    $('#compare').textContent=original?'返回预览':'看原版'
    $('#compare').disabled=$('#cancel').disabled=!p
    $('#confirm').disabled=!p||original
    $('#previous').disabled=!!p||!session.canUndo
    $('#redo').disabled=!!p||!session.canRedo
    for(const el of [groups,paths,table,decor])if(!el.value)el.disabled=true
    if(!groups.value)for(const el of document.querySelectorAll('#arrows button,#turn,#edge,#move'))el.disabled=true
    if(!paths.value)$('#pave').disabled=$('#plank').disabled=true
    if(!decor.value)$('#swap').disabled=true
    const note=opening?'打开副本 · '+opening.world.title:session.preview?.label
    return p?(original?'原版　':'预览　')+note:session.world.title+'　·　'+session.world.nodes.length+' 件　·　第 '+session.revision+' 次修改'
  }
  function refill(){
    picks.replaceChildren()
    if(!table.value)return
    const options=onSurface(site.byId.get(table.value),site.library)
    const row=[...new Map(options.filter(a=>a.height<=.51&&a.category!=='林下').map(a=>[a.id,a])).values()]
    for(const a of row.slice(0,10))small(picks,a.name.split(' · ')[0],()=>addToTop(ui.session,table.value,a.id),'extra-'+a.id)
  }
  async function act(fn){
    if(waiting)return
    waiting=true
    document.body.dataset.ready='no'
    for(const b of buttons())b.disabled=true
    status.textContent='正在检查和绘制…'
    let error
    const previous=ui.shot
    try{
      await fn()
      if(ui.frame?.site.world!==(ui.original?ui.session.world:pending()?.world??ui.session.world)||previous!==ui.shot){
        await ui.show()
        const ctx=gl.getContext()
        ctx.readPixels(0,0,1,1,ctx.RGBA,ctx.UNSIGNED_BYTE,new Uint8Array(4))
      }
    }catch(e){
      error=e.message
      if(pending()&&!ui.original&&ui.frame?.site.world===ui.session.world){
        if(ui.opening)ui.finish(false)
        else ui.session.discard(ui.session.preview.id)
      }
    }finally{
      const message=ui.session?refresh():''
      status.textContent=error||message
      document.body.dataset.ready='yes'
      document.body.dataset.error=error||''
      document.body.dataset.review=pending()?'yes':'no'
      waiting=false
    }
  }
  connect('turn',()=>carry(ui.session,groups.value,[0,0],30,verified()))
  connect('edge',()=>byEdge(ui.session,groups.value,verified()))
  connect('move',()=>{
    const box=new T.Box3()
    for(const n of ui.session.world.nodes)if(n.group===groups.value&&ui.frame.boxes.has(n.id))box.union(ui.frame.boxes.get(n.id))
    if(box.isEmpty())throw Error('找不到要近看的小组。')
    const c=box.getCenter(new T.Vector3()),r=Math.max(1,box.getSize(new T.Vector3()).length()*.7)
    ui.shot={eye:c.clone().addScaledVector(new T.Vector3(-.26,1.57,.76),r).toArray(),target:c.toArray(),fov:43}
  })
  for(const [name,x,z] of [['西',-.2,0],['东',.2,0],['北',0,-.2],['南',0,.2]])
    small($('#arrows'),name,()=>carry(ui.session,groups.value,[x,z],0,verified()),'go'+name)
  table.onchange=refill
  connect('pave',()=>pave(ui.session,paths.value,'paving'))
  connect('plank',()=>pave(ui.session,paths.value,'board'))
  connect('swap',()=>exchange(ui.session,decor.value,change.value))
  connect('previous',()=>ui.session.undo())
  connect('redo',()=>ui.session.redo())
  connect('day',()=>ui.session.propose([{op:'sky',values:day}],'白天'))
  connect('dusk',()=>ui.session.propose([{op:'sky',values:dusk}],'傍晚'))
  connect('compare',()=>{ui.original=!ui.original})
  function decide(ok){
    if(ui.opening)ui.finish(ok)
    else if(ok)ui.session.approve(ui.session.preview.id)
    else ui.session.discard(ui.session.preview.id)
    ui.original=false
  }
  connect('cancel',()=>decide(false))
  connect('confirm',()=>decide(true))
  $('#load').onclick=()=>$('input').click()
  $('input').onchange=e=>{
    const file=e.target.files[0]
    e.target.value=''
    if(file&&!pending())act(()=>ui.load(file,true))
  }
  connect('save',async()=>download(await saveProject(ui.session.world,ui.media),'我的小院.zaojing'))
  $('#views').onchange=e=>act(()=>{ui.shot=shots()[+e.target.value].view})
  let drag,line
  const mark=document.createElement('i')
  mark.style.cssText='display:none;pointer-events:none;position:absolute;border:3px solid white;background:#f96a33;width:16px;height:16px;border-radius:50%;transform:translate(-50%,-50%);box-shadow:0 0 0 2px #134'
  document.body.append(mark)
  function finishLine(){
    line=undefined
    mark.style.display='none'
    canvas.style.cursor=''
    $('#line').textContent='新铺'
    status.textContent=refresh()
  }
  $('#line').onclick=()=>{
    if(line)return finishLine()
    if(waiting||pending())return
    line=[]
    canvas.style.cursor='crosshair'
    for(const b of buttons())b.disabled=b.id!=='line'
    $('#line').textContent='取消'
    status.textContent='点击地面定起点和终点。将预览一段 88 厘米宽的石板路。'
  }
  window.addEventListener('keydown',e=>{if(line&&e.key==='Escape')finishLine()})
  window.addEventListener('resize',()=>{if(line)finishLine()})
  function point(e){
    const rect=canvas.getBoundingClientRect(),ray=new T.Raycaster()
    ray.firstHitOnly=true
    ray.setFromCamera(new T.Vector2(2*(e.clientX-rect.x)/rect.width-1,1-2*(e.clientY-rect.y)/rect.height),ui.camera)
    const hit=ray.intersectObject(ui.frame.root,true).find(h=>!h.object.userData.detail)
    if(!hit)return
    let obj=hit.object
    while(obj){
      const n=ui.frame.site.byId.get(obj.userData.id)
      if(obj===ui.frame.land.mesh||n?.body.kind==='path'&&n.body.use==='road')return [hit.point.x,hit.point.z]
      obj=obj.parent
    }
  }
  canvas.onpointerdown=e=>{
    if(waiting)return
    if(line){
      const p=point(e)
      if(!p){status.textContent='这里不是空地，请点草地或路面。';return}
      if(!line.length){
        line.push(p)
        Object.assign(mark.style,{left:e.pageX+'px',top:e.pageY+'px',display:'block'})
        status.textContent='再点一下终点。按 Esc 可取消。'
      }else{
        const start=line[0]
        finishLine()
        act(()=>pavingLine(ui.session,start,p))
      }
      return
    }
    drag=[e.clientX,e.clientY]
    canvas.setPointerCapture(e.pointerId)
  }
  function orbit(dx,dy,scale){
    const target=new T.Vector3(...ui.shot.target)
    const v=new T.Spherical().setFromVector3(new T.Vector3(...ui.shot.eye).sub(target))
    v.radius=T.MathUtils.clamp(v.radius*scale,.3,300)
    v.theta-=dx*.008
    v.phi=T.MathUtils.clamp(v.phi-dy*.008,.04,1.68)
    ui.shot={...ui.shot,eye:target.add(new T.Vector3().setFromSpherical(v)).toArray()}
    draw()
  }
  canvas.onpointermove=e=>{
    if(!drag||waiting)return
    orbit(e.clientX-drag[0],e.clientY-drag[1],1)
    drag=[e.clientX,e.clientY]
  }
  canvas.onlostpointercapture=()=>{drag=undefined}
  canvas.onwheel=e=>{e.preventDefault();if(!waiting&&!line)orbit(0,0,e.deltaY>0?1.12:1/1.12)}
  await act(()=>ui.fetchMap('scene'))
}
