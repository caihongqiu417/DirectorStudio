import '../../app/assembly/validation.js'
import {z} from 'zod'
import {blank,bounds,clamp,dist,overlaps,walk,walker,type XYZ,type Node,type XZ} from '../../sdk/index.js'
import {check,place,worldPoints,type Recipe} from '../../sdk/assembly-query.js'
import {download,openProject,saveProject,type Project} from '../../app/files.js'
import {canCover,names,roofOf,standard,type Roof,type Mass} from './roof.js'
import {checkDoors,cover,coverBuilding,cut,Desk,extend,findPart,inset,resize,suggest,type Draft} from './blocks.js'
import {View,type Screen} from './view.js'
import {spireCount} from './curve.js'
import {stairTrips} from './stair-walk.js'
import {fitNewStorey} from './mass.js'
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const btn=(id:string)=>el<HTMLButtonElement>(id)
const set=(id:string,s:string)=>el(id).textContent=s
const canvas=el<HTMLCanvasElement>('view'),layer=el<HTMLCanvasElement>('overlay'),pen=layer.getContext('2d')!
const view=new View(canvas),slider=el<HTMLInputElement>('height')
type Tool='draw'|'pick'|'cut'|'extend'|'raise'|'court'|'mass'
let project:Project={world:blank('新草图'),media:new Map()}
let desk=new Desk(project.world)
let incoming:{desk:Desk,project:Project}|undefined
let tool:Tool='draw',id='',compare=false,loading=false,walking=0
let strokes:XZ[][]=[],pixels:number[]=[],ink:Screen[]=[],choices:Draft[]=[],info='',note=''
let peek=false
let section=0
let solo=0
let replacing:number|undefined
let spawn=false,feet:XYZ|undefined,heading=0,dragYaw:number|undefined,dragY=0,look=-.18
const down=new Set<string>()
let lift:{base:number,from:Screen,px:number}|undefined
let gesture:{point:Screen,mode:'pan'|'orbit'|Tool}|undefined
const shown=()=>compare?desk.original:incoming?.desk.original??desk.preview
const selected=()=>findPart(shown(),id)
function height(t:Recipe|Node|undefined){
  if(!t)return
  if('sketch' in t)return t.parameters.height
  if(t.body.kind==='shape')return t.body.height
  if(t.body.kind==='building')return t.body.floorHeight
}
function error(e:unknown){
  const message=e instanceof Error?e.message:String(e)
  set('error',e instanceof z.ZodError?'超出参数范围，请调整尺寸或检查工程。':message)
  el('scroll').scrollTop=el('scroll').scrollHeight
}
function safe(fn:()=>void){
  set('error','')
  try{fn()}catch(e){refresh();error(e)}
}
function clear(){
  solo=0
  peek=false;section=0;replacing=undefined;id='';strokes=[];pixels=[];choices=[];ink=[];info='';note='';compare=false
}
function stop(){
  spawn=false;feet=undefined;dragYaw=undefined;down.clear()
  if(walking){walking=0;view.frame()}
}
function drawInk(guide?:number){
  const {site}=shown()
  pen.clearRect(0,0,layer.width,layer.height)
  if(walking||compare)return
  const line=(pts:Screen[],color:string,width=3)=>{
    if(!pts.length)return
    pen.beginPath();pen.moveTo(...pts[0])
    for(const p of pts.slice(1))pen.lineTo(...p)
    pen.strokeStyle=color;pen.lineWidth=width;pen.lineJoin=pen.lineCap='round';pen.stroke()
  }
  if(tool==='draw'&&(view.top||!choices.length))for(const pts of strokes){
    line(pts.map(p=>view.project([p[0],site.ground.height(p),p[1]])),'#d0532ccf',2.6)
  }
  const target=selected()
  if(target&&'sketch' in target&&view.top&&(tool==='court'||tool==='mass')){
    const ring=worldPoints(target).map(([x,z])=>view.project([x,0,z]))
    pen.setLineDash([7,4]);line([...ring,ring[0]],'#0c745c',2.5);pen.setLineDash([])
    const spec=roofOf(site.world,id)
    const loops=[...(spec?.holes??[]).map((loop,i)=>({i:-1-i,loop})),...(spec?.masses??[]).map((m,i)=>({i,loop:m.points}))]
    for(const {i,loop} of loops){
      const path=loop.map(q=>{const [x,z]=place(target.sketch,q);return view.project([x,0,z])})
      line([...path,path[0]],replacing!==undefined&&(tool==='court'?-1-replacing:replacing)===i?'#df632c':i<0?'#106d61':'#263c70',2.5)
    }
  }
  if(target&&'sketch' in target&&tool==='extend'){
    const s=target.sketch
    const dots=worldPoints(target).map(([x,z])=>view.project([x,s.origin[1]+target.parameters.lift,z]))
    line(s.closed?[...dots,dots[0]]:dots,'#006754b3',2)
    for(const [i,p] of dots.entries()){
      if(!s.closed&&i!==0&&i!==dots.length-1)continue
      pen.beginPath();pen.arc(...p,6,0,2*Math.PI);pen.fillStyle='#007c6a';pen.fill()
      pen.strokeStyle='white';pen.lineWidth=2;pen.stroke()
    }
  }
  if(target&&'sketch' in target&&guide!==undefined){
    const s=target.sketch,p=target.parameters,y=s.origin[1]+p.lift+guide*p.levels
    const rim=worldPoints(target).map(([x,z])=>view.project([x,y,z]))
    if(s.closed)rim.push(rim[0])
    pen.setLineDash([8,5]);line(rim,'white',5);line(rim,'#ce5821',3);pen.setLineDash([])
  }
  if(lift&&guide!==undefined){
    const [x,y]=lift.from,to=y-(guide-lift.base)*lift.px
    line([[x,y],[x,to]],'#0b7569',4)
    pen.fillStyle='#19383a';pen.fillRect(x+10,to-17,88,34)
    pen.font='bold 16px sans-serif';pen.fillStyle='#fff';pen.fillText(guide.toFixed(1)+' 米',x+22,to+5)
  }else{line(ink,'white',6);line(ink,'#cf4f2c',3)}
}
function thumbnail(d:Draft){
  const {center,width,depth}=bounds(d.points),k=Math.min(52/width,40/depth)
  const points=d.points.map(([x,z])=>[32+(x-center[0])*k,26+(z-center[1])*k].join(',')).join(' ')
  const solid=Array.isArray(d.value)||d.value.recipe.parameters.kind==='solid'
  const holes=Array.isArray(d.value)?'':d.value.passages.map(({point:[x,z]})=>
    '<circle cx="'+(32+(x-center[0])*k)+'" cy="'+(26+(z-center[1])*k)+'" r="3.5" fill="#df632c"/>').join('')
  return '<svg viewBox="0 0 64 52" width="64" height="52"><polyline stroke-linejoin="round" points="'+points+
    (d.closed?' '+points.split(' ')[0]:'')+'" stroke="#398077" stroke-width="2.5" fill="'+(solid?'#8cbeb4':'none')+'"/>'+holes+'</svg>'
}
function refresh(){
  const session=desk.session,p=session.preview,snapshot=shown(),t=selected()
  const pending=!!(p||incoming),history=!!p&&p.mode!=='edit',frozen=loading||!!incoming||compare||history
  const h=height(t),recipe=t&&'sketch' in t?t:undefined
  const target=recipe?.parameters.kind
  const changing=!!p||!!strokes.length
  const viewOnly=frozen||!!walking||spawn
  if(viewOnly||!recipe||tool!=='pick')solo=0
  btn('walk').disabled=!!walking&&!feet||loading
  btn('walk').classList.toggle('on',spawn||!!feet)
  set('walk',spawn||feet?'退出走动':'走一走')
  const canDraw=!changing||!!strokes.length
  btn('draw').disabled=viewOnly||!canDraw
  btn('pick').disabled=viewOnly||changing
  btn('cut').disabled=viewOnly||target!=='wall'
  btn('extend').disabled=viewOnly||!recipe
  btn('raise').disabled=viewOnly||h===undefined
  btn('open').disabled=btn('save').disabled=loading||!!walking||spawn||pending||!!strokes.length
  btn('undo').disabled=viewOnly||changing||!session.canUndo
  btn('redo').disabled=viewOnly||changing||!session.canRedo
  btn('erase').hidden=tool!=='draw'||!strokes.length||viewOnly
  el('review').hidden=!pending&&!strokes.length
  btn('approve').disabled=!pending||compare||!!walking||spawn
  btn('compare').disabled=!pending||!!walking||spawn
  set('compare',compare?'回到预览':'看原版')
  set('doc',snapshot.site.world.title+'　/　'+snapshot.site.world.nodes.length+' 件')
  set('heading',compare?'原版对照':incoming?'打开前预览':history?(p.mode==='undo'?'撤销预览':'重做预览'):choices.length?'选择搭法':id?'调整造型':'随手画几笔')
  set('badge',feet?'自由走动':walking?'正在试走':compare?'原版':pending?'预览 · 未写入':'已确认 · 第 '+session.revision+' 版')
  set('summary',incoming?'确认后切换工程，当前未保存的修改将离开。':p?p.label+'　增加 '+p.diff.added.length+'　改动 '+p.diff.modified.length+'　移除 '+p.diff.removed.length:'笔迹还没有生成方案')
  set('info',compare?'保留相同机位，可来回检查。':incoming?'打开会切换工程，请先核对内容。':history?p.label:info||
    (recipe?({wall:'墙体',solid:'实体',deck:'栈道',corridor:'回廊'})[recipe.parameters.kind]+' · '+recipe.sketch.points.length+' 个点':
      t&&'body' in t?t.name:'沿地面画一圈，或分几笔画出折线。松手就能比较不同搭法。'))
  const proxy=snapshot.site.objects.some(o=>o.body.kind==='prop')
  set('note',[!compare&&note,proxy&&'外部道具以简化体显示，保留工程里的原始资源。',snapshot.site.world.terrain.relief>0&&'坡地上的墙脚按首点定高，请从侧面检查悬空。'].filter(Boolean).join(' '))
  for(const name of ['draw','pick','cut','raise','extend','court','mass','top','tilt'])btn(name).classList.toggle('on',
    name==='top'?view.top:name==='tilt'?!view.top:!frozen&&tool===name)
  canvas.style.cursor=tool==='pick'||viewOnly?'default':'crosshair'
  set('help',feet?'W A S D 移动　·　拖动或方向键转头、抬头　·　Esc 返回':spawn?'请点地面选择起步位置':walking?'以眼高 1.6 米穿门　·　点画面返回':compare?'原版　·　点「回到预览」继续':incoming?'核对后确认打开，或放弃返回':history?'核对后确认，或放弃返回':
    ({draw:'按住左键画轮廓　·　断笔后可以接着画',pick:'点选一件白模，再划门洞、接画或调高度',
      court:replacing===undefined?'在外墙里画一圈留出内院，离外墙和门口远一点':'画一圈新边界，替换橙色院墙',
      mass:replacing===undefined?'在墙内画一圈加盖一层，可并排画或在上层里面再画':'画一圈新边界，替换橙色上层',
      raise:'按住白模上下拖动，松手预览每层高度',cut:'沿选中墙面横划，线段长度就是门宽',extend:recipe?.sketch.closed?'从一个绿点画到相邻绿点，替换中间的墙':'从绿色端点接着画，接到另一端可围起来'})[tool])
  el('choices').replaceChildren()
  if(!viewOnly)for(const d of choices){
    const b=document.createElement('button')
    b.classList.toggle('on',id===d.id)
    b.innerHTML=thumbnail(d)
    const title=document.createElement('span'),small=document.createElement('small')
    title.textContent=d.roof&&!d.roof.holes&&!d.roof.masses?'坡顶房 · 留门':d.title;small.textContent=d.detail;title.append(small);b.append(title)
    b.onclick=()=>safe(()=>{if(id!==d.id)choose(d)})
    el('choices').append(b)
  }
  const native=t&&'body' in t&&t.body.kind==='building'?t.body:undefined
  const config=recipe?roofOf(snapshot.site.world,id):null
  const style=config?.kind??(native?.roof==='open'?'none':native?.roof??'none')
  if(config&&(style==='dome'||style==='swept')&&!viewOnly){
    const multi=snapshot.site.world.nodes.find(n=>n.id.startsWith(id+'_roof_face')&&(n.name==='连拱穹面'||n.name==='多峰弧檐'))
    if(multi)set('info','这圈墙有深凹角，预览改用'+multi.name+'。')
  }
  if(style==='spire'&&config&&!viewOnly){
    const peaks=spireCount(snapshot.site.world.nodes,id)
    set('info',peaks?'当前屋面保留 '+peaks+' 座尖顶。':'顶峰落在院口或上层内，已随开口裁去。')
  }
  el('roof').hidden=viewOnly||!(recipe&&canCover(recipe)||native)
  btn('peek').hidden=!config
  set('peek',peek?'盖回屋顶':'掀顶查看')
  const structured=!!(config?.holes?.length||config?.masses?.length)
  for(const key of ['hip','gable','flat','none','slate','terracotta','vault','dome','swept','spire','terrace']){
    const active=key===style||key===config?.surface
    btn(key).classList.toggle('on',active)
    btn(key).disabled=active||key==='none'&&structured
  }
  btn('none').title=structured?'请先移除内院或上层，保留原墙体。':'拆除屋顶'
  btn('dome').hidden=btn('vault').hidden=!!native
  btn('terrace').hidden=!native
  el('levels').hidden=!recipe||target!=='wall'
  btn('openCeiling').hidden=!recipe||target!=='wall'||!!config?.masses?.length||recipe.parameters.roof||recipe.parameters.levels!==1
  btn('openCeiling').classList.toggle('on',!!config?.openCeiling)
  set('openCeiling',config?.openCeiling?'恢复吊顶':'挑空看屋顶')
  updateSections(config)
  el('trips').replaceChildren()
  if(!viewOnly&&recipe&&config?.masses?.some(m=>m.stairs)){
    try{
      for(const {flight,up,down,fromDoor} of stairTrips(snapshot.site,recipe)){
        const text=document.createElement('small'),row=document.createElement('div'),more=document.createElement('div')
        const n=flight.n*(flight.mode==='turn'?2:1)
        text.textContent='上层 '+flight.id+' · '+(flight.mode==='turn'?'折返梯':'直梯')+' · '+n+' 级 · 高 '+(flight.top-flight.floor).toFixed(2)+' 米'
        row.className='row'
        for(const [i,path] of [up,down].entries()){
          const b=document.createElement('button')
          b.textContent=i?'原路下楼':fromDoor?'从门外上楼':'从梯口上楼'
          b.onclick=()=>safe(()=>travel(path,i===0?'up':'down'))
          row.append(b)
        }
        more.className='row'
        const detail=document.createElement('button'),enter=document.createElement('button')
        detail.textContent=solo===flight.id?'回到房屋':'单看楼梯'
        detail.onclick=()=>safe(()=>{tool='pick';peek=false;solo=solo===flight.id?0:flight.id;refresh()})
        enter.textContent='在上层走动'
        enter.onclick=()=>safe(()=>{
          const a=up.at(-1)!,b=up.at(-4)!
          beginWalk([0,0],a,Math.atan2(a[0]-b[0],a[2]-b[2]))
        })
        more.append(detail,enter)
        el('trips').append(text,row,more)
      }
    }catch(e){set('trips',(e as Error).message)}
  }
  el('settings').hidden=!config
  if(config){
    el('slope').hidden=style==='flat'
    set('pitchLabel',['dome','vault','spire','swept'].includes(style)?'起拱角':'坡度')
    pitch.value=String(config.pitch);eave.value=String(config.eave)
    set('degrees',config.pitch+'°');set('over',config.eave.toFixed(2)+' 米')
  }
  el('controls').hidden=h===undefined||viewOnly
  slider.max=String(Math.max(12,h??0));slider.value=String(h??3.2)
  set('meters',h?.toFixed(1)+' 米')
  el('doors').replaceChildren()
  if(!compare&&!incoming&&t)for(const [i,{door,test}] of checkDoors(snapshot,id).entries()){
    const text=document.createElement('small')
    text.textContent='门 '+(i+1)+'　净宽 '+door.width.toFixed(2)+' 米　净高 '+door.height.toFixed(2)+' 米'
    const b=document.createElement('button')
    b.disabled=!test.pass||!!walking||spawn
    b.textContent=test.pass?'双向已走通　·　试走 '+(i+1):'此门未走通'
    b.onclick=()=>safe(()=>travel(test.routes[0]!.points))
    el('doors').append(text,b)
  }
  const uncovered=!!config&&!compare&&!walking&&!history&&!incoming&&
    (peek||tool==='extend'||tool==='cut'&&view.top)
  if(uncovered)set('badge','临时掀顶 · '+(pending?'预览':'已确认'))
  if(solo&&!config?.masses?.[solo-1]?.stairs)solo=0
  if(solo)set('badge','单看楼梯 · 右键旋转检查')
  view.show(snapshot.site,id,uncovered,solo)
  drawInk()
}
function travel(points:XYZ[],stairs?:'up'|'down'){
  const start=walking=performance.now()
  refresh()
  const distances=[0]
  for(let i=1;i<points.length;i++)distances.push(distances[i-1]+Math.hypot(points[i][0]-points[i-1][0],points[i][2]-points[i-1][2]))
  const length=distances.at(-1)!,speed=length>4?1.48:1.15
  const at=(s:number):XYZ=>{
    s=clamp(s,0,length)
    let i=0
    while(i<points.length-2&&distances[i+1]<s)i++
    const a=points[i],b=points[i+1],t=(s-distances[i])/Math.max(.000001,distances[i+1]-distances[i])
    return a.map((x,k)=>x+(b[k]-x)*t) as XYZ
  }
  function frame(){
    if(walking!==start)return
    const elapsed=(performance.now()-start)/1000
    const s=clamp((elapsed-.55)*speed,0,length),a=at(s-.34),b=at(s+(stairs?.74:.46)),p=at(s)
    // Smooth only the eye. The SDK foot samples are kept intact.
    p[1]=(at(s-.12)[1]+2*p[1]+at(s+.12)[1])/4
    const dx=b[0]-a[0],dz=b[2]-a[2],run=Math.max(.001,Math.hypot(dx,dz))
    const grade=(b[1]-a[1])/run
    // On a small landing looking ahead shows a blank wall. After the last
    // step turn in place to show where the player arrived from.
    const end=elapsed-.55-length/speed
    const t=stairs?clamp(end/1.45,0,1):0,turn=t*t*(3-2*t)
    const yaw=Math.atan2(dx,dz)+turn*Math.PI
    const tilt=clamp(-.18+grade*(grade>0?.35:.88),-.94,.21)
    view.eye(p,[Math.sin(yaw),Math.cos(yaw)],tilt*(1-turn)+(stairs==='up'?-.66:-.07)*turn)
    if(length>4||stairs)set('badge',(t===1?'回看 · ':'')+'脚下高度 '+p[1].toFixed(2)+' 米 · 全程 '+length.toFixed(1)+' 米')
    if(end<(stairs?2.55:.7))requestAnimationFrame(frame)
    else{stop();refresh()}
  }
  requestAnimationFrame(frame)
}

function choose(d:Draft){
  desk.stage(d)
  id=d.id;peek=false
  refresh()
}
function sketch(){
  if(desk.session.preview)desk.session.discard(desk.session.preview.id)
  choices=[];id='';note='';info=''
  if(!strokes.length){refresh();return}
  const {options,contour:c,issues}=suggest(desk.original.site,strokes,[...pixels].sort((a,b)=>a-b)[pixels.length>>1])
  choices=options
  info=strokes.length+' 笔 · '+(c.closed?'首尾已合':c.maybe?'可补口，也可敞开':'开放折线')+
    ' · 首尾相距 '+c.gap.toFixed(2)+' 米'+(c.joins.length?' · 补齐 '+c.joins.length+' 处断笔':'')
  if(options.some(d=>d.roof?.holes||d.roof?.masses))info='画了内外圈。点选下方方案，比较留院和加层。'
  else if(c.closed)info+='。再画一圈可留院或加层。'
  note=issues.join(' ')
  for(const d of options){
    try{choose(d);return}catch(e){note+=' '+(e as Error).message}
  }
  throw Error('这些搭法未通过检查，请退一笔调整。')
}
function refine(d:Draft){
  desk.stage(d)
  solo=0
  id=d.id;peek=false;choices=[];strokes=[];pixels=[];info=d.detail;note='';refresh()
}
function updateSections(spec:Roof|null){
  const rows=el('sections')
  rows.replaceChildren()
  const masses=spec?.masses??[],holes=spec?.holes??[]
  const keys=[...holes.map((_,i)=>-1-i),...masses.map((_,i)=>i)]
  if(!keys.includes(section))section=keys[0]??0
  for(const key of keys){
    const row=document.createElement('div'),select=document.createElement('button'),remove=document.createElement('button'),redraw=document.createElement('button')
    row.className='row'
    const i=key<0?-1-key:key,m=masses[key]
    select.textContent=m?'上层 '+(i+1)+' · '+m.height.toFixed(1)+' 米 · '+names[m.kind]:'内院 '+(i+1)+' · '+holes[i].length+' 条边'
    select.classList.toggle('on',section===key)
    select.onclick=()=>safe(()=>{section=key;refresh()})
    redraw.textContent='重画'
    redraw.onclick=()=>safe(()=>{
      section=key;replacing=i;peek=false;tool=m?'mass':'court'
      view.change('俯视');refresh()
    })
    remove.textContent='移除'
    remove.onclick=()=>safe(()=>{
      const next={...spec!}
      if(m)next.masses=masses.filter((_,j)=>j!==i)
      else next.holes=holes.filter((_,j)=>j!==i)
      changeRoof(next)
    })
    row.append(select,redraw,remove);rows.append(row)
  }
  const chosen=masses[section]
  el('part').hidden=!chosen
  if(chosen){
    rise.value=String(chosen.height);cap.value=chosen.kind
    stairs.value=chosen.stairs??'off'
    btn('shiftStairs').disabled=!chosen.stairs
    set('riseText',chosen.height.toFixed(1)+' 米')
  }
}
function editSection(change:Partial<Mass>){
  const spec=roofOf(shown().site.world,id)
  check(spec?.masses?.[section],'请点选要改的上层。')
  changeRoof({masses:spec.masses.map((m,i)=>i===section?{...m,...change}:m)})
}
function handle(mode:Tool,pts:Screen[]){
  if(mode==='raise')return
  if(mode==='pick'){
    if(desk.session.preview)return
    const hit=view.pick(pts[0])
    clear()
    const part=findPart(desk.original,hit?.object.userData.id??'')
    if(part&&height(part)!==undefined)id=part.id
    else if(hit)info='请点选一栋建筑、一个形体或一段装配。'
    refresh();return
  }
  check(pts.length>=2,'按住左键拖动来画线。')
  if(mode==='draw'){
    const {points,pixelM}=view.trace(pts)
    check(points.some(p=>dist(p,points[0])>.1),'这一笔太短，请画长一点。')
    strokes.push(points);pixels.push(pixelM);sketch();return
  }
  const target=selected()
  check(target&&'sketch' in target,'请先点选一组装配。')
  const site=shown().site
  if(mode==='mass'||mode==='court'){
    const {points,pixelM}=view.trace(pts,target.sketch.origin[1]+target.parameters.lift)
    const drawing=inset(target,points,pixelM)
    const spec=roofOf(site.world,id)??standard
    const masses=spec.masses??[],holes=spec.holes??[]
    if(mode==='mass'){
      const m:Mass={points:drawing.points,height:4.2,kind:'hip',stairs:'auto'}
      const i=replacing??masses.length
      const updated=masses.slice()
      updated[i]=masses[i]?{...masses[i],points:drawing.points}:m
      const preview=()=>{
        if(masses[i])return changeRoof({masses:updated})
        const fit=fitNewStorey(i+1,m.height,height=>{
          updated[i]={...m,height}
          changeRoof({masses:updated})
        })
        if(fit.height!==m.height)drawing.notice+=' 为避开屋脊，上层暂加高 '+fit.height+' 米。'
      }
      try{preview()}
      catch(e){
        if(masses[i]||!(e instanceof Error)||!/楼梯|梯井|梯口|起步处|上层太低/.test(e.message))throw e
        delete m.stairs
        preview()
        drawing.notice+=' '+e.message+' 现预览实心白模。'
      }
      section=i
    }else{
      const i=replacing??holes.length,updated=holes.slice()
      updated[i]=drawing.points
      changeRoof({holes:updated});section=-i-1
    }
    note=drawing.notice;refresh();return
  }
  if(mode==='extend'){
    const {points,pixelM}=view.trace(pts,target.sketch.origin[1]+target.parameters.lift)
    refine(extend(site,target,points,pixelM))
  }else{
    const ids=new Set(site.objects.filter(n=>n.group==='拼造型 '+target.id).map(n=>n.id))
    const hit=view.slash(pts,ids)
    refine(cut(site,target,hit.a,hit.b,hit.id))
  }
}
canvas.oncontextmenu=e=>e.preventDefault()
function beginWalk(p:Screen,landing?:XYZ,yaw?:number){
  const site=shown().site
  const q:XZ=landing?[landing[0],landing[2]]:view.trace([p]).points[0]
  const {floor,ceiling,support}=site.ground.walkSpace(q,landing?.[1]??site.ground.height(q),walker.step)
  const water=site.ground.waterAt(q)
  check(ceiling-floor>=walker.height&&support>=walker.radius&&(water===null||water<=floor)&&
    !site.obstacles.some(o=>o.low<floor+walker.height&&o.high>floor&&overlaps(o,q,walker.radius))&&
    ![...site.ground.roads.values()].some(r=>['wall','fence','rail'].includes(r.route.use)&&r.curve.nearest(q).distance<r.width/2+walker.radius),
    '这里站不下，请另点一块空地。')
  spawn=false
  feet=[q[0],floor,q[1]]
  heading=yaw??view.heading;look=landing?-.51:-.18
  let last=walking=performance.now()
  refresh()
  let previous=NaN,lastLook=NaN,eyeY=floor
  function frame(){
    if(!feet)return
    const now=performance.now(),dt=Math.min((now-last)/1000,.16)
    last=now
    const axis=(a:string,b:string)=>Number(down.has(a))-Number(down.has(b))
    heading+=axis('ArrowLeft','ArrowRight')*dt*1.8
    const x=-Math.sin(heading),z=-Math.cos(heading),f=axis('KeyW','KeyS'),r=axis('KeyD','KeyA')
    const speed=2.1*dt/Math.max(1,Math.hypot(f,r))
    if(f||r)feet=walk(site,feet,(x*f-z*r)*speed,(z*f+x*r)*speed)
    look=clamp(look+axis('ArrowUp','ArrowDown')*dt*1.4,-1.25,1.42)
    if(f||r||heading!==previous||lastLook!==look||Math.abs(eyeY-feet[1])>.0001){
      eyeY=feet[1]+clamp((eyeY-feet[1])*Math.exp(-dt*14),-.16,.16)
      view.eye([feet[0],eyeY,feet[2]],[x,z],Math.tan(look));previous=heading;lastLook=look
      set('badge','脚下　'+feet.map(q=>q.toFixed(2)).join(' / ')+' 米')
    }
    requestAnimationFrame(frame)
  }
  frame()
}
btn('walk').onclick=()=>safe(()=>{
  if(spawn||feet)stop()
  else spawn=true
  refresh()
})
document.onkeydown=e=>{
  if(!walking&&!spawn)return
  if(e.code==='Escape'){stop();refresh();return}
  if(feet){e.preventDefault();down.add(e.code)}
}
document.onkeyup=e=>down.delete(e.code)
window.onblur=()=>down.clear()
const screen=(e:PointerEvent):Screen=>[e.offsetX,e.offsetY]
canvas.onpointerdown=e=>safe(()=>{
  if(feet){dragYaw=e.clientX;dragY=e.clientY;canvas.setPointerCapture(e.pointerId);return}
  if(spawn){beginWalk(screen(e));return}
  if(walking){stop();refresh();return}
  if(loading||gesture)return
  const mode=e.button===1||e.shiftKey?'pan':e.button===2||compare||incoming||desk.session.preview&&desk.session.preview.mode!=='edit'?'orbit':tool
  if(mode==='raise'){
    const p=screen(e),hit=view.pick(p),target=selected()
    check(target&&hit&&findPart(shown(),hit.object.userData.id)?.id===id,'请在当前选中的白模上拖动。')
    const {x,y,z}=hit.point
    const factor='sketch' in target?target.parameters.levels:target.scale[1]
    const px=Math.abs(view.project([x,y+1,z])[1]-p[1])*factor
    check(px>3,'请切换到斜看，或拖动右侧高度条。')
    lift={from:p,base:height(target)!,px}
  }
  gesture={point:screen(e),mode}
  canvas.setPointerCapture(e.pointerId)
  if(mode!=='pan'&&mode!=='orbit'&&mode!=='pick')ink=[gesture.point]
})
canvas.onpointermove=e=>{
  if(feet&&dragYaw!==undefined){heading-=(e.clientX-dragYaw)*.007;look=clamp(look-(e.clientY-dragY)*.005,-1.25,1.42);dragYaw=e.clientX;dragY=e.clientY;return}
  if(!gesture)return
  const p=screen(e),[x,y]=gesture.point
  if(lift){
    slider.value=String(lift.base+(lift.from[1]-p[1])/lift.px)
    set('meters',Number(slider.value).toFixed(1)+' 米')
    drawInk(Number(slider.value));return
  }
  if(gesture.mode==='orbit')view.orbit(p[0]-x,p[1]-y)
  else if(gesture.mode==='pan')view.pan(p[0]-x,p[1]-y)
  else if(ink.length&&dist(ink.at(-1)!,p)>=1.6)ink.push(p)
  gesture.point=p;drawInk()
}
canvas.onpointerup=e=>safe(()=>{
  dragYaw=undefined
  if(!gesture)return
  const {mode}=gesture,pts=[...ink,screen(e)]
  ink=[];gesture=undefined
  if(lift){
    const base=lift.base,value=Number(slider.value)
    lift=undefined
    if(value!==base)refine(resize(shown().site,selected()!,value))
    else refresh()
  }else if(mode!=='pan'&&mode!=='orbit')handle(mode,pts)
  else drawInk()
})
canvas.onpointercancel=()=>{dragYaw=undefined;lift=undefined;ink=[];gesture=undefined;refresh()}
canvas.onwheel=e=>{e.preventDefault();if(!gesture&&!walking){view.zoom(e.deltaY);drawInk()}}
for(const mode of ['draw','pick','cut','raise','extend'] as const)btn(mode).onclick=()=>safe(()=>{
  if(mode==='draw'&&!strokes.length)clear()
  if(mode==='raise'&&view.top)view.change('斜看')
  peek=false
  tool=mode;refresh()
})
for(const [key,mode] of [['top','俯视'],['tilt','斜看'],['back','背面']] as const)
  btn(key).onclick=()=>safe(()=>{stop();view.change(mode);refresh()})
btn('fit').onclick=()=>safe(()=>{stop();view.fit(id);refresh()})
const pitch=el<HTMLInputElement>('pitch'),eave=el<HTMLInputElement>('eave')
const rise=el<HTMLInputElement>('rise'),cap=el<HTMLSelectElement>('cap')
const stairs=el<HTMLSelectElement>('stairs')
stairs.onchange=()=>safe(()=>editSection({stairs:stairs.value==='off'?undefined:stairs.value as Mass['stairs'],variant:undefined}))
btn('shiftStairs').onclick=()=>safe(()=>{
  const m=roofOf(shown().site.world,id)?.masses?.[section]
  check(m?.stairs,'请先选择楼梯。')
  let last:unknown
  for(let attempt=1;attempt<=6;attempt++){
    try{editSection({variant:((m.variant??0)+attempt)%10000});return}
    catch(e){last=e}
  }
  throw last
})
btn('openCeiling').onclick=()=>safe(()=>changeRoof({openCeiling:!roofOf(shown().site.world,id)?.openCeiling}))
rise.oninput=()=>set('riseText',Number(rise.value).toFixed(1)+' 米')
rise.onchange=()=>safe(()=>editSection({height:Number(rise.value)}))
cap.onchange=()=>safe(()=>editSection({kind:cap.value as Mass['kind']}))
for(const key of ['court','mass'] as const)btn(key).onclick=()=>safe(()=>{
  tool=tool===key&&replacing===undefined?'pick':key;peek=false;replacing=undefined
  if(tool===key)view.change('俯视')
  refresh()
})
function changeRoof(change:Partial<Roof>|null){
  const target=selected()
  check(target,'先点选要改的房屋。')
  const was=roofOf(shown().site.world,id)
  const spec=change?{...(was??standard),...change}:null
  if(!spec?.holes?.length&&spec)delete spec.holes
  if(!spec?.masses?.length&&spec)delete spec.masses
  if(spec&&(!spec.openCeiling||spec.masses?.length))delete spec.openCeiling
  const current=desk.session.preview
  if(current&&'sketch' in target&&
    JSON.stringify(roofOf(desk.original.site.world,id))===JSON.stringify(spec)&&
    JSON.stringify(desk.original.manifest.recipes.find(r=>r.id===id))===JSON.stringify(target)){
    desk.session.discard(current.id);info='';peek=false;tool='pick';refresh();return
  }
  const kind=spec?.kind??'open'
  check('sketch' in target||kind!=='dome'&&kind!=='vault','请先选择闭合墙体。')
  const draft='sketch' in target?cover(target,spec):coverBuilding(shown().site,target,kind as Exclude<typeof kind,'dome'|'vault'>)
  if(spec?.holes?.length||spec?.masses?.length){
    draft.detail=[spec.holes?.length&&spec.holes.length+' 座内院',spec.masses?.length&&spec.masses.length+' 块上层'].filter(Boolean).join(' · ')
    const solids=spec.masses?.filter(m=>!m.stairs).length
    if(solids)draft.detail+=' · '+solids+' 块为实心白模'
  }
  if(view.top)view.change('斜看')
  refine(draft)
  tool='pick';replacing=undefined;refresh()
}
btn('peek').onclick=()=>safe(()=>{
  solo=0
  const was=peek||tool==='extend'||tool==='cut'&&view.top
  tool='pick';peek=!was;refresh()
})
for(const kind of ['hip','gable','flat','dome','vault','swept','spire'] as const)btn(kind).onclick=()=>safe(()=>changeRoof({kind}))
btn('terrace').onclick=()=>safe(()=>{
  const target=selected()
  check(target&&'body' in target,'请点选标准建筑。')
  if(view.top)view.change('斜看')
  refine(coverBuilding(shown().site,target,'terrace'));tool='pick';refresh()
})
for(const surface of ['slate','terracotta'] as const)btn(surface).onclick=()=>safe(()=>changeRoof({surface}))
btn('none').onclick=()=>safe(()=>changeRoof(null))
pitch.oninput=()=>set('degrees',pitch.value+'°')
pitch.onchange=()=>safe(()=>changeRoof({pitch:Number(pitch.value)}))
eave.oninput=()=>set('over',Number(eave.value).toFixed(2)+' 米')
eave.onchange=()=>safe(()=>changeRoof({eave:Number(eave.value)}))
slider.oninput=()=>{set('meters',Number(slider.value).toFixed(1)+' 米');drawInk(Number(slider.value))}
slider.onchange=()=>safe(()=>{
  const t=selected()!,value=Number(slider.value)
  if(height(t)!==value)refine(resize(shown().site,t,value))
})
btn('erase').onclick=()=>safe(()=>{strokes.pop();pixels.pop();sketch()})
btn('compare').onclick=()=>safe(()=>{compare=!compare;refresh()})
btn('discard').onclick=()=>safe(()=>{
  stop()
  const p=desk.session.preview
  if(p)desk.session.discard(p.id)
  incoming=undefined;clear();tool='draw';refresh()
})
btn('approve').onclick=()=>safe(()=>{
  const chosen=id
  if(incoming){project=incoming.project;desk=incoming.desk;incoming=undefined}
  else desk.session.approve(desk.session.preview!.id)
  clear();tool=chosen?'pick':'draw';id=chosen;refresh()
})
for(const action of ['undo','redo'] as const)btn(action).onclick=()=>safe(()=>{
  clear();desk.session[action]();refresh()
})
const file=el<HTMLInputElement>('file')
btn('open').onclick=()=>file.click()
file.onchange=async()=>{
  const f=file.files?.[0];file.value=''
  if(!f||loading)return
  loading=true;refresh()
  try{
    const next=await openProject(f),bytes=next.extensions?.get('assemblies.json')
    const temp=new Desk(next.world,bytes&&JSON.parse(new TextDecoder().decode(bytes)))
    clear();incoming={desk:temp,project:next}
  }catch(e){error(e)}
  finally{loading=false;refresh()}
}
btn('save').onclick=async()=>{
  try{
    const {world,manifest}=desk.book.save(),extras=new Map(project.extensions)
    if(manifest.recipes.length||manifest.loose.length)extras.set('assemblies.json',new TextEncoder().encode(JSON.stringify(manifest)))
    download(await saveProject(world,project.media,extras),'草图副本.zaojing')
  }catch(e){error(e)}
}
new ResizeObserver(()=>{
  stop()
  layer.width=view.w;layer.height=view.h;view.frame();drawInk()
}).observe(canvas)
view.frame()
refresh()
