import { blank, compile, dist, horizontal, rotate, segmentT, walk, walker, v3, type Op, type XZ } from '../../sdk/index.js'
import { AssemblyBook, buildAssembly, inspectAssembly, parameterSchema, replacePiece, reviseAssembly,
  snapCorner, worldPoints, add, type AssemblyParameters, type AssemblyResult, type Recipe } from '../../sdk/assembly/index.js'
import { AssemblyView } from '../../renderer/assembly/index.js'
import type { Media } from '../../renderer/library.js'
import { download } from '../files.js'
import { readBook, saveBook } from './files.js'

type Tool='draw'|'select'|'door'|'place'|'extend'|'move'
export class Desk{
  book=new AssemblyBook(blank('我的造型'))
  site=compile(this.book.session.world)
  media:Media=new Map()
  view!:AssemblyView
  tool:Tool='draw'
  points:XZ[]=[]
  closed=false
  grid=true
  before=false
  error=''
  status=''
  ready=false
  busy=false
  saved=0
  selected?:string
  active?:Recipe
  draft=parameterSchema.parse({})
  result?:AssemblyResult
  constructor(public refresh:()=>void){}
  get session(){return this.book.session}
  get current(){return this.session.preview}
  get group(){return this.result?.recipe??this.active}
  get node(){return this.site.world.nodes.find(n=>n.id===this.selected)}
  get editLine(){return this.tool==='draw'||this.tool==='extend'}
  get editing(){return !this.current||!!this.result&&!this.result.split&&this.result.recipe.id===this.active?.id}
  mount(canvas:HTMLCanvasElement){
    this.view=new AssemblyView(canvas,(id,p)=>this.at(id,p),this.media)
    canvas.addEventListener('assemblyerror',e=>this.fail((e as CustomEvent).detail))
    const observer=new MutationObserver(()=>{
      this.ready=canvas.dataset.state==='ready'
      this.refresh()
    })
    observer.observe(canvas,{attributes:true,attributeFilter:['data-state']})
    this.show()
    return ()=>{observer.disconnect();this.view.dispose()}
  }
  show(){
    this.ready=false
    this.view.show(this.current&&!this.before?compile(this.current.world):this.site)
    this.mark()
  }
  mark(){
    this.view.mark(this.before?undefined:this.selected,this.editLine?this.points:[],this.closed,this.tool!=='select'&&this.tool!=='door')
    this.refresh()
  }
  fail(e:unknown){
    this.error=e instanceof Error?e.message:String(e)
    this.refresh()
  }
  select(id?:string){
    this.selected=id
    this.active=this.book.recipes.find(r=>id?.startsWith(r.id+'_'))
    this.draft=this.active?.parameters??parameterSchema.parse({})
    this.error='';this.status=''
    this.tool='select'
    this.points=[]
    this.mark()
  }
  start(tool:Tool){
    if(this.current)return
    if(tool==='draw'||tool==='select')this.select()
    this.tool=tool;this.closed=false;this.error='';this.status=''
    if(tool==='extend'&&this.active)this.points=worldPoints(this.active)
    if(tool==='draw'||tool==='extend'||tool==='place'||tool==='move')this.view.view('plan')
    this.mark()
  }
  at(id:string|undefined,point:XZ){
    if(this.current||this.busy)return
    if(this.tool==='select'){this.select(id);return}
    if(this.tool==='door'){
      const recipe=this.book.recipes.find(r=>id?.startsWith(r.id+'_'))
      if(!recipe||recipe.parameters.kind!=='wall')return this.fail('请点在要开门的墙面或墙顶。')
      const member=Object.values(inspectAssembly(this.site,recipe).children).find(m=>m.id===id)!
      const pts=worldPoints(recipe),index=recipe.sketch.keys.indexOf(member.edge)
      const t=segmentT(point,pts[index],pts[(index+1)%pts.length])
      this.select(id)
      const openings=recipe.parameters.openings.filter(v=>v.edge!==member.edge)
      this.change({openings:[...openings,{edge:member.edge,t,width:1.6,height:2.2}]},'这里留口')
      return
    }
    const all=this.book.recipes.flatMap(worldPoints).concat(this.points)
    const snapped=snapCorner(point,all)
    const corner=all.some(q=>dist(snapped,q)<1e-5)
    const p:XZ=corner||!this.grid?snapped:point.map(v=>Math.round(v*2)/2) as XZ
    if(this.tool==='place'||this.tool==='move'){
      const a=this.active!,o=a.sketch.origin
      const copy=this.tool==='place'
      this.preview(()=>reviseAssembly(this.site,a,copy?{copy:[p[0]-o[0],0,p[1]-o[2]]}:
        {sketch:{origin:[p[0],o[1],p[1]]}}),copy?'复制一组':'移动这一组')
      return
    }
    if(this.closed)return
    this.error=''
    if(this.points.length>=3&&dist(this.points[0],p)<1e-5)this.closed=true
    else if(!this.points.length||dist(this.points.at(-1)!,p)>.04)this.points.push(p)
    this.status=corner?'已吸附到转角':''
    this.mark()
  }
  create(){
    if(this.tool==='extend'&&this.active){
      const s=this.active.sketch
      const points=this.points.map(p=>rotate(add(p,horizontal(s.origin),-1),-s.yaw))
      const keys=points.map((_,i)=>s.keys[i]??'p'+i)
      this.preview(()=>reviseAssembly(this.site,this.active!,{sketch:{points,keys,closed:this.closed},parameters:this.draft}),'接着画')
    }else this.preview(()=>buildAssembly(this.site,{points:this.points,closed:this.closed},this.draft),'按线拼造型')
  }
  change(p:AssemblyParameters,label='调整造型'){
    this.draft={...this.draft,...p}
    if(this.editLine||!this.active){this.error='';this.refresh();return}
    this.preview(()=>reviseAssembly(this.site,this.active!,{parameters:this.draft}),label)
  }
  preview(action:()=>AssemblyResult|Op[],label:string){
    if(this.current)this.session.discard(this.current.id)
    this.result=undefined
    this.before=false;this.status='';this.error=''
    try{
      const value=action()
      this.book.stage(value,label)
      if(!Array.isArray(value)){
        this.result=value
        this.draft=value.recipe.parameters
      }
      this.tool='select'
    }catch(e){this.fail(e)}
    this.show()
  }
  finish(accept:boolean){
    const proposal=this.current!
    if(accept&&(!this.ready||this.before))return
    let target=this.selected
    if(accept){
      this.session.approve(proposal.id)
      this.site=compile(this.session.world)
      if(this.result&&!this.result.nodes.some(n=>n.id===target))target=this.result.nodes[0]?.id
      if(!target||!this.site.byId.has(target))target=this.book.recipes.at(-1)?.id
        ?this.site.world.nodes.find(n=>n.id.startsWith(this.book.recipes.at(-1)!.id+'_'))?.id:undefined
    }else this.session.discard(proposal.id)
    this.before=false;this.result=undefined
    this.select(target)
    this.status=accept?(proposal.mode==='undo'?'已撤销':proposal.mode==='redo'?'已重做':'已采用')+' · '+proposal.label:'已保留原版'
    this.show()
  }
  history(mode:'undo'|'redo'){
    this.session[mode]();this.before=false;this.result=undefined
    this.error='';this.status=''
    this.show()
  }
  split(){this.preview(()=>reviseAssembly(this.site,this.active!,{split:true}),'拆成独立物件')}
  finishOne(surface:Recipe['parameters']['surface']){
    if(this.active){
      const key=this.selected!.slice(this.active.id.length+1)
      this.change({finishes:{...this.draft.finishes,[key]:surface}},'只换这一件')
    }else this.preview(()=>replacePiece(this.site,this.selected!,{surface}),'单件换材质')
  }
  model(asset:string){this.preview(()=>replacePiece(this.site,this.selected!,{asset}),'单件换模型')}
  async cross(edge:string){
    this.busy=true;this.error='';this.status='试走中 · 身高 1.75 米';this.refresh()
    try{
      const r=this.active!
      const door=inspectAssembly(this.site,r).passages.find(o=>o.edge===edge)!
      const run=r.parameters.thickness/2+1
      const start=add(door.point,door.normal,-run),end=add(door.point,door.normal,run)
      const site=this.book.walking()
      const feet=[v3(start,site.ground.floor(start,site.ground.height(start),walker.step))]
      const seconds=2*run/1.2,steps=Math.ceil(seconds*60)
      for(let i=0;i<steps;i++)feet.push(walk(site,feet.at(-1)!,(end[0]-start[0])/steps,(end[1]-start[1])/steps))
      const count=await this.view.trace(feet,seconds)
      this.status=(dist(horizontal(feet.at(-1)!),end)<1e-5?'已走通':'前方受阻')+
        ' · '+seconds.toFixed(2)+' 秒 · '+count+' 帧'
    }catch(e){this.fail(e)}
    finally{this.busy=false;this.refresh()}
  }
  async save(){
    this.busy=true;this.refresh()
    try{
      download(await saveBook(this.book,this.media),'拼造型.zaojing')
      this.saved=this.session.revision;this.status='已导出可重开的工程';this.error=''
    }catch(e){this.fail(e)}
    finally{this.busy=false;this.refresh()}
  }
  async open(file:File){
    if(this.saved!==this.session.revision&&!window.confirm('当前改动还没保存，仍要打开另一个工程吗？'))return
    this.busy=true;this.refresh()
    try{
      const {book,media}=await readBook(file)
      const site=compile(book.session.world)
      this.book=book;this.site=site;this.media.clear()
      for(const [k,v] of media)this.media.set(k,v)
      this.saved=0
      const r=book.recipes.at(-1)
      this.select(r?site.objects.find(n=>n.id.startsWith(r.id+'_'))?.id:undefined)
      this.show();this.view.view('fit')
      this.status='已打开 · '+site.world.title
    }catch(e){this.fail(e)}
    finally{this.busy=false;this.refresh()}
  }
}
