import {Session,compile,deg,placeFootprint,type Compiled,type View,type XZ,type XYZ} from '../../sdk/index.js'
import {miniSite,placeCard,stage,type Plan} from '../../sdk/minisets/index.js'
import type {Project} from '../files.js'
import type {Tile} from './shelf.js'
import {isInside} from './room.js'

export type Pose={at:XZ,yaw:number,settle:boolean}
export type Laid=Pose&{plan:Plan,token:string}
export function manifest(bytes?:Uint8Array){
  return bytes?JSON.parse(new TextDecoder().decode(bytes)):undefined
}

/** Follow the camera in XZ. Looking straight down, up on screen is north. */
export function nudge(view:View,at:XZ,right:number,forward:number):XZ{
  const x=view.target[0]-view.eye[0],z=view.target[2]-view.eye[2]
  const d=Math.hypot(x,z)
  const [u,v]=d>1e-6?[x/d,z/d]:[0,-1]
  return [at[0]-v*right+u*forward,at[1]+u*right+v*forward]
}

/** The hover envelope is deliberately conservative, including off-centre
 * pivots. Only the SDK may decide whether the clicked pose can be placed. */
function envelope(site:Compiled){
  let x=0,z=0,low=Infinity,high=-Infinity
  for(const n of site.objects){
    const b=placeFootprint(site,n),a=n.rotation[1]*deg,c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a))
    x=Math.max(x,Math.abs(n.position[0])+(b.width*c+b.depth*s)/2)
    z=Math.max(z,Math.abs(n.position[2])+(b.width*s+b.depth*c)/2)
    low=Math.min(low,n.position[1]+b.low)
    high=Math.max(high,n.position[1]+b.high)
  }
  return {width:2*x,depth:2*z,low,high}
}

export class SetPlacement {
  request?:string
  room?:string
  tried?:XZ
  yaw=0
  settle=false
  readonly canSettle
  laid?:Laid
  readonly size
  readonly verified
  constructor(readonly tile:Tile,readonly project:Project){
    this.size=envelope(compile(project.world))
    this.verified=new Set(project.media.keys())
    const feet=project.world.nodes.filter(n=>!n.rest)
    this.canSettle=feet.length>1&&feet.every(n=>n.snap==='surface')
  }
  guide(origin:XYZ,blocked:boolean){return {...this.size,origin,blocked,yaw:this.yaw}}
  get turn(){return this.laid?.yaw??this.yaw}
  next(view:View,dx:number,dz:number,angle:number):Pose{
    if(!this.laid)throw Error('请先点地面试放。')
    return {at:nudge(view,this.laid.at,dx,dz),yaw:(this.turn+angle+360)%360,settle:this.laid.settle}
  }
  plan(session:Session,book:unknown,pose:Pose){
    const site=miniSite(session.world,book)
    const plan=placeCard(site,this.project.world,pose.at,pose.yaw,this.verified,
      this.laid?.plan,pose.settle?'surface':'rigid')
    if(this.room){
      const room=site.byId.get(this.room)
      for(const op of plan.ops)if(op.op==='insert'&&!op.node.rest){
        const [x,,z]=op.node.position!
        if(!room||!isInside(room,[x,z]))throw Error('有物件会落到屋外，请往里挪一些。')
      }
    }
    return plan
  }
  /** Recheck a change without ever clearing a live preview on failure. */
  checked(session:Session,book:unknown,pose:Pose){
    if(!this.laid||session.preview?.id!==this.laid.token||this.laid.plan.base!==session.world)
      throw Error('预览已变化，请再选一次搭配。')
    const probe=new Session(session.world),p=this.plan(session,book,pose)
    stage(probe,{...p,base:probe.world},book)
    return p
  }
}
