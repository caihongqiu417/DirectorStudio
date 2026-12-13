import { blank, Session, RoadGradeAlternative, catalog, matchStroke, extract, interpret, removeNodes, separate,
  toSupport, makeId, suggest, observe, nodeSchema, horizontal, rect, outline, simplify, bounds, readWorld,placeFootprint,
  type Item, type Op, type Stroke, type World, type Node, type XZ, type Provider, type Board, type Action,
  scopeRule, type AuthorScope, type Reference, type ImageBox, type Instructions, type BodyInput, type Selection, type Proposal, type Asset } from '../sdk/index.js'
import { Viewport, type Hit, type Lens, type Tool } from '../renderer/viewport.js'
import type { Pass } from '../renderer/set.js'
import type { Media } from '../renderer/library.js'
import { assetFrom, autosave, boardFrom, clean, download, imageCanvas, json, openProject,
  recover, referenced, saveProject, type Project, type AssetDraft } from './files.js'

type Status={ready:boolean,local:boolean,provider:string,model?:string,vision?:string,generator?:string,video?:boolean,temporal?:boolean,search?:boolean,
  works?:{id:string,title:string,hint:string}[]|null}
export type Tab='scene'|'library'|'board'
export type Panel='object'|'environment'|'camera'|'traversal'
export type Menu='new'|'export'|'add'|'help'|'board'|'generate'|'open'|'logs'|'film'|'asset'|'works'|'favorites'|'keep'
export const roles={style:'参考画面风格',plan:'按俯视图画地图',view:'照着这个角度修改',asset:'参考单个物件'}
import {population} from './review.js'
import {projectChanges} from './project-layers.js'
import {exchangeNavigation} from './travel-points.js'
import {lookup} from './image-search.js'
import {editableRow,repick} from './row-review.js'
import {current,switchDraft,type Round} from './drafts.js'
import {Ideas} from './ideas.js'
import {Building,type Hand} from './building.js'
import {Favorites} from './sets/favorites.js'
import {flatFloor,insideView} from './sets/room.js'
import {PatternDraft,patternItem} from './pattern-draft.js'
import {suggestPattern,adjustPattern,type PatternInput} from '../sdk/index.js'
import {assemblyView,assemblyBytes,openingPreview,type Extensions} from './project-layers.js'

export const kinds={building:'建筑',path:'路径',prop:'道具',scatter:'散布',patch:'地形笔刷',shape:'几何体',light:'光源'}
const idleSky=JSON.stringify(blank().sky)
export const idleTerrain=JSON.stringify(blank().terrain)
export const virgin=(doc:World)=>!doc.nodes.length&&JSON.stringify(doc.terrain)===idleTerrain&&JSON.stringify(doc.sky)===idleSky
export const nextPaint=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))
export const isPen=(tool:Tool):tool is Stroke['tool']=>['line','brush','loop'].includes(tool)
export const canDrawOn=(board:Board)=>board.role==='plan'||board.role==='view'&&!!board.camera
export function reason(e:unknown) {
  if(e&&typeof e==='object'&&'issues' in e&&Array.isArray(e.issues))
    return e.issues.slice(0,3).map(x=>x.path.join('.')+' · '+x.message).join('  ')
  return e instanceof Error?e.message:String(e)
}
const provider:Provider=async(task,signal)=>{
  const res=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(task),signal})
  const data=await res.json()
  if(!res.ok)throw Error(data.error)
  return data
}
type Replacement={project:Project,review:Proposal}

/** The workbench owns transient interaction state. The SDK alone owns the
 * editable document. Every input source enters review through present(). */
export class Workspace {
  constructor(readonly embedded=false){}
  readonly ideas=new Ideas()
  readonly favorites=new Favorites(this,{
    present:(create,after)=>this.present(create,after),paint:()=>this.paint(),
    media:value=>{this.assetMedia=value},provider
  })
  session=new Session(blank())
  media:Media=new Map()
  private extensions?:Extensions
  view!:Viewport
  status?:Status
  private tab:Tab='scene'
  private panel:Panel='environment'
  drawer?:'sources'|'inspector'
  navigation?:{world:World,data:import('../sdk/network.js').NavigationData}
  get left(){return this.tab}
  set left(value:Tab){this.tab=value;this.drawer='sources'}
  get right(){return this.panel}
  set right(value:Panel){this.panel=value;this.drawer='inspector'}
  toggleDrawer=(which:'sources'|'inspector',tab:Tab|Panel)=>{
    if(this.drawer===which&&tab===(which==='sources'?this.left:this.right))this.drawer=undefined
    else if(which==='sources')this.left=tab as Tab
    else this.right=tab as Panel
    this.changed()
  }
  menu?:Menu
  collapse=false
  cleanView=(enabled:boolean)=>{
    this.collapse=enabled
    this.view.updatePlacement()
    this.view.showSelection(enabled?[]:this.selection.ids,enabled?undefined:this.selection.stroke)
    this.changed()
  }
  selection:Selection={ids:[]}
  refs=new Set<string>()
  selectedBoard?:string
  boardInk:XZ[]=[]
  pendingBoard?:Board
  pendingAsset?:AssetDraft
  private assetMedia?:Media
  pendingProject?:Replacement
  compare=false
  busy=''
  warning=''
  gradeOption?:RoadGradeAlternative
  toast=''
  tool:Tool='select'
  lens:Lens='orbit'
  pass:Pass='beauty'
  radius=2
  hand?:Hand
  build?:Building
  private series?:PatternDraft
  get pattern(){
    return this.series?.live(this.session,this.selection.stroke)&&!this.pendingProject?this.series:undefined
  }
  private afterStroke?:Hand
  request=''
  scope?:AuthorScope
  roadCount?:number
  latest?:{model:string,instructions:Instructions,notes:string[],requested:string,observations:string[]}
  plannedReview?:string
  private observers=new Set<()=>void>()
  private tick=0
  private notices=0
  private controller?:AbortController
  private queue=Promise.resolve()
  private perception=new Map<string,Pick<Reference,'boxes'|'observation'>>()
  private after?:()=>void
  private original?:Selection
  private beforeBoard?:string
  reviewCamera?:ReturnType<Viewport['view']>
  returnCamera?:ReturnType<Viewport['view']>
  private autoReview?:string
  private autoFramed=false
  private clearFrame(){
    const canvas=this.view.canvas,area=canvas.getBoundingClientRect()
    const panel=canvas.parentElement?.querySelector('.review')?.getBoundingClientRect()
    const bars=canvas.parentElement?.querySelector('.viewportTop')?.getBoundingClientRect()
    return {width:area.width,height:area.height,top:bars?Math.max(0,bars.bottom-area.top)+12:0,
      bottom:panel?Math.min(area.bottom,panel.top)-area.top-12:area.height}
  }
  previewReady=(id:string)=>{
    if(this.autoReview!==id||this.busy)return
    this.autoReview=undefined
    const p=this.preview
    if(!p||p.id!==id||this.compare||this.board||this.lens!=='orbit'||this.collapse)return
    const {modified,added,removed,fields}=p.diff
    if(fields.some(k=>k!=='assets'||!this.favorites.hand?.laid)||this.pendingProject||this.beforeBoard||!added.length&&!modified.length&&!removed.length)return
    const from=this.view.view()
    if(this.view.frameChanges(this.session.world,p.world,[...modified,...added,...removed],this.clearFrame(),true)){
      this.reviewCamera=from
      this.autoFramed=true
      this.changed()
    }
  }
  returnToOverview=()=>{
    if(this.frozen||!this.returnCamera)return
    this.view.look(this.returnCamera)
    this.returnCamera=undefined;this.changed()
  }
  inspectRoom=()=>{
    if(this.frozen||!this.expanded)return
    try{
      const from=this.view.view()
      this.view.look(insideView(this.expanded,from.aspect))
      this.returnCamera=from
      this.drawer=undefined
      this.select()
      this.notice('点素材库里的「我的搭配」，再点屋内地板就能试摆。')
    }catch(e){this.warn(reason(e))}
  }
  inspectChanges=()=>{
    const review=this.preview
    if(!review||this.busy||this.pendingProject)return
    if(this.reviewCamera){
      this.view.look(this.reviewCamera)
      this.reviewCamera=undefined
    }else{
      const {added,modified,removed}=review.diff
      const from=this.view.view()
      if(this.view.frameChanges(this.session.world,review.world,[...modified,...added,...removed],this.clearFrame()))this.reviewCamera=from
      else this.notice('这次改动没有可定位的物件')
    }
    this.changed()
  }
  private beforeView?:ReturnType<Viewport['view']>
  private beforeInk:XZ[]=[]
  subscribe=(fn:()=>void)=>{this.observers.add(fn);return ()=>this.observers.delete(fn)}
  snapshot=()=>this.tick
  changed=()=>{this.tick++;for(const f of this.observers)f()}
  get preview(){return this.pendingProject?.review??this.session.preview}
  get doc(){return this.compare?this.session.world:this.preview?.world??this.session.world}
  get files(){return this.compare?this.media:this.pendingProject?.project.media??this.assetMedia??this.media}
  private get layers(){return this.pendingProject&&!this.compare?this.pendingProject.project.extensions:this.extensions}
  get assembly(){return assemblyBytes(this.layers)}
  get routeFile(){return this.layers?.get('navigation.json')}
  get assembled(){return !!this.assembly}
  get frozen(){return !!(this.busy||this.preview)}
  get site(){return this.view?.active?.site}
  get board(){return this.doc.boards.find(b=>b.id===this.selectedBoard)}
  get first(){return this.selection.ids[0]}
  get selected(){return this.doc.nodes.find(n=>n.id===this.first)}
  get expanded(){return this.site?.byId.get(this.first)}
  get canCancel(){return !!this.controller}
  get items(){return catalog(this.doc)}
  get blank(){return virgin(this.doc)}
  get welcome(){return this.blank&&!this.board&&!this.frozen&&!this.hand&&!this.selection.stroke&&!this.ideas.prompt&&
    !this.refs.size&&!this.selection.hit&&this.lens==='orbit'&&this.tool==='select'}
  async mount(canvas:HTMLCanvasElement){
    this.view=new Viewport(canvas,{
      hit:(hit,shift)=>this.hit(hit,shift),mark:s=>this.mark(s),move:(id,by)=>this.move(id,by),
      place:hit=>this.place(hit),guide:hit=>this.guide(hit),status:this.notice,lens:l=>{this.lens=l;this.changed()},
    })
    const status=fetch('/api/status').then(r=>r.json()).then(value=>{this.status=value;this.changed()})
      .catch(()=>this.notice('暂时连不上 AI，仍可画地图、放物件。'))
    await this.run('正在打开工作台',async()=>{
      void this.favorites.refresh().catch(()=>this.notice('暂时读不到本机收藏，仍可编辑地图。'))
      const last=this.embedded?undefined:await recover().catch(e=>{this.warn(reason(e))})
      if(last){this.session=new Session(last.world);this.media=last.media;this.extensions=last.extensions}
      await this.paint()
      await status
      if(last?.world.cameras.length)this.view.look(last.world.cameras.at(-1)!.view)
      else this.view.frame()
    })
    const page=new URL(location.href),id=page.searchParams.get('work')
    if(id&&this.site){
      page.searchParams.delete('work')
      history.replaceState(history.state,'',page)
      await this.tryWork(id)
    }else if(this.status?.works===null)this.notice('作品清单有误，仍可打开本机工程。')
  }
  notice=(message:string)=>{
    this.toast=message
    const k=++this.notices
    window.setTimeout(()=>{if(k===this.notices){this.toast='';this.changed()}},4000)
    this.changed()
  }
  warn=(message:string,option?:RoadGradeAlternative)=>{this.gradeOption=option;this.warning=message;this.changed()}
  tryGrade=()=>{
    const option=this.gradeOption
    if(!option)return
    const {op,percent,base}=option
    const name=op.op==='replace'?op.node.name:'道路'
    return this.run('准备改动',()=>this.present(()=>this.session.propose([op],name+' · 坡度上限 '+percent+'%',base)))
  }
  popup=(menu?:Menu)=>{this.menu=menu;this.changed()}
  async run(label:string,fn:()=>Promise<void>|void){
    if(this.busy)return
    this.warning='';this.gradeOption=undefined;this.busy=label;this.changed()
    // A background studio tab can be a hidden iframe with suspended animation frames.
    try{if(!this.embedded)await nextPaint();await fn()}
    catch(e){if(this.controller?.signal.aborted)this.notice('已取消');else this.warn(reason(e),e instanceof RoadGradeAlternative?e:undefined)}
    finally{this.busy='';this.controller=undefined;this.view?.updatePlacement();this.changed()}
  }
  cancel=()=>{this.controller?.abort()}
  private async paint() {
    const site=assemblyView(this.doc,this.assembly)
    const shown=await this.view.show(this.doc,this.files,this.blank,this.compare?this.preview?.world:this.session.world,site)
    if(!shown)throw Error('切换视图时出现新的方案。')
    this.focus()
  }
  private focus(){
    this.view?.showSelection(this.selection.ids,this.selection.stroke)
    this.changed()
  }
  private persist(){
    if(this.embedded)return
    const doc=this.session.world
    const files=referenced(doc,this.media)
    const layers=this.extensions
    this.queue=this.queue.then(()=>autosave(doc,files,layers)).catch(e=>this.warn('恢复副本写入失败，请手动保存工程。'+reason(e)))
  }
  private async present(create:()=>Proposal,after?:()=>void){
    if(this.preview)throw Error('请先处理当前预览。')
    const old=this.doc, proposal=create()
    this.autoReview=proposal.id
    this.autoFramed=false
    if(this.site?.world===old&&old.nodes.some(n=>n.body.kind==='scatter'&&n.body.grove))population(old,this.site)
    this.reviewCamera=undefined
    this.menu=undefined;this.after=after;this.toast=''
    this.original=this.selection;this.beforeBoard=this.selectedBoard
    this.beforeInk=this.boardInk;this.boardInk=[]
    this.beforeView=this.pendingProject?this.view.view():undefined
    this.selection={ids:[]};this.selectedBoard=undefined
    this.setTool('select')
    if(proposal.diff.fields.includes('boards')){
      this.left='board'
      this.selectedBoard=proposal.world.boards.find(b=>!old.boards.some(o=>o.id===b.id&&JSON.stringify(o)===JSON.stringify(b)))?.id
    }else if(proposal.diff.fields.includes('assets'))this.left='library'
    this.busy='生成预览';this.changed()
    try {
      await this.paint()
      if(this.pendingProject){
        const take=this.doc.cameras.at(-1)
        if(take)this.view.look(take.view)
        else this.view.frame()
      }
    } catch(e) {
      if(this.pendingProject)this.pendingProject=undefined
      else this.session.discard(proposal.id)
      this.selection=this.original;this.selectedBoard=this.beforeBoard
      this.boardInk=this.beforeInk
      await this.paint()
      if(this.beforeView)this.view.look(this.beforeView)
      throw e
    }
  }
  stage=(ops:Op[]|(()=>Op[]),label:string,after?:()=>void)=>this.run('准备改动',()=>
    this.present(()=>this.session.propose(typeof ops==='function'?ops():ops,label),after))
  undo=(redo=false)=>this.run(redo?'准备重做':'准备撤销',()=>this.present(()=>redo?this.session.redo():this.session.undo()))
  decide=(approved:boolean)=>this.run(approved?'确认改动':'撤回预览',async()=>{
    const review=this.preview
    if(!review)return
    if(approved&&this.compare)throw Error('请先切回预览。')
    if(approved&&this.pattern?.pendingCount)throw Error('请先试摆刚填的数量。')
    this.compare=false
    if(approved) {
      if(this.view.active?.site.world!==review.world)throw Error('视口与预览不一致。')
      const opening=!!this.pendingProject
      if(this.pendingProject){
        const {world,media}=this.pendingProject.project
        this.extensions=this.pendingProject.project.extensions
        this.session=new Session(world);this.media=media
        this.returnCamera=undefined
        this.pendingProject=undefined
        this.refs.clear();this.request='';this.scope=undefined;this.roadCount=undefined;this.latest=undefined
        await this.paint()
      }else this.session.approve(review.id)
      if(this.assetMedia){this.media=this.assetMedia;this.assetMedia=undefined}
      this.refs=new Set([...this.refs].filter(id=>this.doc.boards.some(b=>b.id===id)))
      this.boardInk=[]
      this.persist()
      this.after?.()
      const stay=this.original?.ids.filter(id=>this.site?.byId.has(id)||this.doc.nodes.some(n=>n.id===id))??[]
      const added=review.mode==='edit'&&review.diff.added.length===1&&this.session.world===review.world
        ?this.doc.nodes.find(n=>n.id===review.diff.added[0]):undefined
      if(opening)this.selection={ids:[]}
      else if(added?.body.kind==='scatter'&&added.body.grove)this.select(added.id)
      else if(!this.selection.ids.length)this.selection={ids:stay}
      this.notice('已确认 · '+review.label.slice(0,38))
    }else{
      if(this.pendingProject)this.pendingProject=undefined
      else this.session.discard(review.id)
      this.assetMedia=undefined
      this.selection=this.original??{ids:[]};this.selectedBoard=this.beforeBoard
      this.boardInk=this.beforeInk
      await this.paint()
      if(this.beforeView)this.view.look(this.beforeView)
    }
    this.ideas.finish(this.session,approved)
    this.favorites.hand=undefined
    this.series=undefined
    if(this.build?.active)this.setTool('select')
    if(!approved&&this.reviewCamera)this.view.look(this.reviewCamera)
    if(approved&&this.reviewCamera&&this.autoFramed)this.returnCamera??=this.reviewCamera
    this.autoReview=undefined
    this.reviewCamera=undefined
    this.after=undefined
    this.focus()
  })
  compareVersion=()=>this.run('切换对照',async()=>{
    if(!this.preview)return
    this.compare=!this.compare
    await this.paint()
  })
  open=(file?:File)=>this.run(file?'读取工程':'新建场景',()=>this.previewFile(file))
  tryWork=(id:string)=>this.run('正在准备作品预览',async()=>{
    this.popup()
    if(!this.status?.works?.some(work=>work.id===id))throw Error('这份作品暂时打不开，请从作品里重新挑一张。')
    const response=await fetch('/api/works/'+encodeURIComponent(id)+'.zaojing')
    if(!response.ok)throw Error('这份作品暂时打不开，原工程已保留。')
    await this.previewFile(new File([await response.blob()],id+'.zaojing'))
  })
  private async previewFile(file?:File){
    const {project,count}=file?openingPreview(await openProject(file)):{project:{world:readWorld(blank()),media:new Map()},count:0}
    await this.present(()=>{
      const {world}=project
      const review:Proposal={id:makeId('project'),base:this.session.revision,world,mode:'edit',
        label:(file?'打开工程 · ':'新建工程 · ')+(count?'恢复 '+count+' 种模型的门洞 · ':'')+world.title,
        diff:projectChanges(this.session.world,this.extensions,project)}
      this.pendingProject={project,review}
      return review
    })
  }
  archive=()=>saveProject(this.session.world,this.media,this.extensions)
  save=()=>this.run('打包已确认的工程',async()=>{
    const name=clean(this.session.world.title)+'.zaojing'
    download(await this.archive(),name)
  })
  exchange=()=>this.run('编译已确认的场景与材质',async()=>{
    this.popup()
    const doc=this.session.world
    const media=this.media,navigation=exchangeNavigation(doc,this.extensions?.get('navigation.json'),this.navigation)
    const {exportExchange}=await import('../renderer/exchange.js')
    const file=await exportExchange(doc,media,navigation,message=>{this.busy=message;this.changed()})
    download(file,clean(doc.title)+'.zaojing.zip')
  })
  capture=()=>this.run('正在截取视口',async()=>{
    this.menu=undefined
    this.view.showSelection([])
    try{download(await this.view.capture(),clean(this.doc.title)+'-'+this.pass+'.png')}
    finally{this.focus()}
  })
  setTool=(tool:Tool,hand?:Hand)=>{
    if(!this.preview||!this.favorites.hand?.laid)this.favorites.hand=undefined
    if(!this.preview)this.series=undefined
    this.afterStroke=undefined
    this.tool=tool;this.hand=hand
    if(tool==='place'&&hand)this.build=new Building(hand)
    else if(!this.preview||!this.build?.active)this.build=undefined
    if(this.view)this.view.tool=tool
    if(tool==='place'){this.selectedBoard=undefined;this.toast='';this.view?.updatePlacement?.()}
    this.changed()
  }
  setPass=(p:Pass)=>{this.pass=p;this.view.setPass(p);this.changed()}
  setLens=(l:Lens)=>{
    if(!this.preview&&this.lens!==l)this.returnCamera=undefined
    this.selectedBoard=undefined
    if(l==='walk'&&!this.build?.active)this.setTool('select')
    this.view.setLens(l);this.view.canvas.focus();this.changed()
  }
  setRadius=(r:number)=>{this.radius=r;this.view.radius=r;this.changed()}
  select=(id?:string,multi=false)=>{
    if(!this.preview&&this.favorites.hand)this.setTool('select')
    if(!this.preview)this.series=undefined
    const ids=new Set(multi?this.selection.ids:[])
    if(id){if(ids.has(id))ids.delete(id);else ids.add(id)}
    if(this.gradeOption){this.gradeOption=undefined;this.warning=''}
    if(this.scope==='arrange'&&(ids.size!==1||!ids.has(this.first)))this.scope=undefined
    this.selection={ids:[...ids]};this.boardInk=[]
    if(ids.size&&!(this.drawer==='inspector'&&this.right==='traversal'))this.right='object'
    this.focus()
  }
  hit=(h:Hit|null,shift=false)=>{
    if(this.preview&&this.ideas.current?.origin&&!this.busy&&!this.compare){
      this.ideas.focus=h?.id
      this.view.showSelection(h?.id?[h.id]:[])
      this.changed()
      return
    }
    if(this.frozen)return
    this.select(h?.id,shift)
    if(h&&(!h.id||this.right==='traversal'))this.selection.hit=horizontal(h.point)
    this.changed()
  }
  mark=(stroke:Stroke,ink:XZ[]=[])=>{
    if(this.frozen||!this.site)return
    this.series=undefined
    this.boardInk=ink
    const ids=stroke.tool==='line'?this.selection.ids:matchStroke(this.site,stroke).map(n=>n.id)
    if(ids.length&&stroke.surface&&!(this.drawer==='inspector'&&this.right==='traversal'))this.right='object'
    this.warning='';this.gradeOption=undefined
    if(this.scope==='arrange')this.scope=undefined
    this.selection={ids,stroke}
    this.focus()
    const pending=this.afterStroke
    if(pending&&!stroke.surface){
      this.afterStroke=undefined
      this.add(pending.body,pending.name)
    }
  }
  move=(id:string,[dx,dz]:XZ)=>{
    if(this.frozen)return
    if(!this.selection.ids.includes(id))this.select(id)
    this.action({action:'edit',target:'selection',dx,dz},'移动所选物件')
  }
  action=(a:Action,label:string)=>this.stage(()=>{
    if(!this.site)throw Error('场景正在加载。')
    return interpret(this.site,{summary:label,actions:[a]},{selection:this.selection})
  },label)
  remove=(ids=this.selection.ids)=>this.stage(()=>removeNodes(this.site!,ids),'移除 '+ids.length+' 个对象')
  split=(id:string)=>{
    let active=''
    this.stage(()=>{
      const {ops,promoted}=separate(this.site!,[id])
      active=promoted.get(id)!.id
      return ops
    },'把散布实例转为独立物件',()=>this.select(active))
  }
  private get canPlace(){
    return !!this.build&&!this.busy&&!this.compare&&!this.collapse&&this.lens!=='walk'&&!this.board&&
      this.tool==='place'&&this.site?.world===this.doc&&this.preview?.id===this.build.token
  }
  private sample=(hit:Hit)=>this.build!.sample(this.site!,hit,(h,size)=>this.view.support(h,size),
    (p,ceiling)=>this.view.surfaceBelow(hit)(p,ceiling))
  private guide(hit:Hit){
    if(this.favorites.hand&&!this.preview&&!this.busy&&!this.collapse){
      return this.favorites.hand.guide(hit.point,!!hit.id&&!flatFloor(this.site!,hit))
    }
    if(!this.canPlace)return
    if(this.build?.page==='pick'){
      const n=hit.id&&this.site!.byId.get(hit.id)
      if(!n||!['light','building','prop','shape'].includes(n.body.kind))return
      return {...placeFootprint(this.site!,n),origin:n.position,yaw:n.rotation[1],blocked:!!(n.rotation[0]||n.rotation[2])}
    }
    try{return this.sample(hit).guide}
    catch{try{return this.build!.blocked(this.site!,hit)}catch{return}}
  }
  tune=(update:(b:Building)=>void)=>{
    if(!this.build||this.busy||this.compare)return
    update(this.build)
    this.hand=this.build.next.hand
    this.view.updatePlacement();this.changed()
  }
  private async revisePieces(build:Building,pieces:Node[]){
    const p=this.preview
    if(!p||p.id!==build.token||this.compare)throw Error('请先返回这组预览。')
    await switchDraft(this.session,p,build.ops,build.insert(pieces),'一起摆放 · '+pieces.length+' 件',
      ()=>this.paint(),next=>{build.token=next.id})
  }
  rewindPiece=(redo=false)=>this.run(redo?'放回一件':'退一件',async()=>{
    const b=this.build
    if(!b?.active||this.compare)return
    const count=b.count+(redo?1:-1)
    await this.revisePieces(b,b.recall(count))
    b.count=count;b.hint=undefined
  })
  place=(hit:Hit)=>{
    if(this.favorites.hand){
      if(this.frozen||this.collapse)return
      if(hit.id&&!flatFloor(this.site!,hit)){this.warn('请点空地或屋内地板，整组物件会一起放下。');return}
      return this.favorites.click(hit.point,hit.id)
    }
    const b=this.build
    if(!b||!this.canPlace)return
    if(b.page==='pick'){
      const n=hit.id&&this.site!.byId.get(hit.id)
      if(!n){this.warn('点一下想照着摆的物件，原件会留在原处。');return}
      try{this.warning='';this.tune(v=>v.pick(n))}catch(e){this.warn(reason(e))}
      return
    }
    // Resolve before any camera/scene changes. The same footprint and
    // support query also drive the pointer outline.
    let result:ReturnType<Building['sample']>
    try{result=this.sample(hit)}catch(e){this.warn(reason(e));return}
    const {guide,hint,node}=result
    const label='放置 '+node.name+(hint?' · '+hint:'')
    if(!b.repeat)return this.stage(b.insert([node]),label,()=>this.select(node.id))
    return this.run('摆放 '+node.name,async()=>{
      if(b.active)await this.revisePieces(b,b.all.concat(node))
      else{
        try{
          await this.present(()=>this.session.propose(b.insert([node]),label),()=>{this.selection={ids:[]}})
        }catch(e){
          this.build=b;this.hand=b.next.hand;this.tool=this.view.tool='place';throw e
        }
      }
      b.accept(node,this.preview!.id,hint)
      this.autoReview=undefined
      this.build=b;this.hand=b.next.hand;this.tool=this.view.tool='place'
      this.view.landed(guide)
    })
  }
  startPattern=()=>{
    const stroke=this.selection.stroke
    if(this.frozen||!stroke||!this.site||stroke.surface||stroke.tool==='brush')return
    this.series=new PatternDraft(this.session,this.site,stroke,this.request)
    this.warning=''
    this.changed()
  }
  closePattern=()=>{
    if(this.preview||this.busy)return
    this.series=undefined
    this.warning=''
    this.changed()
  }
  changePattern=(change:Partial<PatternInput>|'ask')=>this.run(change==='ask'?'在挑选搭配':'沿着笔迹试摆',async()=>{
    const d=this.pattern
    if(!d||this.compare)return
    const prior=this.preview
    const requested=change==='ask'?d.text.trim():undefined
    if(prior&&change==='ask')change=adjustPattern(d.closed,d.text)??change
    if(change==='ask'){
      const controller=this.controller=new AbortController(),text=d.text.trim()
      this.changed()
      const intent=await suggestPattern(d.site,d.closed,text,provider,controller.signal)
      controller.signal.throwIfAborted()
      this.controller=undefined
      if(d!==this.pattern||d.text.trim()!==text)throw Error('笔迹或想法已改变，请再试一次。')
      const pieces=intent.assets.map(id=>patternItem(d.site.library.get(id)!))
      change={pieces,count:intent.count??Math.max(d.input.count,pieces.length),
        facing:intent.facing??d.input.facing}
    }
    const {input,plan,title}=d.propose(change)
    if(prior&&d.plan){
      await switchDraft(this.session,prior,d.plan.ops,plan.ops,title,()=>this.paint(),p=>{d.token=p.id})
    }else{
      await this.present(()=>this.session.propose(plan.ops,title,d.base.base),()=>{
        if(d.usedText)this.request=''
        this.selection={ids:d.plan!.nodes.map(n=>n.id)}
      })
    }
    d.accept(input,plan,this.preview!.id)
    if(requested){
      if(requested===this.request.trim())d.usedText=true
      d.text=''
    }
  })
  useAsset=(item:Item,variant?:number)=>{
    const {id:asset,name,solid}=item
    if(variant!==undefined&&(!Number.isInteger(variant)||variant<0||variant>=(item.variants?.length??1))){
      this.warn('这个模型没有所选变体，请重新选择。')
      return
    }
    // An ordinary catalogue tile still allows randomized scatter. An
    // explicit search hit (including variant zero) fixes the entire stroke.
    const pick=item.variants&&variant!==undefined?{variant}:{}
    if(this.pattern&&!this.preview)return this.changePattern(this.pattern.next(patternItem(item,pick.variant)))
    const box=item.bounds?.[variant??0]
    const caption=name+(pick.variant!==undefined?' · 第 '+(pick.variant+1)+' 款':'')
    if(this.selection.stroke?.surface){
      const summary='替换选中模型为 '+caption
      this.stage(()=>{
        const site=this.site!
        const ops=interpret(site,{summary,actions:[{action:'edit',target:'selection',asset}]},{selection:this.selection})
        for(const op of ops){
          // Extraction can also update a scatter's exclusion mask. Only
          // modify the final prop replacement, not its source or neighbours.
          if(op.op!=='replace'||op.node.body.kind!=='prop'||op.node.body.asset!==asset)continue
          const n=nodeSchema.parse(op.node)
          if(n.body.kind!=='prop')continue
          if(item.variants)n.body.variant=variant??0
          else if(item.source!=='procedural')delete n.body.variant
          const before=site.byId.get(n.id),host=n.rest&&site.byId.get(n.rest)
          if(host&&box&&before?.body.kind==='prop'){
            const old=site.library.get(before.body.asset)!,bounds=old.bounds
            const low=bounds?.length?bounds[(before.body.variant??0)%bounds.length].low:0
            const delta=(low*(before.body.height??old.height)-box.low*(n.body.height??item.height))*n.scale[1]
            n.position[1]+=toSupport(host,[0,delta,0],site.library,true)[1]
          }
          op.node=n
        }
        return ops
      },summary)
    }else if(this.selection.stroke&&item.wildflower){
      this.action({action:'plant',assets:[asset],name},'种一片'+name)
    }else if(this.selection.stroke){
      const radius=box&&pick.variant!==undefined?Math.hypot(box.width,box.depth)*item.height/2:item.radius
      const summary='沿笔迹散布 '+caption
      const action:Action={action:'scatter',assets:[asset],name:name+'分布',
        density:100/Math.max((radius*3)**2,(item.height*.52)**2,1),spacing:Math.max(radius*2,item.height*.34)}
      this.stage(()=>{
        const ops=interpret(this.site!,{summary,actions:[action]},{selection:this.selection})
        for(const op of ops)if(op.op==='insert'&&op.node.body.kind==='scatter')Object.assign(op.node.body,pick)
        return ops
      },summary)
    }else this.setTool('place',{name,body:{kind:'prop',asset,solid,...pick}})
    this.menu=undefined;this.changed()
  }
  add=(body:BodyInput,name:string)=>{
    this.popup()
    const s=this.selection.stroke
    if(body.kind==='path'||body.kind==='scatter'||body.kind==='patch'||body.kind==='shape'&&body.shape==='extrusion'){
      const line=body.kind==='path'
      if(!s||s.surface||line!==(s.tool==='line')){
        // An explicit "add road/river" already specifies a use. The general
        // drawing tools, in contrast, keep the ink available for a prompt.
        this.select()
        if(this.board&&!canDrawOn(this.board))this.selectedBoard=undefined
        this.view.surfacePen=false
        this.setTool(line?'line':'loop')
        this.afterStroke={body,name}
        this.notice((line?'按住鼠标画一条线':'按住鼠标圈出范围')+'，松开就能预览'+name+'。')
        return
      }
      const id=makeId(body.kind)
      this.stage(()=>{
        if(s.surface)throw Error('请切换到地表模式重新绘制。')
        const shape=body.kind==='path'?{...body,points:s.points}:{...body,area:outline(s)}
        return [{op:'insert',node:{id,name,body:shape}}]
      },'从笔迹创建'+name,()=>this.select(id))
    }else this.setTool('place',{name,body})
  }
  toggleRef=(id:string)=>{
    if(this.refs.has(id))this.refs.delete(id)
    else this.refs.add(id)
    this.changed()
  }
  useBoard=(board:Board)=>{
    this.selectedBoard=board.id;this.left='board';this.select()
    if(board.role==='view'&&board.camera)this.view.look(board.camera)
    this.changed()
  }
  editBoard=(b:Board)=>{this.pendingBoard=b;this.popup('board')}
  uploadBoard=(file?:File)=>this.run('读取参考图',async()=>{
    const view=this.view.view()
    this.view.showSelection([])
    try{
      this.editBoard(await boardFrom(file??await this.view.capture(),file?.name??'视口 · '+(this.doc.boards.length+1),this.media,file?'style':'view',file?undefined:view))
    }finally{this.focus()}
  })
  storeBoard=(board:Board)=>this.stage([{op:'board',board}],'参考图 · '+board.name,()=>{
    this.refs.add(board.id);this.useBoard(board)
  })
  private async assetPreview(blob:Blob,name:string,source?:string){
    if(this.preview||this.pendingAsset)throw Error('请先处理当前预览。')
    const draft=await assetFrom(blob,name,source)
    if(this.controller?.signal.aborted){draft.release();return}
    const existing=this.doc.assets.find(a=>a.hash===draft.asset.hash)
    if(existing){draft.release();throw Error('该模型已在素材库中，名称为「'+existing.name+'」。')}
    this.pendingAsset=draft
    this.popup('asset')
  }
  dismissAsset=()=>{
    this.pendingAsset?.release()
    this.pendingAsset=undefined
    this.popup()
  }
  reviewAsset=(asset:Asset)=>this.run('准备素材预览',async()=>{
    const draft=this.pendingAsset
    if(!draft||draft.asset.hash!==asset.hash)throw Error('素材已变化，请重新导入。')
    this.assetMedia=new Map(this.media).set(asset.hash,draft.blob)
    try{
      await this.present(()=>this.session.propose([{op:'asset',asset}],'导入 '+asset.name),()=>this.useAsset(this.items.get(asset.id)!))
    }catch(e){
      this.assetMedia=undefined
      this.popup('asset')
      throw e
    }
    draft.release()
    this.pendingAsset=undefined
  })
  uploadAsset=(file:File)=>this.run('检查模型与比例',()=>this.assetPreview(file,file.name))
  generateAsset=(description:string,id?:string)=>this.run('等待模型生成服务',async()=>{
    const active=this.doc.boards.find(b=>b.id===id)
    const image=active?(await imageCanvas(this.media.get(active.hash)!,1536)).toDataURL('image/png'):undefined
    this.controller=new AbortController();this.menu=undefined;this.changed()
    const res=await fetch('/api/asset',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({description,image}),signal:this.controller.signal})
    if(!res.ok)throw Error((await res.json()).error)
    await this.assetPreview(await res.blob(),description.slice(0,64)||active!.name,this.status?.generator??undefined)
  })
  get row(){
    const p=this.preview
    if(!p||p.id!==this.plannedReview||!this.latest||this.compare)return
    return editableRow(p,this.latest.instructions)
  }
  repick=(at:number,id:string,variant:number)=>this.run('重新摆放',async()=>{
    const p=this.preview,latest=this.latest
    if(!p||!latest||p.id!==this.plannedReview||this.compare)return
    const {next,restore,name}=repick(this.session.world,p,latest.instructions,at,id,variant)
    // A new opaque proposal invalidates the previous confirm button. Preserve
    // original selection, compare camera, and the one approval/undo boundary.
    await switchDraft(this.session,p,restore,next,p.label,()=>this.paint(),r=>{this.plannedReview=r.id})
    latest.notes.push('预览中把第 '+(at+1)+' 件换成了'+name+(this.items.get(id)?.variants?'，第 '+(variant+1)+' 款':'')+'。')
  })
  searchImage=(image:string,box?:ImageBox)=>{
    this.controller=new AbortController()
    this.changed()
    return lookup(this,image,this.controller.signal,box?[box]:undefined)
  }
  private async showOption(round:Round){
    if(!current(round,this.session))throw Error('工程已变化，请重新预览。')
    const option=round.options[round.index],p=this.preview
    if(!option)throw Error('没有找到这个方案。')
    if(p){
      if(this.compare||p.id!==this.ideas.token||!this.ideas.current)throw Error('请先返回当前预览。')
      await switchDraft(this.session,p,this.ideas.current.ops,option.ops,round.title,
        ()=>this.paint(),next=>{this.ideas.token=next.id})
    }else await this.present(()=>this.session.propose(option.ops,round.title,round.base),()=>{
      if(option.origin)this.request=''
    })
    this.ideas.begin(round,this.preview!.id)
    this.changed()
  }
  changeOption=(index?:number|'forward')=>this.run('切换方案',async()=>{
    const active=this.ideas.active
    if(!active||!this.preview||this.ideas.token!==this.preview.id)return
    const target=index==='forward'?this.ideas.forward:index===undefined?active.parent:{...active,index}
    if(target)await this.showOption(target)
  })
  tryAnother=()=>this.run('构思另一版',async()=>{
    if(this.compare||!this.ideas.canVary)return
    const controller=this.controller=new AbortController()
    this.changed()
    const round=await this.ideas.another(this.session,provider,controller.signal)
    this.controller=undefined
    await this.showOption(round)
  })
  tryRoutes=()=>this.run('比较走法',async()=>{
    const controller=this.controller=new AbortController()
    this.changed()
    const round=await this.ideas.routes(this.session,structuredClone(this.selection),controller.signal)
    this.controller=undefined
    await this.showOption(round)
  })
  get canImagine(){
    return !this.scope&&!this.refs.size&&!this.board&&
      (!this.selection.stroke||!this.request.trim()&&!this.selection.stroke.surface)
  }
  get canAnswer(){
    return this.ideas.prompt?.turn.answer==='selection'&&!!(this.ideas.active?this.ideas.focus:this.selection.ids.length)
  }
  imagine=()=>this.run('试着摆一摆',async()=>{
    const request=(this.ideas.active?this.ideas.text:this.request).trim()
    if(!this.site||this.compare||!request&&!this.canAnswer&&(!this.selection.stroke||this.selection.stroke.surface))return
    const controller=this.controller=new AbortController(),session=this.session
    const stamp=()=>JSON.stringify([this.preview?.id,this.selection,this.selectedBoard,[...this.refs],this.scope,this.ideas.focus])
    const key=stamp()
    this.changed()
    const selection=structuredClone(this.selection)
    if(!request&&!this.canAnswer&&selection.stroke?.tool==='line'&&!selection.stroke.surface)selection.ids=[]
    const result=await this.ideas.request({session,request:request||(this.canAnswer?'选中的物件':''),answerByPick:!request&&this.canAnswer,
      view:this.view.view(),selection,provider,signal:controller.signal})
    controller.signal.throwIfAborted()
    this.controller=undefined
    if(this.session!==session||key!==stamp())throw Error('选择已变化，请再试一次。')
    if('cancel' in result){
      this.ideas.prompt=undefined
      if(this.preview)this.notice('要取消整次改动，请点放弃。')
      else this.request=''
    }else if('question' in result){
      this.ideas.prompt=result.question
      if(this.ideas.active)this.ideas.text=''
      else this.request=''
    }else await this.showOption(result.round)
    this.changed()
  })
  plan=()=>{
    // Single selection commands use the same interpreter as their toolbar
    // counterparts. A compound instruction still goes through the planner.
    if(this.canImagine&&this.selection.ids.length&&!this.selection.stroke&&!this.ideas.prompt){
      const verb=this.request.trim().match(/^(?:请|帮我)?(复制|解锁|锁定)(?:这个|这些|它|它们|所选|选中(?:的)?(?:物件|物体)?)?[。！!]?$/)?.[1]
      if(verb){
        const action=verb==='复制'?'duplicate':verb==='解锁'?'unlock':'lock'
        return this.stage(()=>interpret(this.site!,{summary:verb,actions:[{action,target:'selection'}]},
          {selection:this.selection}),this.request.trim(),()=>{this.request=''})
      }
    }
    return this.canImagine?this.imagine():this.planScoped()
  }
  private planScoped=()=>this.run('理解场景',async()=>{
    if(!this.site||!this.request.trim()||this.preview)return
    const selection=structuredClone(this.selection),base=this.session.revision,request=this.request.trim()
    const scope=this.scope
    const roadCount=this.roadCount
    if(scope)scopeRule(scope,selection)
    const selected=this.doc.boards.filter(b=>this.refs.has(b.id))
    // A single asset and a ground stroke are a visual catalogue choice.
    // A caption can mix foreground with background. Send this one image to
    // the local vision model with the constrained catalogue in one request.
    const direct=this.status?.local&&this.status.vision&&scope==='plant'&&selection.stroke&&!selection.stroke.surface&&
      selected.length===1&&selected[0].role==='asset'
    const refs:Reference[]=[],controller=this.controller=new AbortController()
    const warnings:string[]=[]
    this.changed()
    for(const [i,board] of selected.entries()){
      const purpose=scope==='arrange'&&board.role==='view'?'arrange':undefined
      const key=JSON.stringify([purpose,this.status?.vision,board.hash,board.role,board.angle,board.camera,board.pins])
      this.busy='理解参考图 '+(i+1)+' / '+selected.length;this.changed()
      const cached=this.perception.get(key)
      const compare=purpose&&selected.length===1&&this.status?.search
      if(!direct&&cached&&!compare){refs.push({board,image:'',...cached});continue}
      const c=await imageCanvas(this.media.get(board.hash)!,960)
      const ref={board,image:c.toDataURL('image/jpeg',.92)}
      if(this.status?.vision&&!direct) {
        const result:Reference=cached?{board,image:'',...cached}:await observe(provider,ref,controller.signal,purpose)
        this.perception.set(key,{observation:result.observation,boxes:result.boxes})
        // Re-rank even a cached observation when the user imports new meshes.
        if(compare&&result.boxes){
          this.busy='对照图里的物件';this.changed()
          try{result.matches=await lookup(this,ref.image,controller.signal,result.boxes)}
          catch(e){
            controller.signal.throwIfAborted()
            warnings.push('未能比对外形，已按图中描述挑选。'+reason(e))
          }
        }
        refs.push(result)
      }else refs.push(ref)
    }
    const planBoard=selected.find(b=>b.id===this.selectedBoard&&b.role==='plan')?.id??selected.find(b=>b.role==='plan')?.id
    this.busy='规划场景改动';this.changed()
    // Keep the two requests separate. For a photo inventory the local
    // vision model also did better at binding names to catalogue candidates.
    const bindInventory=this.status?.local&&this.status.vision&&scope==='arrange'&&
      refs.length===1&&refs[0].board.role==='view'&&!!refs[0].observation
    const planner:Provider=direct||bindInventory?(task,signal)=>provider({...task,vision:true},signal):provider
    const out=await suggest(planner,this.site,{selection,planBoard,scope,roadCount},request,refs,controller.signal)
    this.latest={model:out.model,notes:[...warnings,...out.notes],instructions:out.instructions,requested:request,observations:refs.map(r=>r.observation??'')}
    controller.signal.throwIfAborted()
    this.controller=undefined
    // Keep the player's own wording in review and history. The model can
    // mention operations it never performed, or leak schema identifiers.
    // Only the actual proposal may offer the corresponding diagnostic log.
    await this.present(()=>{
      const review=this.session.propose(out.ops,request||'按参考和笔迹修改',base)
      this.plannedReview=review.id
      return review
    },()=>{this.request='';this.scope=undefined;this.roadCount=undefined})
  })
}
