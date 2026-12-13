import {add,sub,dot,dist,unit,angle,compose,inv,I,rotate,local,world,blocked,makeBinding,follow,targets} from './geometry.mjs'
import {sceneGrips,rigidCommands} from './bridge.mjs'
export {sceneGrips,rigidCommands}

const defaults={
  capture:0.012, breakDistance:0.045, dwell:0.08, maxSlip:0.14,
  closing:0.012, opening:0.018, gestureWindow:0.35, trackingGrace:0.12,
  missAfter:0.42, settle:0.10, maxHands:2
}
const key=(...s)=>JSON.stringify(s)
const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0
const cap=s=>s[0].toUpperCase()+s.slice(1)
const who=({actorId,side,gripId})=>({actorId,side,gripId})
const same=(a,b)=>a && b && a.handId===b.handId
const valid=(a,n=3)=>Array.isArray(a)&&a.length===n&&a.every(Number.isFinite)
const requireId=id=>{
  if(typeof id!=='string'||!id) throw new TypeError('Expected a nonempty string id')
  return id
}
function readHand(actor,side){
  const j=actor.joints??{}, name=cap(side), h=actor.hands?.[side]??{}
  const wrist=h.wrist??j[name+'Hand']??j[name+'Wrist']
  const elbow=h.elbow??j[name+'Forearm']??j[name+'Elbow']
  const palm=h.palm??j[name+'Palm']??wrist
  if(!valid(palm) || h.tracked===false) return
  const fingers={...h.fingers}
  for(const digit of ['thumb','index','middle','ring','little']){
    const points=['Proximal','Intermediate','Distal','Tip'].map(k=>j[name+cap(digit)+k]).filter(p=>valid(p))
    if(points.length && !fingers[digit]) fingers[digit]=points
  }
  const thumb=fingers.thumb?.at(-1), index=fingers.index?.at(-1)
  const aperture=thumb&&index ? dist(thumb,index) : null
  const wristQ=h.rotation??actor.rotations?.[name+'Hand']
  const armQ=h.forearmRotation??actor.rotations?.[name+'Forearm']
  const rotation=unit(wristQ??I,I)
  const relative=wristQ&&armQ?compose(inv(unit(armQ,I)),rotation):null
  const root=fingers.middle?.[0]
  let bend=null
  if(elbow&&wrist&&root&&dist(wrist,elbow)>1e-6&&dist(wrist,root)>1e-6)
    bend=Math.acos(Math.max(-1,Math.min(1,dot(unit(sub(wrist,elbow)),unit(sub(root,wrist))))))
  return {...h,actorId:actor.id,side,id:key(actor.id,side),palm,wrist,fingers,aperture,
    rotation,relative,bend,hasRotation:!!wristQ}
}

function observe(h,b,g,old,boxes,dt,cfg) {
  const point=world(b,g.position), normal=g.normal??g.forward
  const pad=h.pads?.[g.id]??h.palm
  const glove=h.pads?.[g.id]?0:h.glove?.palm??0
  const facing=!normal||!h.normal||dot(unit(h.normal),rotate(b.rotation,unit(normal)))<=-(g.minAlignment??0.3)
  const gap=Math.max(0,dist(point,pad)-glove)
  const barrier=boxes.some(box=>box.id!==b.id&&blocked(h.wrist??h.palm,point,box))
  const allowed=(!g.side||g.side===h.side)&&(!h.pose||!g.pose||g.pose===h.pose)&&
    (g.maxAperture==null||(h.aperture!=null&&h.aperture<=g.maxAperture))
  const reason=!allowed?'pose':!facing?'facing':barrier?'blocked':gap>cfg.capture?'distance':null
  const offset=local(b,h.palm)
  const slip=old?dist(offset,old.offset)/dt:null
  const steady=!reason&&(!old||slip<=cfg.maxSlip)
  const history=(old?.history??[]).map(([age,x])=>[age+dt,x]).filter(([age])=>age<=cfg.gestureWindow)
  if(h.aperture!==null) history.push([0,h.aperture])
  const closing=h.aperture!==null&&history.some(([,x])=>x-h.aperture>=cfg.closing)
  const travel=old&&steady?dist(point,old.point):0
  const carried=h.aperture!==null && h.aperture<=(g.closedSpan??0.046) && travel/dt>0.045
  const requested=h.intent==='grab'||h.intent==='receive'
  const purposeful=requested || (h.closure??0)>=0.65 || closing || carried
  // Dwell starts at a sample, not one dt before the first observation.
  const ready=steady && purposeful && (h.closure??1)>0.22 && !['release','miss','ignore'].includes(h.intent)
  const duration=ready&&old?.ready?old.duration+dt:0
  const rearm=old?.rearm && gap<cfg.breakDistance && !requested && !((h.closure??1)<0.25)
  return {gap,point,offset,slip,history,closing,reason:reason??(!steady?'speed':!purposeful?'intent':null),
    ready,duration,rearm:!!rearm,requested}
}

export function createSystem(config={}){
  const {solve,...options}=config
  const cfg={...defaults,...structuredClone(options)}
  const freeTrack=new Map()
  for(const k of cfg.freeHandOffsets??[]){
    if(!Number.isSafeInteger(k.tick)||k.tick<0||!valid(k.offset)||!['left','right'].includes(k.side))
      throw new TypeError('Invalid free hand correction')
    const rows=freeTrack.get(k.tick)??[]
    if(rows.some(r=>r.actorId===k.actorId&&r.side===k.side)) throw new TypeError('Duplicate hand correction')
    rows.push(k)
    freeTrack.set(k.tick,rows)
  }
  if(!(cfg.breakDistance>cfg.capture&&cfg.capture>=0&&cfg.dwell>=0&&cfg.maxHands>=1))
    throw new RangeError('Invalid grasp thresholds')
  const empty=()=>({version:1,tick:null,tracks:{},wrists:{},locks:[],attempts:{}})
  let state=empty()
  function step(frame){
    const {dt,tick}=frame
    if(!Number.isSafeInteger(tick)||tick<0||!(dt>0&&Number.isFinite(dt))||(state.tick!==null&&tick<=state.tick))
      throw new RangeError('Expected increasing integer tick and positive dt, restore before replay')
    const next=empty(), events=[], constraints=[], owners=[], contacts=[], wrists=[], diagnostics=[]
    next.tick=tick
    const bodies=new Map(), hands=new Map(), boxes=[]
    for(const src of [...frame.bodies??[]].sort(byId)){
      const id=requireId(src.id)
      if(bodies.has(id)) throw new TypeError('Duplicate body '+id)
      let grips=src.grips??(Object.hasOwn(cfg.grips??{},id)?cfg.grips[id]:null)
      if(!grips){
        try {
          grips=sceneGrips(src,frame.channels?.scene?.interactions)
        } catch(error) {
          diagnostics.push({bodyId:id,reason:'unresolvedGrip',detail:error.message})
          grips=[]
        }
      }
      if(!grips.length&&!src.graspBlocker) continue
      if(!valid(src.position)||!valid(src.rotation,4)) throw new TypeError('Invalid pose '+id)
      const b={...src,grips:[...grips].sort(byId),rotation:unit(src.rotation,I)}
      bodies.set(id,b)
      if(b.graspBlocker){
        if(!valid(b.halfExtents)||b.halfExtents.some(x=>x<=0)) throw new TypeError('Invalid blocker '+id)
        boxes.push(b)
      }
      const names=new Set()
      for(const g of grips){
        if(names.has(requireId(g.id))||!valid(g.position)) throw new TypeError('Invalid grip '+id)
        names.add(g.id)
      }
    }
    for(const actor of [...frame.actors??[]].sort(byId)){
      requireId(actor.id)
      for(const side of ['left','right']){
        const h=readHand(actor,side)
        if(!h) continue
        if(hands.has(h.id)) throw new TypeError('Duplicate actor hand '+h.id)
        hands.set(h.id,h)
        const prev=state.wrists[h.id]
        next.wrists[h.id]={rotation:h.hasRotation?h.rotation:null,relative:h.relative}
        wrists.push({actorId:h.actorId,side,bend:h.bend,aperture:h.aperture,
          worldTurn:prev?.rotation&&h.hasRotation?angle(prev.rotation,h.rotation):null,
          relativeTurn:prev?.relative&&h.relative?angle(prev.relative,h.relative):null})
      }
    }
    const candidates=[], busy=new Set(), cleared=new Map()
    const failures=new Set((frame.events??[]).filter(e=>e.type==='rigid.missed'||
      (e.type==='rigid.released'&&e.reason!=='command'&&e.reason!=='constraintEnded')).map(e=>e.body))
    const emit=(type,l,extra={})=>events.push({type:'grasp.'+type,tick,bodyId:l.bodyId,...who(l),...extra})
    for(const h of hands.values()){
      const request=h.targetBody
      let nearest=null
      for(const b of bodies.values()) for(const g of b.grips){
        const id=key(b.id,h.id,g.id)
        const t=observe(h,b,g,state.tracks[id],boxes,dt,cfg)
        next.tracks[id]=t
        const l={id,bodyId:b.id,handId:h.id,actorId:h.actorId,side:h.side,gripId:g.id}
        contacts.push({...who(l),bodyId:b.id,gap:t.gap,slip:t.slip,reason:t.reason,dwell:t.duration})
        if((request&&request!==b.id)||(h.targetGrip&&h.targetGrip!==g.id)) continue
        if(!nearest||t.gap<nearest.t.gap) nearest={l,t}
        if(t.ready&&!t.rearm&&t.duration+1e-9>=cfg.dwell) candidates.push({l,t})
      }
      const auto=!h.intent && nearest?.t.closing && !nearest.t.rearm && nearest.t.gap <= cfg.breakDistance &&
        !state.locks.some(l=>l.handId===h.id)
      if(auto || (request&&['grab','receive','miss'].includes(h.intent))){
        const id=key(h.id,request??nearest.l.bodyId,h.targetGrip), prior=state.attempts[id]
        next.attempts[id]={time:prior?prior.time+dt:0,done:prior?.done??false,
          l:nearest?.l??{actorId:h.actorId,side:h.side,bodyId:request,gripId:h.targetGrip??null,handId:h.id},
          reason:h.intent==='miss'?'directed':nearest?.t.reason??(nearest?'unsteady':'missing')}
      }
    }

    // Keep the previous primary first. A second hand can support without stealing.
    for(const old of state.locks){
      const h=hands.get(old.handId), b=bodies.get(old.bodyId), t=next.tracks[old.id]
      const l={...old,age:old.age+dt,lost:h?0:old.lost+dt}
      let reason=null
      if(failures.has(l.bodyId)) reason='rigid'
      else if(!b||!b.grips.some(g=>g.id===l.gripId)) reason='missing'
      else if(!h) reason=l.lost>cfg.trackingGrace?'untracked':null
      else if((h.targetBody&&h.targetBody!==b.id)||(h.targetGrip&&h.targetGrip!==l.gripId)) reason='retarget'
      else if(['release','miss','ignore'].includes(h.intent)) reason='directed'
      else if(t.reason==='blocked'||t.gap>cfg.breakDistance) reason=t.reason==='blocked'?'blocked':'separated'
      else if((h.closure??1)<=0.22 || (h.aperture!==null&&l.aperture!==null&&h.aperture-l.aperture>=cfg.opening)) reason='open'
      if(reason){
        if(t) t.rearm=true
        cleared.set(l.id,reason)
      } else {
        if(h?.aperture!=null) l.aperture=Math.min(l.aperture??Infinity,h.aperture)
        busy.add(l.handId)
        next.locks.push(l)
      }
    }
    // Tracking grace only preserves a pre-existing lock. It cannot authorize
    // a transfer to a hidden receiver when the old driver lets go.
    for(const l of [...next.locks]){
      const prior=state.locks.find(k=>k.bodyId===l.bodyId)
      if(l.lost>0&&prior&&cleared.has(prior.id)){
        cleared.set(l.id,'untracked')
        next.locks.splice(next.locks.indexOf(l),1)
      }
    }
    candidates.sort((a,b)=>Number(b.t.requested)-Number(a.t.requested)||a.t.gap-b.t.gap||byId(a.l,b.l))
    for(const {l,t} of candidates){
      const b=bodies.get(l.bodyId), h=hands.get(l.handId)
      if(busy.has(l.handId)||t.rearm||cleared.has(l.id)||failures.has(l.bodyId)) continue
      const locks=next.locks.filter(k=>k.bodyId===b.id)
      if(locks.length>=(b.maxHands??cfg.maxHands)||locks.some(k=>k.gripId===l.gripId)) continue
      busy.add(l.handId)
      next.locks.push({...l,binding:makeBinding(h,b,cfg.usePads===false?null:l.gripId),age:0,lost:0,aperture:h.aperture})
    }
    for(const a of Object.values(next.attempts)){
      if(next.locks.some(l=>l.handId===a.l.handId&&l.bodyId===a.l.bodyId&&(!a.l.gripId||a.l.gripId===l.gripId))) a.done=true
      if(!a.done&&(a.time>=cfg.missAfter||a.reason==='directed')){
        emit('miss',a.l,{reason:a.reason})
        a.done=true
      }
    }
    for(const [id,a] of Object.entries(state.attempts))
      if(!a.done&&!next.attempts[id]&&!next.locks.some(l=>l.handId===a.l.handId&&l.bodyId===a.l.bodyId))
        emit('miss',a.l,{reason:a.reason})

    const bodyIds=new Set([...state.locks,...next.locks].map(x=>x.bodyId))
    for(const bodyId of bodyIds){
      const before=state.locks.filter(l=>l.bodyId===bodyId), prior=before[0]
      let locks=next.locks.filter(l=>l.bodyId===bodyId)
      if(locks.length>1&&hands.get(locks[0].handId)?.intent==='offer'&&
        locks[1].lost===0&&locks[0].actorId!==locks[1].actorId){
        const old=locks.shift()
        next.locks.splice(next.locks.indexOf(old),1)
        next.tracks[old.id].rearm=true
        cleared.set(old.id,'offered')
      }
      const primary=locks[0]
      if(prior&&!primary) emit('release',prior,{reason:cleared.get(prior.id)})
      else if(!prior&&primary) emit('acquire',primary)
      else if(!same(prior,primary)) emit('transfer',primary,{from:who(prior),reason:cleared.get(prior.id)})
      for(const l of before.slice(1)) if(cleared.has(l.id)) emit('leave',l,{reason:cleared.get(l.id)})
      for(const l of locks.slice(1)) if(!before.some(k=>k.id===l.id)) emit('join',l)
      if(!primary) continue
      const b=bodies.get(bodyId), driver=hands.get(primary.handId)
      // Rebase at the actual body pose on a change of driver, avoiding a pop.
      if(driver&&!same(prior,primary)) primary.binding=makeBinding(driver,b,cfg.usePads===false?null:primary.gripId)
      const pose=driver?follow(driver,primary.binding,primary.gripId):{position:b.position,rotation:b.rotation}
      owners.push({bodyId,...who(primary),support:locks.slice(1).map(who)})
      for(const l of locks){
        const h=hands.get(l.handId), g=b.grips.find(g=>g.id===l.gripId)
        const weight=!h?0:cfg.settle>0?Math.min(1,(l.age+dt)/cfg.settle):1
        const constraint={bodyId,...who(l),role:l===primary?'primary':'support',weight,
          tracked:!!h,pose:g.pose??'wrap',bodyTarget:l===primary&&h&&!cfg.proxyMap?pose:null,
          handTarget:h?targets(h,g,l.binding,pose,weight):null}
        constraints.push(solve?solve(structuredClone(constraint)):constraint)
      }
    }
    if(cfg.proxyMap){
      const proxyFor=(actorId,side)=>cfg.proxyMap[actorId]?.[side]
      for(const e of events.slice()){
        if(!['grasp.acquire','grasp.transfer','grasp.release'].includes(e.type)) continue
        if(!proxyFor(e.actorId,e.side)||(e.from&&!proxyFor(e.from.actorId,e.from.side))){
          diagnostics.push({bodyId:e.bodyId,actorId:e.actorId,side:e.side,reason:'unmappedProxy'})
          if(e.from && proxyFor(e.from.actorId,e.from.side))
            events.push({type:'rigid.release',tick,body:e.bodyId,proxy:proxyFor(e.from.actorId,e.from.side)})
          continue
        }
        events.push(...rigidCommands([e],proxyFor))
      }
    }
    // Apply only to the downstream IK request. Keep recognition on the original
    // performance and never displace a carrying hand with an old review track.
    const freeHandTargets=[]
    for(const row of freeTrack.get(tick)??[]){
      const {actorId,side,offset}=row
      const h=hands.get(key(actorId,side))
      if(!h || next.locks.some(l=>l.handId===h.id)){
        diagnostics.push({actorId,side,reason:h?'pinnedHand':'missingHand'})
        continue
      }
      freeHandTargets.push({actorId,side,offset,palm:add(h.palm,offset),
        wrist:h.wrist?add(h.wrist,offset):null,rotation:h.hasRotation?h.rotation:null})
    }
    const result=structuredClone({events,channels:{grasp:{owners,constraints,contacts,wrists,diagnostics,freeHandTargets}}})
    state=structuredClone(next)
    return result
  }
  return {step,snapshot:()=>structuredClone(state),restore(value){
    if(value?.version!==1||!Array.isArray(value.locks)) throw new TypeError('Invalid grasp snapshot')
    state=structuredClone(value)
  }}
}
