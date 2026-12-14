import {add,sub,mul,norm,dot} from '../../../cloth/contact.mjs'
import {bind} from './fit.mjs'
import {mount} from './envelope.mjs'
const need=(ok,msg)=>{if(!ok)throw Error(msg)}
const point=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)
export async function digest(value){
  const bytes=new TextEncoder().encode(JSON.stringify(value))
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')
}

// A support is the actual line of the hooks, not the centre of the rail.
// The endpoint convention supplies the positive direction in world metres.
export function slide(item,support,distance){
  need(item?.kind==='cloth'&&item.pins?.length>=2&&item.vertices?.every(point),'请先选择固定在横杆上的布')
  const {from,to}=support
  need(point(from)&&point(to)&&Number.isFinite(distance),'缺少横杆端点或滑动距离无效')
  const span=sub(to,from),length=norm(span)
  need(length>1e-6,'横杆长度无效')
  const axis=mul(span,1/length)
  need(new Set(item.pins.map(p=>p.index)).size===item.pins.length,'重复挂点')
  const hooks=item.pins.map(pin=>{
    need(pin.body==null&&pin.actor==null&&Number.isInteger(pin.index)&&point(item.vertices[pin.index]),'仅处理一组静态挂点')
    const p=pin.position??item.vertices[pin.index]
    need(point(p),'挂点位置无效')
    const d=sub(p,from),s=dot(d,axis)
    need(norm(sub(d,mul(axis,s)))<=1e-5&&s>=-1e-6&&s<=length+1e-6,'原挂点不在所选横杆上')
    need(s+distance>=-1e-6&&s+distance<=length+1e-6,'挂点会滑出横杆')
    return s
  })
  const delta=mul(axis,distance)
  const result=structuredClone(item)
  result.vertices=item.vertices.map(v=>add(v,delta))
  for(const pin of result.pins)if(pin.position)pin.position=add(pin.position,delta)
  return {item:result,delta,range:[-Math.min(...hooks),length-Math.max(...hooks)]}
}

export async function propose(source,request){
  const project=structuredClone(source)
  const {stamp,item,support,distance,colliders=[],thickness,skin}=structuredClone(request)
  need(stamp===await digest(project),'原排练已经变化，请重新采样')
  const cloth=project.systems?.cloth
  const ix=cloth?.items?.findIndex(i=>i.id===item)??-1
  need(ix!==-1&&cloth.items.filter(i=>i.id===item).length===1,'请选择唯一的布面')
  const move=slide(cloth.items[ix],support,distance)
  cloth.items[ix]=move.item
  if(thickness!==undefined){
    need(Number.isFinite(thickness)&&thickness>0,'厚度无效')
    move.item.radius=thickness
  }
  need(Array.isArray(colliders)&&new Set(colliders.map(c=>c.id)).size===colliders.length,'重复碰撞编号')
  if(skin){
    need(colliders.length===0&&skin.stamp===stamp,'不可混用两组碰撞校准或不同工程的采样')
    mount(project,skin.actor,skin.capsules,skin.replace)
  }
  for(const {id,fit} of colliders)bind(project,id,fit)
  return {project,delta:move.delta,range:move.range,stamp,token:await digest(project)}
}
