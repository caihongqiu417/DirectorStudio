import {Session,type Op} from '../../sdk/session.js'
import {compile} from '../../sdk/compiler.js'
import {nodeSchema,type World,type NewNode,type XYZ} from '../../sdk/model.js'
import {audit,graphSchema,port,segment,mix,shipment,type Graph,type Rules,type Route,type Station} from './flow.js'
import type {Kit} from './kit.js'
import type {Project} from '../../app/files.js'

const member='transport.json'
type Attach={graph:Graph,nodes:NewNode[]}
export const unit=(degree:number)=>degree*Math.PI/180
export function movePoint(p:XYZ,yaw:number,pitch:number,dy:number):XYZ{
  const h=Math.sin(unit(pitch))*dy
  return [p[0]+Math.sin(unit(yaw))*h,p[1]+Math.cos(unit(pitch))*dy,p[2]+Math.cos(unit(yaw))*h]
}
export function bend(a:Station,b:Station,t:number):XYZ[]{
  const start=port(a),end=port(b)
  // Edit an orthogonal dogleg by dragging its middle run.
  const i=Math.abs(Math.sin(unit(a.yaw)))>.5?0:2
  start[i]=t;end[i]=t
  return [start,end]
}
export function report(world:World,g:Graph,r:Rules,owned=new Set<string>()){
  const site=compile(world)
  const sample=(x:number,z:number)=>site.ground.height([x,z])
  const obs=site.obstacles.filter(o=>!owned.has(o.id))
  const check=audit(g,r,sample,obs)
  for(const s of g.stations){
    const sn=Math.sin(unit(s.yaw)),cs=Math.cos(unit(s.yaw))
    for(const x of [-1,0,1])for(const z of [-1,0,1]){
      const px=s.at[0]+x*cs*s.width*.5+z*sn*s.depth*.5,pz=s.at[2]+z*cs*s.depth*.5-x*sn*s.width*.5
      if(Math.max(Math.abs(px),Math.abs(pz))>world.terrain.span*.5)check.issues.push('设施超出场地')
      if(Math.abs(sample(px,pz)-s.at[1])>.26)check.issues.push(s.name+' 需要平地')
    }
    for(const ob of obs){
      const x=ob.center[0]-s.at[0],z=ob.center[1]-s.at[2]
      const delta=unit(ob.yaw-s.yaw),a=Math.abs(Math.cos(delta)),b=Math.abs(Math.sin(delta))
      if(ob.high<=s.at[1]||ob.low>=s.at[1]+s.height)continue
      if(Math.abs(x*cs-z*sn)<s.width/2+a*ob.half[0]+b*ob.half[1]&&Math.abs(z*cs+x*sn)<s.depth/2+b*ob.half[0]+a*ob.half[1])
        check.issues.push(s.name+' 与场地物件重叠 '+ob.id)
    }
    for(const other of g.stations)if(s!==other&&Math.hypot(s.at[0]-other.at[0],s.at[2]-other.at[2])<(s.width+other.width)/2)
      check.issues.push('两栋设施太近')
  }
  check.issues=[...new Set(check.issues)]
  return {...check,sample}
}
// Reusable stock modules. One mesh per independently selectable object. The
// local y origin of a belt is its underside, +z its direction of travel.
export function materialize(g:Graph,r:Rules,site:ReturnType<typeof report>,time:number,count:number){
  const nodes:NewNode[]=[]
  function add(id:string,name:string,model:string,position:XYZ,rotation:XYZ=[0,0,0],scale:XYZ=[1,1,1],group='输送线'){
    nodes.push({id,name,group,position,rotation,scale,snap:'absolute',body:{kind:'prop',asset:'wl_'+model,solid:group!=='在途物料'}})
  }
  function pier(id:string,at:XYZ,yaw:number,depth=.6){
    const ux=Math.cos(unit(yaw)),uz=-Math.sin(unit(yaw))
    const h=Math.min(...[-1,1].flatMap(i=>[-.32,.32].map(j=>site.sample(at[0]+i*ux-j*uz,at[2]+i*uz+j*ux))))-.13
    if(at[1]-depth<=h)throw Error('支架高度不足')
    add(id,'钢支架','trestle',[at[0],h,at[2]],[0,yaw,0],[1,(at[1]-depth-h)/2,1],'支架')
  }
  function belt(id:string,a:XYZ,b:XYZ){
    const s=segment(a,b),mid=mix(a,b,.5)
    add(id,'输送带','belt',movePoint(mid,s.yaw,s.pitch,-.6),[s.pitch,s.yaw,0],[1,1,s.len/2])
  }
  for(const s of g.stations){
    add(s.id,s.name,s.model,s.at,[0,s.yaw,0],[1,1,1],'车间')
    const centre:XYZ=[s.at[0],s.at[1]+s.port.deck,s.at[2]]
    belt(s.id+'_inside',s.port.role==='out'?centre:port(s),s.port.role==='out'?port(s):centre)
    pier(s.id+'_foot',centre,s.yaw)
  }
  for(const line of site.routes){
    const key=line.link.id
    line.link.via.forEach((p,i)=>{
      add(key+'_turn'+i,'转向台 '+(i+1),'turn',p.map((k,j)=>k-(j===1?.6:0)) as XYZ,[0,line.spans[i].yaw,0])
      pier(key+'_stand'+i,p,line.spans[i].yaw,.51)
    })
    line.spans.forEach((s,i)=>{
      const pieces=Math.ceil(s.len/2.1),legs=Math.ceil(s.run/4)
      for(let j=0;j<pieces;j++)belt(key+'_lane'+i+'_'+j,mix(s.a,s.b,j/pieces),mix(s.a,s.b,(j+1)/pieces))
      for(let j=0;j<legs;j++)pier(key+'_foot'+i+'_'+j,mix(s.a,s.b,(j+.5)/legs),s.yaw,.58/Math.cos(unit(s.pitch)))
    })
    for(const item of shipment(line,r,time,count).items)
      add(key+'_box'+item.index,'在途箱 '+(item.index+1),'parcel',item.at,[item.pitch,item.yaw,0],[1,1,1],'在途物料')
  }
  return nodes.map(n=>nodeSchema.parse(n))
}
function addAssets(world:World,ops:Op[],kit:Kit){
  const ids=new Set<string>()
  for(const op of ops)if((op.op==='insert'||op.op==='replace')&&op.node.body.kind==='prop')ids.add(op.node.body.asset)
  const result:Op[]=[]
  for(const {asset} of kit.values()){
    if(!ids.has(asset.id))continue
    const old=world.assets.find(a=>a.id===asset.id)
    if(old&&old.hash!==asset.hash)throw Error('自带模型编号冲突 '+asset.name)
    if(!old)result.push({op:'asset',asset})
  }
  return [...result,...ops]
}
const same=(x:unknown,y:unknown)=>JSON.stringify(x)===JSON.stringify(y)
// Only compare regenerated transforms with the archived recipe. The user's
// live scene must still match its archived recipe byte-for-byte, including
// very small intentional edits. V8's trigonometry differs by a few ulps
// between Chrome and Node. Units are metres, degrees and scale factors.
type Generated=ReturnType<typeof nodeSchema.parse>
function generatedLike(a:Generated,b:Generated) {
  for(const prop of ['position','rotation','scale'] as const){
    const v=a[prop],w=b[prop]
    for(let i=0;i<3;i++){
      const allowance=32*Number.EPSILON*Math.max(1,Math.abs(v[i]),Math.abs(w[i]))
      if(Math.abs(v[i]-w[i])>allowance)return false
    }
  }
  return same(a,{...b,position:a.position,rotation:a.rotation,scale:a.scale})
}
export class Editor {
  readonly session:Session
  private snapshots=new WeakMap<World,Attach>()
  private external:Map<string,Uint8Array>
  readonly media:Map<string,Blob>
  constructor(project:Project,readonly kit:Kit,readonly rules:Rules,readonly time:number,readonly count:number){
    this.session=new Session(project.world)
    this.media=new Map(project.media)
    for(const m of kit.values())this.media.set(m.asset.hash,m.blob)
    this.external=new Map(project.extensions)
    const bytes=this.external.get(member)
    const src=bytes?JSON.parse(new TextDecoder().decode(bytes)):{graph:{version:'transport/1',stations:[],links:[]},nodes:[]}
    const attachment={graph:graphSchema.parse(src.graph),nodes:(src.nodes as NewNode[]).map(n=>nodeSchema.parse(n))}
    if(bytes){
      const world=this.session.world
      const live=new Map(world.nodes.map(n=>[n.id,n]))
      const health=report(world,attachment.graph,rules,new Set(attachment.nodes.map(n=>n.id)))
      const expected=materialize(attachment.graph,rules,health,time,count)
      if(expected.length!==attachment.nodes.length||
        attachment.nodes.some((n,i)=>!same(live.get(n.id),n)||!generatedLike(expected[i],n)))
        throw Error('关联部件或地形已单独修改，不能覆盖。可在公共工作台继续编辑。')
      if(health.issues.length)throw Error(health.issues.join('、'))
    }
    this.snapshots.set(this.session.world,attachment)
  }
  data(w:World=this.session.world){return this.snapshots.get(w)!}
  get routeFile(){return this.external.get('navigation.json')}
  stage(ops:Op[],label:string){
    if(this.session.preview)throw Error('请先处理当前预览')
    const p=this.session.propose(addAssets(this.session.world,ops,this.kit),label)
    this.snapshots.set(p.world,this.data())
    return p
  }
  change(g:Graph,label:string){
    const w=this.session.world,old=this.data().nodes,ids=new Set(old.map(n=>n.id))
    const graph=graphSchema.parse(g)
    const test=report(w,graph,this.rules,ids)
    if(test.issues.length)throw Error(test.issues.join('、'))
    const nodes=materialize(graph,this.rules,test,this.time,this.count)
    const ops:Op[]=[]
    for(const n of old)if(!nodes.some(v=>v.id===n.id))ops.push({op:'delete',id:n.id})
    for(const node of nodes){
      if(ids.has(node.id)){
        if(!same(w.nodes.find(n=>n.id===node.id),node))ops.push({op:'replace',node})
      }else ops.push({op:'insert',node})
    }
    if(!ops.length)throw Error('位置没有变化')
    const p=this.stage(ops,label)
    this.snapshots.set(p.world,{graph,nodes})
    return {p,test}
  }
  project():Project{
    const extensions=new Map(this.external)
    extensions.set(member,new TextEncoder().encode(JSON.stringify(this.data())))
    return {world:this.session.world,media:this.media,extensions}
  }
}
