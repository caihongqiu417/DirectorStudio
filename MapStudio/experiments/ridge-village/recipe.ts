import {blank,type BodyInput,type NewNode,type World,type XZ,type XYZ} from '../../sdk/model.js'
import {Session,type Op} from '../../sdk/session.js'
import {compile,walk, type Compiled} from '../../sdk/compiler.js'
import {Curve,dist} from '../../sdk/geometry.js'

/** Declarative authoring helpers. No asset IDs or subject-dependent layout rules. */
export type Stage={label:string,ops:Op[]}
export class Recipe {
  readonly stages:Stage[]=[]
  private group=''
  stage(label:string,ops:Op[]=[]){this.group=label;this.stages.push({label,ops})}
  node(id:string,name:string,body:BodyInput,x=0,z=0,yaw=0,y=0,extra:Partial<NewNode>={}){
    const group=this.group
    this.stages.at(-1)!.ops.push({op:'insert',node:{id,name,group,body,position:[x,y,z],rotation:[0,yaw,0],...extra}})
  }
}
export function ellipse(rx:number,rz:number,irregularity=0,count=20):XZ[]{
  return Array.from({length:count},(_,i)=>{
    const a=i*Math.PI*2/count
    const s=1+irregularity*(Math.cos(3*a)+.6*Math.sin(7*a))
    return [rx*s*Math.cos(a),rz*s*Math.sin(a)]
  })
}
export function camera(name:string,eye:XYZ,target:XYZ,fov=43){
  return {name,view:{eye,target,fov,aspect:16/9}}
}
/** Only an isolated test fixture may automatically accept stages. An editor
 * calls session.propose(stage.ops,stage.label) and awaits a human decision. */
export function fixture(stages:Stage[],seed:number,id:string){
  const session=new Session(blank(undefined,seed,id))
  const steps=[session.world]
  for(const {label,ops} of stages){
    const draft=session.propose(ops,label)
    if(session.world!==steps.at(-1))throw Error('预览污染原版')
    steps.push(session.approve(draft.id))
  }
  return {session,steps}
}
export function pathOf(site:Compiled,id:string){
  const road=site.ground.roads.get(id)
  if(!road)throw Error('缺少路径 '+id)
  return road.curve
}
/** Test a prescribed line with the exact editor collision solver at constant
 * horizontal speed. Never teleport after a missed step or through a wall. */
export function follow(site:Compiled,path:Curve,from:number,to:number,n:number,radius=.28){
  const at=(i:number)=>path.at((from+(to-from)*Math.min(n,Math.max(i,0))/n)/path.length).point
  const [x,z]=at(0)
  let p:XYZ=[x,site.ground.floor([x,z]),z]
  const samples:XYZ[]=[p]
  for(let i=1;i<=n;i++){
    const q=at(i)
    const next=walk(site,p,q[0]-p[0],q[1]-p[2],radius)
    if(dist([next[0],next[2]],q)>.001){
      throw Error('步行被阻 '+JSON.stringify({i,p,q,next}))
    }
    p=next
    samples.push(p)
  }
  return samples
}
export function checkLine(world:World,id:string,radius=.28){
  const site=compile(world)
  const curve=pathOf(site,id),length=curve.length,n=Math.ceil(length/.12)
  const there=follow(site,curve,0,length,n,radius)
  const back=follow(site,curve,length,0,n,radius)
  let maxStep=0,reverseError=0,rise=0,descent=0
  for(let i=1;i<=n;i++){
    const dy=there[i][1]-there[i-1][1]
    maxStep=Math.max(maxStep,Math.abs(dy));rise+=Math.max(0,dy);descent+=Math.max(0,-dy)
    reverseError=Math.max(reverseError,Math.abs(there[i][1]-back[n-i][1]))
  }
  return {id,length,n,radius,maxStep,reverseError,rise,descent}
}
