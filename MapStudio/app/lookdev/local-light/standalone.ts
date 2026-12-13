import { blank, Session, type Op, type XZ } from '../../../sdk/index.js'
import { Viewport } from '../../../renderer/viewport.js'
import { installLocalLights, remeasureMount } from '../../../renderer/lookdev/local-light/spatial.js'
import { clean, download, openProject, saveProject, type Project } from '../../files.js'
import { localModelPlanner, rulePlanner, type LightPlanner } from './planner.js'
import { proposeLocalLight, type LocalSelection } from './director.js'
import './studio.css'

/** Independent local lighting station. Integrators with their own Project
 * and toolbar can use proposeLocalLight directly. */
export async function mountLocalStudio(root:HTMLElement,options:{modelBase?:string,planner?:LightPlanner}={}){
  root.innerHTML=`<section class="ll-studio">
    <header><h1>造境 <span>/ 局部灯光</span></h1><div><label class="ll-open">打开工程<input type="file" accept=".zaojing,.json"></label>
    <button data-action="save">保存工程</button></div></header>
    <main><div class="ll-stage"><canvas id="ll-canvas" tabindex="0"></canvas><canvas class="ll-pen"></canvas>
    <div class="ll-camera"><button data-action="orbit">环绕</button><button data-action="walk">漫游</button></div></div>
    <aside><h2>布光</h2><label>选区<select id="ll-mode"><option value="select">点选 / 按名称</option><option value="loop">圈选可见面</option><option value="brush">笔刷</option></select></label>
    <label class="ll-width" hidden>笔刷半径（屏幕像素）<input id="ll-radius" type="number" min="3" max="100" value="22"></label>
    <div class="ll-scope"><span id="ll-selection">按名称指定目标</span><button data-action="clear">清除</button></div>
    <label>灯光指令<textarea id="ll-prompt" rows="3" placeholder="指出受光面，再描述明暗或冷暖"></textarea></label>
    <label>意图规划<select id="ll-provider"><option value="local">本地规则</option><option value="model">本机语言模型</option></select></label>
    <button class="ll-primary" data-action="plan">规划并预览</button>
    <p role="status" id="ll-status">已打开空工程</p><output id="ll-metrics"></output>
    <div class="ll-buttons"><button data-action="before">看原版</button><button data-action="after">看候选</button>
    <button data-action="approve">确认采用</button><button data-action="discard">放弃</button><button data-action="undo">撤销预览</button></div>
    <details class="ll-edit"><summary>编辑灯具</summary>
    <label>工程灯具<select id="ll-lamps"></select></label>
    <div class="ll-fields"></div><button data-action="fixture">预览灯具修改</button></details>
    </aside></main></section>`
  const get=<T extends HTMLElement>(selector:string)=>root.querySelector<T>(selector)!
  const canvas=get<HTMLCanvasElement>('#ll-canvas'),pen=get<HTMLCanvasElement>('.ll-pen')
  const msg=get('#ll-status'),metrics=get('#ll-metrics'),prompt=get<HTMLTextAreaElement>('#ll-prompt')
  const mode=get<HTMLSelectElement>('#ll-mode'),provider=get<HTMLSelectElement>('#ll-provider')
  const lamps=get<HTMLSelectElement>('#ll-lamps')
  provider.querySelector<HTMLOptionElement>('[value=model]')!.disabled=!options.modelBase&&!options.planner
  if(options.planner)provider.value='model'
  let session=new Session(blank()),media:Project['media']=new Map(),selection:LocalSelection={}
  let busy=false,closed=false,original=false
  const lifetime=new AbortController()
  const viewport=new Viewport(canvas,{hit(hit){
    if(busy)return
    selection=hit?.id?{ids:[hit.id]}:{}
    showScope()
  },mark(){},move(){},place(){},status(text){msg.textContent=text},lens(){}})
  const adapter=installLocalLights(viewport)
  const fields:{key:string,label:string,step:string}[]=[
    {key:'power',label:'强度 cd',step:'0.1'},{key:'distance',label:'射程 m',step:'0.1'},
    {key:'cone',label:'全锥角 °',step:'1'},{key:'color',label:'灯色',step:''},
    ...['X','Y','Z'].map((key,i)=>({key:'p'+i,label:key+' m',step:'0.05'})),
    ...['俯仰 X','偏航 Y','滚转 Z'].map((key,i)=>({key:'r'+i,label:key+' °',step:'1'}))]
  for(const f of fields){
    const label=document.createElement('label'),input=document.createElement('input')
    label.textContent=f.label;input.id='ll-'+f.key;input.type=f.key==='color'?'color':'number'
    if(f.step)input.step=f.step
    label.append(input);get('.ll-fields').append(label)
  }
  const field=(k:string)=>get<HTMLInputElement>('#ll-'+k)
  const current=()=>session.preview&&!original?session.preview.world:session.world
  let listedWorld:ReturnType<typeof current>|undefined
  function lampFields(){
    const node=current().nodes.find(n=>n.id===lamps.value)
    if(node?.body.kind!=='light')return
    for(const k of ['power','distance','cone','color'] as const)field(k).value=String(node.body[k])
    field('cone').disabled=node.body.type==='point'||node.locked
    node.position.forEach((n,i)=>field('p'+i).value=String(n))
    node.rotation.forEach((n,i)=>field('r'+i).value=String(n))
  }
  function state(){
    const pending=!!session.preview,chosen=lamps.value
    if(listedWorld!==current()){
      listedWorld=current()
      lamps.replaceChildren()
      for(const n of listedWorld.nodes.filter(n=>n.body.kind==='light')){
        const o=new Option(n.name+(n.locked?'（锁定）':''),n.id);lamps.add(o)
      }
      if([...lamps.options].some(o=>o.value===chosen))lamps.value=chosen
      lampFields()
    }
    for(const b of root.querySelectorAll<HTMLButtonElement>('[data-action]')){
      const a=b.dataset.action
      b.disabled=busy||(['before','after','approve','discard'].includes(a!)&&!pending)||
        (a==='undo'&&(!session.canUndo||pending))||(a==='fixture'&&(pending||!lamps.value||!!session.world.nodes.find(n=>n.id===lamps.value)?.locked))
    }
    for(const el of [mode,provider,prompt,get<HTMLInputElement>('input[type=file]')])el.disabled=busy
  }
  function showScope(){
    const name=selection.ids?.map(id=>viewport.active?.site.objects.find(n=>n.id===id)?.name??id).join('、')
    get('#ll-selection').textContent=selection.mask?(selection.mask.tool==='loop'?'已圈选可见面':'已绘制笔刷选区'):name||'按名称指定目标'
    viewport.showSelection(selection.ids??[])
    drawInk(selection.mask?.trace??[],selection.mask?.tool)
  }
  function drawInk(trace:XZ[],tool?:string){
    const r=canvas.getBoundingClientRect()
    pen.width=Math.max(1,Math.round(r.width));pen.height=Math.max(1,Math.round(r.height))
    if(!trace.length)return
    const ctx=pen.getContext('2d')!
    ctx.beginPath()
    trace.forEach(([u,v],i)=>i?ctx.lineTo(u*r.width,v*r.height):ctx.moveTo(u*r.width,v*r.height))
    ctx.strokeStyle=tool==='brush'?'rgba(247,194,108,.38)':'#f7c26c'
    ctx.lineWidth=tool==='brush'?2*(selection.mask?.radiusUV??field('radius').valueAsNumber/r.height)*r.height:2
    ctx.lineJoin=ctx.lineCap='round'
    if(tool==='loop'){ctx.closePath();ctx.fillStyle='rgba(255,194,104,.1)';ctx.fill()}
    if(trace.length===1){const [u,v]=trace[0];ctx.lineTo(u*r.width+.01,v*r.height)}
    ctx.stroke()
  }
  function setPen(){pen.style.pointerEvents=mode.value==='select'?'none':'auto';get('.ll-width').hidden=mode.value!=='brush'}
  let active:number|undefined,trace:XZ[]=[]
  const uv=(e:PointerEvent):XZ=>{
    const r=pen.getBoundingClientRect()
    return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))]
  }
  pen.onpointerdown=e=>{
    if(busy||e.button!==0)return
    active=e.pointerId;pen.setPointerCapture(active);trace=[uv(e)];selection={};drawInk(trace,mode.value)
  }
  pen.onpointermove=e=>{if(active===e.pointerId){trace.push(uv(e));drawInk(trace,mode.value)}}
  pen.onpointercancel=()=>{active=undefined;trace=[];showScope()}
  pen.onpointerup=e=>{
    if(active!==e.pointerId)return
    active=undefined;pen.releasePointerCapture(e.pointerId);trace.push(uv(e))
    const view=viewport.view()
    try{selection={mask:{trace,tool:mode.value as 'loop'|'brush',view,frame:viewport.measure(view),
      radiusUV:Math.max(3,Math.min(100,field('radius').valueAsNumber||22))/pen.clientHeight}}}
    catch(error){selection={};msg.textContent=(error as Error).message}
    showScope()
  }
  mode.onchange=()=>{selection={};setPen();showScope()}
  lamps.onchange=()=>{lampFields();state()}
  async function refresh(){
    const world=current()
    await viewport.show(world,media,!world.nodes.length,session.world)
    state()
  }
  async function stage(ops:Op[],label:string){
    if(busy||session.preview)throw Error('请先处理当前预览。')
    session.propose(ops,label);original=false;await refresh();metrics.textContent=''
    msg.textContent=label+' · 等待确认'
  }
  async function compare(before:boolean){
    original=before;await refresh();drawInk([])
    msg.textContent=before?'正在查看已确认原版':'正在查看候选'
  }
  async function run(task:()=>Promise<void>){
    if(busy||closed)return
    busy=true;state()
    try{await task()}catch(e){if(!closed)msg.textContent=(e as Error).message}
    finally{busy=false;if(!closed)state()}
  }
  const input=get<HTMLInputElement>('input[type=file]')
  input.onchange=()=>{const file=input.files?.[0];input.value='';if(file)void run(async()=>{
    if(session.preview)throw Error('请先采用或放弃当前预览，再打开工程。')
    const project=await openProject(file)
    await viewport.show(project.world,project.media,!project.world.nodes.length)
    session=new Session(project.world);media=project.media;original=false;selection={}
    await refresh();if(session.world.cameras.length)viewport.look(session.world.cameras[0].view)
    showScope();msg.textContent='已打开 · '+session.world.title;metrics.textContent=''
  })}
  root.onclick=e=>{
    const a=(e.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]')?.dataset.action
    if(!a)return
    void run(async()=>{
      if(a==='plan'){
        if(!prompt.value.trim())throw Error('请填写灯光指令。')
        msg.textContent='正在测量可见面并比较灯位…'
        drawInk([]);viewport.showSelection([])
        const planner=provider.value==='model'?options.planner??localModelPlanner(options.modelBase!):rulePlanner
        const r=await proposeLocalLight(session,viewport,media,selection,prompt.value,planner,lifetime.signal)
        original=false;await refresh()
        const m=r.measured,sign=(n:number)=>(n>=0?'+':'')+n.toFixed(2)
        msg.textContent=r.direction.provider+' · '+(r.partial?'部分达到亮度目标':r.report.reason)+' · 等待确认'
        metrics.textContent=`本轮受光面 ${m.targets} 点，显示亮度 ${sign(m.displayEV)} EV（请求 ${sign(r.direction.intent.exposureEV)} EV），冷暖变化 ${sign(m.warmthDelta)}。遮挡 ${m.occluded} 点。选外 ${m.outside} 点，平均亮度变化 ${(100*m.spillMean).toFixed(2)}%。保护区 ${m.protectedCount} 点，最大变化 ${(100*m.protectedPeak).toFixed(2)}%，新增触顶 ${m.newClips} 点。\n安装依据：${r.report.source}。灯体遮挡复核 ${r.reviewedStations} 个机位。几何拟合 ${r.report.rounds.length-1} 步，实机比较 ${r.rounds.length} 版。`
      }else if(a==='before'||a==='after')await compare(a==='before')
      else if(a==='approve'||a==='discard'){
        const p=session.preview!
        if(a==='approve')session.approve(p.id);else session.discard(p.id)
        original=false;await refresh();metrics.textContent='';msg.textContent=a==='approve'?'已确认 · '+p.label:'已放弃预览'
      }else if(a==='undo'){session.undo();original=false;await refresh();metrics.textContent='';msg.textContent='撤销候选 · 等待确认'}
      else if(a==='save'){download(await saveProject(session.world,media),clean(session.world.title)+'.zaojing');msg.textContent='已保存确认版工程'}
      else if(a==='clear'){selection={};showScope()}
      else if(a==='walk'||a==='orbit'){drawInk([]);mode.value='select';setPen();viewport.setLens(a);msg.textContent=a==='walk'?'WASD 行走，拖动转身，Esc 返回环绕':'右键环绕，滚轮走近'}
      else if(a==='fixture'){
        const node=session.world.nodes.find(n=>n.id===lamps.value)
        if(!node||node.body.kind!=='light')throw Error('请选择工程中的灯具。')
        const xyz=(prefix:string):[number,number,number]=>[0,1,2].map(i=>field(prefix+i).valueAsNumber) as [number,number,number]
        const position=xyz('p'),note=position.some((v,i)=>v!==node.position[i])?remeasureMount(viewport,node,position):node.note
        session.propose([{op:'replace',node:{...node,position,note,rotation:xyz('r'),body:{...node.body,
          power:field('power').valueAsNumber,distance:field('distance').valueAsNumber,cone:field('cone').valueAsNumber,color:field('color').value}}}],'手动编辑灯具')
        original=false;await refresh();msg.textContent='灯具修改 · 等待确认'
      }
    })
  }
  setPen();await refresh()
  return {viewport,get session(){return session},stage,refresh,compare,dispose(){
    closed=true;lifetime.abort();adapter.dispose();viewport.dispose();root.onclick=null;root.replaceChildren()
  }}
}
