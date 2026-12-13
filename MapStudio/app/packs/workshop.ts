import {blank,Session,makeId,type Node,type Op,type View,type Surface} from '../../sdk/index.js'
import {download,openProject,saveProject,clean,type Project} from '../files.js'
import {readPack,parseManifest,previewPack,search,place,type Placement,type Entry} from './index.js'
import {WorkshopView} from './view.js'

type Example={id:string,title:string,story:string,ground:Surface,
  parts:Placement[],cameras:{name:string,view:View}[]}
const el=(key:string)=>document.getElementById(key)!
const input=(key:string)=>el(key) as HTMLInputElement
const button=(key:string)=>el(key) as HTMLButtonElement
const message=(s:string,error=false)=>{el('msg').textContent=s;el('msg').className=error?'error':''}
const mm=(v:number)=>String(+v.toFixed(3))
const report=(e:unknown)=>message(e instanceof Error?e.message:String(e),true)
async function json(path:string){
  const res=await fetch(path)
  if(!res.ok)throw Error('缺少清单 '+path)
  return res.json()
}

export async function workshop(examples:Example[]){
  const view=new WorkshopView(el('view') as HTMLCanvasElement)
  let session=new Session(blank()),media:Project['media']=new Map(),staged:Project['media']|undefined
  let rear=false,original=false,busy=false,dirty=false
  let selection:{entry:Entry,node?:Node}|undefined
  const manifest=await json('/manifest.json'),all=parseManifest(manifest)
  const selector=el('pack') as HTMLSelectElement
  for(const [id,profile] of Object.entries(manifest.profiles) as [string,{label:string}][])
    selector.add(new Option(profile.label,id))
  const current=()=>original||!session.preview?session.world:session.preview.world
  const blobs=()=>!original&&staged?staged:media
  const entries=()=>{
    const byHash=new Map(current().assets.map(a=>[a.hash,a]))
    return all.items.flatMap(part=>{
      const asset=byHash.get(part.sha256)
      return asset?[{part,asset}]:[]
    })
  }
  const thumbs=[new Map<string,string>(),new Map<string,string>()]
  const ready=(v:boolean)=>document.body.dataset.ready=v?'yes':'no'
  function close(){el('edit').hidden=true;selection=undefined}
  function select(entry:Entry,node?:Node){
    if(busy||session.preview)return
    selection={entry,node}
    el('edit').hidden=false
    el('chosen').textContent=entry.asset.name
    const xyz=node?.position??[0,0,0]
    for(const [i,id] of ['x','y','z'].entries())input(id).value=String(xyz[i])
    input('yaw').value=String(node?.rotation[1]??0)
    button('remove').hidden=!node
    button('place').textContent=node?'预览修改':'试放'
  }
  function shelf(){
    const listed=entries(),matches=search(listed,input('query').value)
    el('shelf').replaceChildren()
    el('count').textContent=matches.length+' / '+listed.length+' 件'
    if(!matches.length){
      const hint=document.createElement('div')
      hint.id='empty'
      hint.textContent=listed.length?'换一个词试试。':'先预览导入部件。确认后，点左边的图片就能试放，也可以在下方选一处空间试搭。'
      el('shelf').append(hint)
    }
    for(const entry of matches){
      const {part,asset}=entry,b=document.createElement('button')
      const img=new Image(),size=document.createElement('small')
      img.src=thumbs[+rear].get(part.key)!
      img.alt=''
      size.textContent=part.size.map(mm).join(' × ')
      b.title=[asset.name,...asset.tags,asset.source,asset.license].join(' · ')
      b.dataset.key=part.key
      b.append(img,asset.name,size)
      b.onclick=()=>select(entry)
      b.disabled=!!session.preview
      el('shelf').append(b)
    }
  }
  function controls(){
    const pending=!!session.preview
    for(const id of ['load','save','open','blank','pack'])input(id).disabled=busy||pending
    for(const id of ['approve','discard','compare'])button(id).disabled=busy||!pending
    button('approve').disabled||=original
    button('compare').textContent=original?'看预览':'看原版'
    button('reverse').textContent=rear?'看正面':'看背面'
    el('title').textContent=current().title+'　·　'+current().nodes.length+' 个物件'+(pending?(original?'　原版':'　预览'):'')
    el('examples').replaceChildren()
    for(const e of examples){
      const b=document.createElement('button')
      b.textContent='搭'+e.title
      b.id=e.id
      b.disabled=busy||pending||!!current().nodes.length||!entries().length
      b.onclick=()=>run(()=>stage([
        {op:'info',values:{title:e.title,story:e.story,cameras:e.cameras}},
        {op:'terrain',values:{ground:e.ground}},...place(entries(),e.parts)
      ],e.title,e.cameras[0].view))
      el('examples').append(b)
    }
    el('camera').replaceChildren()
    for(const c of session.preview?.world.cameras.length?session.preview.world.cameras:current().cameras){
      const b=document.createElement('button')
      b.textContent=c.name
      b.onclick=()=>view.move(c.view)
      el('camera').append(b)
    }
    el('camera').hidden=!el('camera').childElementCount
    el('camera').style.display=el('camera').hidden?'none':'flex'
  }
  async function render(reset?:View){
    close()
    const list=entries()
    await view.show(current(),blobs(),list)
    if(reset)view.move(reset)
    const missing=list.filter(e=>!thumbs[+rear].has(e.part.key))
    if(missing.length){
      const loaded=await view.thumbnails(current(),blobs(),missing,rear)
      for(const [key,img] of loaded)thumbs[+rear].set(key,img)
    }
    shelf()
  }
  async function run(action:()=>Promise<void>){
    if(busy)return
    const prior=session.preview
    busy=true
    ready(false)
    controls()
    try{await action()}catch(e){
      if(session.preview&&session.preview!==prior){
        session.discard(session.preview.id)
        staged=undefined
        try{await render()}catch(recovery){report(recovery);return}
      }
      report(e)
    }finally{busy=false;controls();ready(true)}
  }
  async function stage(ops:Op[],label:string,camera?:View){
    if(session.preview)throw Error('请先处理预览。')
    session.propose(ops,label)
    await render(camera)
    message('预览 · '+label+'　可切回原版对照。')
  }
  button('load').onclick=()=>run(async()=>{
    const base=session.revision
    message('正在逐件量尺寸、检查贴图和文件指纹…')
    const data=selector.value==='manifest'?manifest:await json('/'+selector.value+'.json')
    const files=new Map<string,Blob>()
    for(const item of parseManifest(data).items){
      const res=await fetch('/'+item.file)
      if(res.ok)files.set(item.file,await res.blob())
    }
    const pack=await readPack(data,files)
    const preview=previewPack(session,media,pack,base)
    if(!preview.proposal){message('已有 '+preview.reused.length+' 件，没有重复导入。');return}
    staged=preview.media
    await render()
    message('新增 '+(pack.entries.length-preview.reused.length)+' 件，沿用 '+preview.reused.length+' 件。请核对左侧图册。')
  })
  button('compare').onclick=()=>run(async()=>{original=!original;await render()})
  button('reverse').onclick=()=>run(async()=>{rear=!rear;await render()})
  button('discard').onclick=()=>run(async()=>{
    session.discard(session.preview!.id)
    original=false;staged=undefined
    await render()
    message('已放弃，工程未改变。')
  })
  button('approve').onclick=()=>run(async()=>{
    if(original)return
    session.approve(session.preview!.id)
    if(staged)media=staged
    staged=undefined
    dirty=true
    shelf()
    message('已确认 · 第 '+session.revision+' 次修改')
  })
  button('save').onclick=()=>run(async()=>{
    if(session.preview)return
    download(await saveProject(session.world,media),clean(session.world.title)+'.zaojing')
    message('已生成可编辑工程。')
    dirty=false
  })
  async function open(project:Project){
    if(dirty&&!confirm('当前修改还没保存。要离开这个工程吗？'))return
    const previous={session,media}
    session=new Session(project.world)
    media=project.media
    try{
      input('query').value=''
      await render()
      view.move(session.world.cameras[0]?.view)
      dirty=false
      message('已打开 '+session.world.title)
    }catch(e){
      session=previous.session;media=previous.media
      await render()
      throw e
    }
  }
  button('blank').onclick=()=>run(()=>open({world:blank(),media:new Map()}))
  button('open').onclick=()=>input('file').click()
  input('file').onchange=()=>run(async()=>{
    const f=input('file').files?.[0]
    input('file').value=''
    if(f&&!session.preview)await open(await openProject(f))
  })
  input('query').oninput=shelf
  window.addEventListener('keydown',e=>{
    if(busy||e.altKey||e.ctrlKey||e.metaKey||e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return
    const key=e.key.toLowerCase()
    if(!['w','a','s','d'].includes(key))return
    view.step(key==='w'?.16:key==='s'?-.16:0,key==='d'?.16:key==='a'?-.16:0)
  })
  button('place').onclick=()=>run(async()=>{
    if(!selection)return
    const {entry,node}=selection
    const [x,y,z,yaw]=['x','y','z','yaw'].map(k=>input(k).valueAsNumber)
    if(![x,y,z,yaw].every(Number.isFinite))throw Error('请填写坐标和角度。')
    if(node)await stage([{op:'replace',node:{...node,position:[x,y,z],rotation:[node.rotation[0],yaw,node.rotation[2]]}}],'移动 '+node.name)
    else await stage(place([entry],[{key:entry.part.key,at:[x,y,z],yaw,id:makeId('piece')}]),'摆放 '+entry.asset.name)
  })
  button('remove').onclick=()=>run(()=>stage([{op:'delete',id:selection!.node!.id}],'移除 '+selection!.entry.asset.name))
  button('cancel').onclick=close
  let press=[0,0]
  view.canvas.onpointerdown=e=>{press=[e.clientX,e.clientY]}
  view.canvas.onpointerup=e=>{
    if(Math.hypot(e.clientX-press[0],e.clientY-press[1])>4||session.preview||busy)return
    const id=view.pick(e),node=current().nodes.find(n=>n.id===id),body=node?.body
    const entry=body?.kind==='prop'?entries().find(e=>e.asset.id===body.asset):undefined
    if(entry&&node&&!node.anchor&&!node.rest)select(entry,node)
    else close()
  }
  await render()
  controls()
  message('从空地开始，或打开已有的平地物件工程。')
  ready(true)
  return {view,entries,state:()=>({revision:session.revision,pending:!!session.preview,
    assets:session.world.assets.length,nodes:session.world.nodes.length,media:media.size,original})}
}
