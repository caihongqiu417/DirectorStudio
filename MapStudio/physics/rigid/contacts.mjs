import {dot,length,mul,sub,vec,xyz,zero} from './math.mjs'

// Sum solver normal impulses over substeps. Test the final geometry separately:
// an impact early in a frame can be over by the time the editor displays that frame.
export function collect(world,colliders,lookup,skip,contacts,step,count) {
  for (const [handle,id] of colliders) {
    const ca=world.getCollider(handle)
    if (!ca.isEnabled()) continue
    world.contactPairsWith(ca,cb=>{
      const other=colliders.get(cb.handle)
      if (other<=id||skip(id,other)||!cb.isEnabled()) return
      const key=JSON.stringify([id,other])
      let impulse=0, normal, point, distance=Infinity
      world.contactPair(ca,cb,(m,flipped)=>{
        for(let i=0;i<m.numContacts();i++) {
          impulse+=m.contactImpulse(i)
          if(m.contactDist(i)<distance) {
            distance=m.contactDist(i)
            normal=mul(xyz(m.normal()),flipped?-1:1)
            point=m.numSolverContacts()?xyz(m.solverContactPoint(0)):undefined
          }
        }
      })
      const hit=ca.contactCollider(cb,.0002)
      if (!hit && !(impulse>0)) return
      if (!normal&&!hit) return
      const a=lookup(id), b=lookup(other)
      normal=hit?xyz(hit.normal1):normal
      point=hit?xyz(hit.point1):point??xyz(a.translation())
      const relative=sub(xyz(b.velocityAtPoint(vec(point))),xyz(a.velocityAtPoint(vec(point))))
      let c=contacts.get(key)
      if (!c) {
        c={a:id,b:other,impulse:0,firstSubstep:step,atEnd:false}
        contacts.set(key,c)
      }
      c.impulse+=impulse
      const last=step===count&&!!hit
      if (!c.atEnd || (last && hit.distance<c.distance)) {
        Object.assign(c,{normal,point,distance:hit?.distance??null,normalSpeed:dot(normal,relative),
          atEnd:last,lastSubstep:step})
      }
    })
  }
}

export function supports(contacts,gravity,dt) {
  const up=length(gravity)?mul(gravity,-1/length(gravity)):zero
  const out=[]
  for(const c of contacts) {
    const cosine=dot(c.normal,up)
    if(!c.atEnd || Math.abs(cosine)<.6 || c.impulse<=1e-7 || Math.abs(c.normalSpeed)>.15) continue
    out.push({body:cosine>0?c.b:c.a,on:cosine>0?c.a:c.b,point:c.point,
      normal:mul(c.normal,Math.sign(cosine)),normalLoad:c.impulse*Math.abs(cosine)/dt})
  }
  return out
}
