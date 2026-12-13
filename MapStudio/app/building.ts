import {makeId,nodeSchema,placeFootprint,planPlacement,type BodyInput,type Compiled,
  type Contact,type Node,type Op,type PlacementMode,type PlacementProbe,type SurfaceProbe,type XYZ} from '../sdk/index.js'

export type Hand={name:string,body:BodyInput}
type Recipe={hand:Hand,yaw:number,scale:number,lift:number,tint:string,proportions?:XYZ}
const start=(hand:Hand):Recipe=>({hand,yaw:0,scale:1,lift:hand.body.kind==='light'?2:0,tint:'#ffffff'})

/** Settings for the next piece and a reversible list of clicks. Only one
 * session preview exists even when a run uses many different materials. */
export class Building{
  private id=makeId('piece')
  next:Recipe
  mode:PlacementMode='free'
  step=.5
  repeat=false
  page?:'choose'|'precise'|'pick'
  query=''
  count=0
  token?:string
  hint?:string
  private pieces:Node[]=[]
  constructor(hand:Hand){this.next=start(hand)}
  get canRedo(){return this.count<this.pieces.length}
  get active(){return !!this.token}
  get all(){return this.pieces.slice(0,this.count)}
  get ops(){return this.insert(this.all)}
  insert(pieces:Node[]):Op[]{return pieces.map(node=>({op:'insert',node}))}
  choose(hand:Hand){
    const {yaw}=this.next
    this.next={...start(hand),yaw}
    this.page=undefined;this.query=''
  }
  /** Read the visible instance, including its resolved direction and scale.
   * Never inherit the source's transform parent, lock, notes or identity. */
  pick(n:Node){
    if(!['light','building','prop','shape'].includes(n.body.kind)||n.rotation[0]||n.rotation[2])
      throw Error('请选择直立的零件、建筑、灯或摆件。')
    const hand={name:n.name,body:structuredClone(n.body)}
    this.next={...start(hand),yaw:n.rotation[1],tint:n.tint,proportions:[...n.scale]}
    this.page=undefined;this.query='';this.hint='已拿起同款，点一下放到新位置'
  }
  accept(node:Node,token:string,hint?:string){
    this.pieces=this.all.concat(node)
    this.count=this.pieces.length
    this.id=makeId('piece')
    this.hint=hint;this.token=token
  }
  recall(count:number){
    if(count<1||count>this.pieces.length)throw Error('不能再退了。')
    return this.pieces.slice(0,count)
  }
  private piece(){
    const {hand,scale,yaw,tint,proportions}=this.next
    const size=(proportions??[1,1,1]).map(k=>scale*k) as XYZ
    return nodeSchema.parse({...hand,id:this.id,scale:size,rotation:[0,yaw,0],tint})
  }
  sample(site:Compiled,hit:Contact,probe:PlacementProbe,surface?:SurfaceProbe){
    return planPlacement(site,{piece:this.piece(),hit,mode:this.mode,step:this.step,lift:this.next.lift},probe,surface)
  }
  blocked(site:Compiled,hit:Contact){
    return {...placeFootprint(site,this.piece()),origin:hit.point,yaw:this.next.yaw,blocked:true}
  }
}
