// Node adapter. The native setup is provided by the host, not inferred from
// file names. Geometry is measured in the same player as the actor.
import {readPack} from '../pack.mjs'
import {add,sub,mul} from '../../../rigid/math.mjs'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const v=p=>[p.x,p.y,p.z]
const world=p=>[-p.x,p.y,p.z]
const positive=a=>a.length===3&&a.every(x=>Number.isFinite(x)&&x>0)
const scaled=(a,b)=>a.map((x,i)=>x*b[i])
const fixed=vals=>vals.every(x=>JSON.stringify(x)===JSON.stringify(vals[0]))
function bounds(sample,scale){
  const lo=v(sample.min),hi=v(sample.max)
  const size=scaled(sub(hi,lo),scale)
  const center=scaled(mul(add(hi,lo),.5),scale)
  center[0]*=-1
  check(positive(size)&&positive(scale),'请检查道具尺寸')
  return {size,center}
}
export function skeleton(data){
  return Array.from({length:data.duration},(_,tick)=>({actors:data.actors.map(actor=>{
    const count=actor.joint.length
    check(count&&actor.points.length===count*data.duration&&new Set(actor.joint).size===count,'关节记录不完整')
    const joints=Object.fromEntries(actor.joint.map((k,j)=>[k,world(actor.points[tick*count+j])]))
    check(joints.Pelvis&&Object.values(joints).every(j=>j.every(Number.isFinite)),'缺少骨盆或关节坐标无效')
    return {id:actor.id,joints}
  })}))
}
export async function contactTake({bytes,signature,file,data,asset,name,id,measured,scale=[.32,.32,.32],
    mass=.75,friction=.4,location,actor,at=Math.floor(data.duration*.64),radii={Foot:.065,Toes:.037,Hand:.045,Shin:.065}}){
  const pack=await readPack(bytes),{doc}=pack
  check(signature===pack.signature&&data.fps===doc.fps&&data.duration===doc.duration&&
    data.actors.length===doc.actors.length&&data.actors.length&&data.actors.every((a,i)=>a.id===doc.actors[i].id),
    '实采动作与导演作品版本不匹配')
  const item=data.props[0],surface=doc.props[0]
  check(item&&data.props.length===1&&doc.props.length===1&&item.id===surface.id&&
    surface.walkSurface&&!surface.physics?.enabled&&!surface.motion?.length&&
    [item.positions,item.rotations,item.scales].every(a=>a.length===doc.duration&&fixed(a))&&
    v(item.rotations[0]).every(x=>Math.abs(x)<1e-6),'需要一块静止、水平、轴对齐的可行走地面')
  check(id&&name&&asset&&id!==item.id&&mass>0&&Number.isFinite(mass)&&friction>=0&&Number.isFinite(friction),
    '请检查物件编号、质量和摩擦')
  const bed=bounds(item,v(item.scales[0]))
  const floor={id:item.id,mode:'fixed',ground:true,shape:{type:'box',size:bed.size},position:add(world(item.positions[0]),bed.center)}
  const top=floor.position[1]+bed.size[1]/2
  const frames=skeleton(data)
  const lead=frames[at]?.actors.find(a=>a.id===(actor??doc.actors[0].id))
  check(lead,'选择的演员或摆放参考帧无效')
  const {center,size}=bounds(measured,scale)
  const proxies=[]
  for(const a of frames[0].actors)for(const side of ['Left','Right'])for(const [part,radius] of Object.entries(radii)){
    const joint=side+part
    if(a.joints[joint])proxies.push({id:'bone/'+a.id+'/'+joint,actor:a.id,joint,radius,mass:1.5,maxForce:300,recoveryRate:35})
  }
  check(proxies.length&&proxies.every(p=>p.radius>0&&Number.isFinite(p.radius)),'请检查关节和碰撞球半径')
  const [x,,z]=location??lead.joints.Pelvis
  const base=[x-center[0],top+size[1]/2-center[1],z-center[2]].map(x=>Math.round(x*1e6)/1e6)
  const spec={name,asset,size,scale,center,base,mass,friction}
  const native={kind:'contact',signature,id,file,spec,proxies,floor,archive:Buffer.from(bytes).toString('base64')}
  return {format:'cine/take@1',title:doc.title,fps:data.fps,frames,interval:12,native,
    bodies:[floor],systems:{},metadata:{description:'按演员实采关节推动道具。地面高 '+Math.round(top*1000)+
      ' 毫米，道具重 '+mass+' 千克。盒形为网格包围盒，演员关节用碰撞球。'}}
}
