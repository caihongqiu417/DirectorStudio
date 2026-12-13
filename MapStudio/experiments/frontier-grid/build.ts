import {blank,nodeSchema,type Node,type XYZ,type World,type View} from '../../sdk/model.js'
import {rng} from '../../sdk/geometry.js'
import {Session,type Op} from '../../sdk/session.js'
import type {Project} from '../../app/files.js'
import {projectKit,sameSlot} from './slot-identity.js'
import type {Part} from './mesh.js'
import {gridSize,adjacent,point,tile,xy,validate,type Board} from './grid.js'
import {rules} from './rules.js'
import {landLevel} from './models.js'
import {recipes,type Recipe} from './recipe.js'
import {title,story} from './content.js'

type Kit=Map<string,Part>
const member='frontier-grid/board-v1.json'
const eq=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
export function shots(b:Board){
 const s=b.metres,w=b.rows[0].length,h=b.rows.length,d=Math.max(w,h*1.35)
 function cam(name:string,eye:XYZ,target:XYZ,fov:number){
  const convert=(p:XYZ)=>p.map(v=>v*s) as XYZ
  const view:View={eye:convert(eye),target:convert(target),fov,aspect:16/9}
  return {name,view}
 }
 return [
  cam('过桥',[2.65,2.25,3.75],[0,.28,0],31),
  cam('反面',[-d*.1,d*.57,-d*.72],[0,.1,0],34),
  cam('鸟瞰',[0,d*1.13,.1],[0,0,0],35),
  cam('全景',[d*.096,d*.688,d*.76],[0,.04,.8],35)]
}
export function empty(b:Board){
 return {...blank(title),story,cameras:shots(b),
  terrain:{...blank().terrain,span:Math.min(1024,b.metres*34)},
  sky:{...blank().sky,hour:14.85,azimuth:-54,sun:.93,exposure:-.24,haze:0,cloud:.17,warmth:.15}}
}
// 对每个实例保存所属格和局部槽位，改一个格无需重排其它格的编号
export function layout(b:Board,kit:Kit){
 const nodes=new Map<string,Node>(),assets=new Map<string,Part>(),s=b.metres
 const n=b.kind==='hex'?6:4
 function add(id:string,group:string,label:string,key:string,x:number,y:number,z:number,
              angle=0,scale:XYZ=[1,1,1],tint='#ffffff',solid=false){
  const part=kit.get(key)
  if(!part)throw Error('找不到造型 '+key)
  const {asset,center:[u,v,w]}=part
  const a=angle*Math.PI/180,dx=u*scale[0],dz=w*scale[2]
  const pos:XYZ=[x+dx*Math.cos(a)+dz*Math.sin(a),y+v*scale[1],z-dx*Math.sin(a)+dz*Math.cos(a)]
  assets.set(asset.id,part)
  nodes.set(id,nodeSchema.parse({id,group,name:label+' · '+asset.name,body:{kind:'prop',asset:asset.id,solid},
   snap:'absolute',position:pos.map(t=>t*s),rotation:[0,angle===0?0:angle,0],scale:scale.map(t=>t*s),tint}))
 }
 const spec=(i:number):Recipe=>recipes[tile(b,i)]??{}
 let visible=false
 for(let i=0;i<gridSize(b);i++){
  const key=tile(b,i),r=spec(i)
  if(!r.ground&&!r.props)continue
  visible=true
  const [col,row]=xy(b,i),[x,z]=point(b,i),id='fg_'+col+'_'+row+'_',label=rules[key].name+' '+(col+1)+'·'+(row+1)
  const y=landLevel+(r.lift??0),rand=rng(id)
  const draw=(slot:string,model:string,u=0,v=0,yaw=0,scale:XYZ=[1,1,1],dy=0,solid=false)=>
   add(id+slot,label,label,model,x+u,y+dy,z+v,yaw,scale,undefined,solid)
  if(r.ground){
   const tone=['#fffcee','#edf1fa','#ffedca','#e5f2dc','#f3fae4'][Math.floor(rand()*5)]
   add(id+'tile',label,label,r.ground+n,x,0,z,0,[1,y/landLevel,1],tone)
  }
  const place=(item:NonNullable<Recipe['props']>[number],slot:string)=>{
   const f=item.s??1
   draw(slot,item.model,item.x,item.z,item.yaw,item.scale??[f,f,f],item.y,item.solid)
  }
  r.props?.forEach((item,k)=>place(item,'prop'+k))
  if(r.scatter){
   const {models,n:count,r:radius,min,max,footprint}=r.scatter,phase=rand()*6.28
   for(let k=0;k<count;k++){
    const a=phase+k*2.4,rr=radius*Math.sqrt(k/Math.max(1,count-1))
    const f=min+(max-min)*rand(),model=models[Math.floor(rand()*models.length)]
    draw('plant'+k,model,Math.sin(a)*rr,Math.cos(a)*rr,rand()*360,[footprint??f,f,footprint??f])
   }
  }
  if(r.road)draw('hub','hub')
  const links=adjacent(b,i)
  for(const [k,j] of links.entries()){
   const dest=spec(j),yaw=-360*k/n,straight=k===0||k===n/2
   if(r.ground&&!dest.ground&&!dest.across)draw('coast'+k,'beach'+n,0,0,yaw,[1,1,1],-y)
   if(!r.road||((r.across||dest.across)&&!straight))continue
   // 六角弯道的第三条短边会在路口形成多余的闭环。若两端已有通向
   // 同一格的铺装支路，保留主方向及较平顺的支路。普通地表仍可抄近。
   if(n===6&&!straight&&dest.road&&r.road){
    const vertical=links[(k+1)%6]
    const other=links[(k+5)%6]
    const suppress=(v:number)=>v>=0&&spec(v).road&&!spec(v).across&&
      (point(b,v)[0]===point(b,i)[0]-1||point(b,v)[0]===point(b,j)[0]-1)
    if(suppress(vertical)||suppress(other))continue
   }
   if(dest.road||dest.across)draw('road'+k,'spoke',0,0,yaw)
   if(dest.across&&!dest.ground&&r.shore)place(r.shore,'bank'+k)
  }
 }
 if(visible)add('fg_sea','水域','外海','sea',0,0,0)
 return {nodes,assets}
}
export function readBoard(project:Project){
 const data=project.extensions?.get(member)
 if(!data)throw Error('此文件没有格网层，请在公共工作台打开。')
 return validate(JSON.parse(new TextDecoder().decode(data)),rules)
}

export class Editor {
 static async open(kit:Kit,project:Project){
  const board=readBoard(project)
  return new Editor(await projectKit(kit,project),board,project)
 }
 readonly session:Session
 private readonly snapshots=new WeakMap<World,Board>()
 private media:Project['media']
 private extensions:Project['extensions']
 constructor(readonly kit:Kit,b:Board,project?:Project){
  const grid=validate(b,rules)
  this.session=new Session(project?.world??empty(grid))
  this.media=new Map(project?.media)
  this.extensions=new Map(project?.extensions)
  this.snapshots.set(this.session.world,grid)
  for(const {asset,blob} of kit.values())this.media.set(asset.hash,blob)
 }
 get grid(){return this.snapshots.get(this.session.world)!}
 get draft(){const p=this.session.preview;return p?this.snapshots.get(p.world)!:this.grid}
 get blobs(){return this.media}
 project():Project{
  const extensions=new Map(this.extensions)
  extensions.set(member,new TextEncoder().encode(JSON.stringify(this.grid)))
  return {world:this.session.world,media:this.media,extensions}
 }
 preview(next:Board,label='编辑地块'){
  next=validate(next,rules)
  const doc=this.session.world,before=layout(this.grid,this.kit),after=layout(next,this.kit)
  const live=new Map(doc.nodes.map(v=>[v.id,v])),known=new Map(doc.assets.map(a=>[a.id,a.hash]))
  const ops:Op[]=[]
  // 对照上次格网生成的值，公共工作台有手改的物件不能被同名槽位悄悄覆盖
  for(const id of new Set([...before.nodes.keys(),...after.nodes.keys()])){
   const a=before.nodes.get(id),b=after.nodes.get(id),now=live.get(id)
   if(eq(a,b))continue
   if(!sameSlot(a,now))throw Error((now?.name??a?.name)+' 已在外部改动，请先保留或恢复该物件。')
   // 仅登记实际新增或替换的槽位所需素材，避免一次局部修改补入别处的模型。
   if(b?.body.kind==='prop'){
    const {asset}=after.assets.get(b.body.asset)!
    if(!known.has(asset.id)){ops.push({op:'asset',asset});known.set(asset.id,asset.hash)}
    else if(known.get(asset.id)!==asset.hash)throw Error('工程中的素材编号冲突。')
   }
   if(b)ops.push({op:a?'replace':'insert',node:b})
   else ops.push({op:'delete',id})
  }
  if(this.grid.metres!==next.metres){
   ops.push({op:'terrain',values:{span:empty(next).terrain.span}})
   const ratio=next.metres/this.grid.metres,mul=(v:XYZ)=>v.map(i=>i*ratio) as XYZ
   ops.push({op:'info',values:{cameras:doc.cameras.map(c=>({...c,view:{...c.view,eye:mul(c.view.eye),target:mul(c.view.target)}}))}})
  }
  if(!ops.length)throw Error('选中的格子没有变化。')
  const proposal=this.session.propose(ops,label)
  this.snapshots.set(proposal.world,next)
  return proposal
 }
}
