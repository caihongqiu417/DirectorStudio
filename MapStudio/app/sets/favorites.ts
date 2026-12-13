import {capture,captureIds,isMiniGroup,miniSite,splitHere,stage,recommendSets,findNearby,levelSet,type Plan} from '../../sdk/minisets/index.js'
import {horizontal,type Provider,type XYZ,type Proposal} from '../../sdk/index.js'
import type {Workspace} from '../workspace.js'
import {clean,download,openProject,saveProject} from '../files.js'
import {draftSet,keepSet,listSets,loadSet,removeSet,suggestTitle,starters,type Draft,type Tile} from './shelf.js'
import {manifest,SetPlacement,type Pose} from './placement.js'
import {switchDraft} from '../drafts.js'

type Host={
  present:(create:()=>Proposal,after?:()=>void)=>Promise<void>,paint:()=>Promise<void>,provider:Provider,
  media:(value?:Workspace['media'])=>void
}

/** A favorite is a portable snapshot, independent of both the working
 * document and its undo history. A placement is a normal document edit. */
export class Favorites{
  tiles:Tile[]=[]
  get choices(){return [...this.tiles,...starters]}
  private request?:AbortController
  private seek?:AbortController
  get seeking(){return !!this.seek}
  cancelSeek=()=>this.seek?.abort()
  recommend=(query:string,show:(hits:Tile[])=>void)=>this.w.run('在找合适的搭配',async()=>{
    if(!this.w.status?.local||!this.w.status.ready)throw Error('请连接本机模型。')
    this.request=new AbortController()
    this.w.changed()
    try{
      const results=await recommendSets(this.choices,query,this.host.provider,this.request.signal)
      show(results)
    }catch(error){if(!this.request.signal.aborted)throw error}
    finally{this.request=undefined}
  })
  get searching(){return !!this.request}
  stop=()=>this.request?.abort()
  draft?:Draft
  hand?:SetPlacement
  constructor(private w:Workspace,private host:Host){}
  refresh=async()=>{
    this.tiles=await listSets()
    this.w.changed()
  }
  browse=()=>this.w.run('打开我的搭配',async()=>{
    await this.refresh()
    this.w.popup('favorites')
  })
  get grouped(){
    const n=this.w.selected
    return n&&isMiniGroup(n.group)&&this.w.selection.ids.every(id=>this.w.site?.byId.get(id)?.group===n.group)
  }
  split=()=>this.w.run('准备拆开',()=>{
    const {session,assembly,first}=this.w,book=manifest(assembly)
    const p=splitHere(miniSite(session.world,book),first)
    return this.host.present(()=>stage(session,p,book),()=>this.w.select(first))
  })
  level=()=>this.w.run('看看脚下能否整平',()=>{
    const w=this.w,session=w.session,book=manifest(w.assembly)
    const plan=levelSet(miniSite(session.world,book),w.selection.ids)
    if(session!==w.session||plan.base!==session.world||plan.assembly!==JSON.stringify(book))
      throw Error('工程已变化，请重新选物件。')
    // This operation changes the ground itself. levelSet has checked the
    // proposed support under every foot, not the previous uneven terrain.
    return this.host.present(()=>session.propose(plan.ops,plan.notes.join(' ')||plan.label))
  })
  capture=()=>this.w.run('看看搭配里有什么',async()=>{
    const w=this.w,site=miniSite(w.session.world,manifest(w.assembly))
    const ids=captureIds(site,w.selection.ids)
    const title=suggestTitle({...site.world,nodes:site.world.nodes.filter(n=>ids.includes(n.id))}).slice(0,80)
    const world=capture(site,ids,title)
    this.draft=await draftSet(w.view,{world,media:w.media},w.selection.ids.length)
    w.popup('keep')
  })
  import=(file:File)=>this.w.run('检查搭配和素材',async()=>{
    this.w.popup()
    this.draft=await draftSet(this.w.view,await openProject(file))
    this.w.popup('keep')
  })
  close=()=>{
    if(this.request){this.stop();return}
    if(this.w.busy)return
    this.draft=undefined
    this.w.warn('')
    this.w.popup()
  }
  keep=(title:string,side:number)=>this.w.run('收藏到本机',async()=>{
    if(!this.draft)return
    const tile=await keepSet(this.draft,title,side)
    this.tiles=[tile,...this.tiles]
    this.draft=undefined
    this.w.popup('favorites')
  })
  save=(tile:Tile)=>this.w.run('打包搭配',async()=>{
    const {world,media}=await loadSet(tile.key)
    download(await saveProject(world,media),clean(world.title)+'.zaojing')
  })
  remove=(tile:Tile)=>this.w.run('更新收藏',async()=>{
    await removeSet(tile.key)
    this.tiles=this.tiles.filter(t=>t.key!==tile.key)
    this.w.changed()
  })
  pick=(tile:Tile,here=false)=>this.w.run('取出搭配',async()=>{
    const w=this.w
    if(w.preview)throw Error('请先处理当前预览。')
    const hand=new SetPlacement(tile,await loadSet(tile.key))
    const at=here?w.selection.hit:undefined
    w.popup()
    if(w.lens==='walk')w.setLens('orbit')
    w.drawer=undefined
    w.setTool('place')
    this.hand=hand
    if(here)hand.request=w.request
    w.changed()
    if(at)await this.at(hand,{at,yaw:0,settle:false})
  })
  click=(point:XYZ,room?:string)=>this.w.run('试摆搭配',async()=>{
    const hand=this.hand
    if(!hand||this.w.preview)return
    hand.room=room
    await this.at(hand,{at:horizontal(point),yaw:hand.yaw,settle:hand.settle})
  })
  nearby=()=>this.w.run('在附近找空地',async()=>{
    const w=this.w,hand=this.hand,book=manifest(w.assembly)
    if(!hand?.tried||hand.room||w.preview)return
    const session=w.session,world=session.world
    const controller=this.seek=new AbortController()
    w.changed()
    try{
      const {yaw,settle}=hand
      const {at,plan}=await findNearby(miniSite(world,book),hand.project.world,hand.tried,{
        manifest:book,verified:hand.verified,mode:settle?'surface':'rigid',yaw,signal:controller.signal,
      })
      controller.signal.throwIfAborted()
      if(w.session!==session||world!==session.world||this.hand!==hand||w.preview)throw Error('工程已变化，请重新点选空地。')
      await this.at(hand,{at,yaw,settle},plan)
    }catch(e){if(!controller.signal.aborted)throw e}
    finally{this.seek=undefined}
  })
  private async at(hand:SetPlacement,pose:Pose,nearby?:Plan){
    const w=this.w,book=manifest(w.assembly)
    if(!nearby)hand.tried=pose.at
    const plan=nearby??hand.plan(w.session,book,pose)
    const combined=new Map(w.media)
    for(const [hash,blob] of hand.project.media)combined.set(hash,blob)
    this.host.media(combined)
    try{
      await this.host.present(()=>stage(w.session,plan,book),()=>{
        if(hand.request&&hand.request===w.request)w.request=''
        w.selection={ids:hand.laid!.plan.ids}
        w.right='object'
      })
      hand.laid={...pose,plan,token:w.preview!.id}
      this.hand=hand
      w.drawer=undefined
    }catch(error){
      this.host.media()
      w.setTool('place')
      this.hand=hand
      throw error
    }
  }
  adjust=(dx=0,dz=0,angle=0,toggle=false)=>{
    const w=this.w,hand=this.hand,prior=w.preview
    if(!hand||w.busy||w.compare)return
    if(!prior){
      hand.yaw=(hand.yaw+angle+360)%360
      if(toggle)hand.settle=!hand.settle
      w.view.updatePlacement();w.changed()
      return
    }
    const original=hand.laid
    if(!original||prior.id!==original.token)return
    return w.run('试试新位置',async()=>{
      const pose=hand.next(w.view.view(),dx,dz,angle)
      if(toggle)pose.settle=!pose.settle
      const plan=hand.checked(w.session,manifest(w.assembly),pose)
      await switchDraft(w.session,prior,original.plan.ops,plan.ops,plan.label,this.host.paint,p=>{original.token=p.id})
      hand.laid={...pose,plan,token:original.token}
    })
  }
}
