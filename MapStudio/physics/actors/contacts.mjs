import {add,sub,mul,flat,dist,len,rotate,inv,mix,ease} from './math.mjs'

export const sides=['Left','Right']
export const hip=j=>j.LeftThigh&&j.RightThigh ? mix(j.LeftThigh,j.RightThigh,.5) : j.Pelvis
export const back=j=>j.LeftUpperArm&&j.RightUpperArm ? mix(j.LeftUpperArm,j.RightUpperArm,.5) : j.Chest
export const defaults={heel:.08,toe:.035,seat:.08,hand:.035,back:.09}
export const local=(body,p)=>rotate(inv(body.rotation??[0,0,0,1]),sub(p,body.position))
export const world=(body,p)=>add(rotate(body.rotation??[0,0,0,1],p),body.position)
export const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)]
const center=points=>[0,1,2].map(k=>median(points.map(p=>p[k])))
export const pinWeight=(c,t)=>c.start<=t&&t<=c.end?1:
  c.fade ? ease(1-Math.max(c.start-t,t-c.end)/c.fade) : 0

// Feet are measured at two independent pads. Swinging a toe or pivoting
// around it should not be classified as a full sole planted on the floor.
export function sole(j,s,rig,floor) {
  const foot=j[s+'Foot'],toe=j[s+'Toes']
  return Math.min(foot[1]-rig.heel,toe?toe[1]-rig.toe:Infinity)-floor
}
function speed(points,i,hz) {
  const a=Math.max(0,i-1),b=Math.min(points.length-1,i+1)
  return points[a]&&points[b]?dist(points[b],points[a])*hz/Math.max(1,b-a):Infinity
}
function unloading(points,i,hz,base) {
  const a=Math.max(0,i-1),b=Math.min(points.length-1,i+1)
  if(!points[b]||!points[a]||b===a)return false
  // Exclude heel rise on push-off. Pinning a rolling heel also shortens
  // the support leg and makes the other knee pop at weight transfer.
  return points[i][1]-base>.006 && (points[b][1]-points[a][1])*hz/(b-a)>.075
}
function runs(n,test,min,visit) {
  for(let i=0;i<n;){
    if(!test(i)){i++;continue}
    const first=i++
    while(i<n && test(i)) i++
    if(i-first>=min) visit(first,i-1)
  }
}

// A surface explicitly describes its function and the box at capture.
// No inference from a prop's file name, actor ID or shot content.
export function analyzeTrack(samples,{fps=30,firstTick=0,floor=0,rig={},surfaces=[]}={}) {
  if(!(fps>0&&Number.isFinite(fps))) throw Error('Invalid fps')
  const pads={...defaults,...rig}, contacts=[]
  const push=(a,b,fade,data)=>contacts.push({...data,start:a+firstTick,end:b+firstTick,fade:Math.round(fade*fps)})
  if(floor!==null) for(const side of sides) {
    const feet=samples.map(j=>j[side+'Foot']),toes=samples.map(j=>j[side+'Toes'])
    runs(samples.length,i=>feet[i] && Math.abs(sole(samples[i],side,pads,floor))<=.028 &&
      feet[i][1]-floor-pads.heel<=.032 &&
      !unloading(feet,i,fps,floor+pads.heel) &&
      speed(feet,i,fps)<.23 && (!toes[i]||speed(toes,i,fps)<.23),
      Math.max(2,Math.ceil(.09*fps)),(a,b)=>{
        const anchor=center(feet.slice(a,b+1))
        const toe=toes[a]?center(toes.slice(a,b+1)):null
        const edge=i=>({foot:feet[i],toe:toes[i]??null})
        push(a,b,.165,{kind:'foot',side,anchor,toe,enter:edge(a),exit:edge(b)})
      })
  }
  for(const body of surfaces) {
    const h=body.halfExtents
    for(const kind of body.supports??[]) for(const side of kind==='hand'?sides:['']) {
      const point=kind==='seat'?hip:kind==='back'?back:j=>j[side+'Hand']
      const axis=kind==='back'?2:1
      const points=samples.map(j=>point(j)&&local(body,point(j)))
      const inside=i=>{
        const p=points[i]
        if(!p || Math.abs(p[axis]-pads[kind]-h[axis])>(kind==='seat'?.021:.032)) return false
        if(Math.abs(p[0])>h[0] || Math.abs(p[3-axis])>h[3-axis]) return false
        if(kind==='seat'){
          const j=samples[i],k=j.LeftShin&&j.RightShin&&mix(j.LeftShin,j.RightShin,.5)
          if(k&&hip(j)[1]-k[1]>.23) return false
        }
        return true
      }
      runs(samples.length,inside,Math.ceil(fps*(kind==='seat'?.28:.10)),(a,b)=>{
        // A palm may slide while bearing weight. Preserve a purposeful
        // tangential stroke rather than deferring it until release.
        const p=kind==='hand'?points[a].slice():center(points.slice(a,b+1))
        p[axis]=h[axis]+pads[kind]
        const slide=kind==='hand'&&points.slice(a,b+1).some(v=>dist(flat(v),flat(p))>pads.hand*.65)
        push(a,b,kind==='seat'?1.1:.23,{kind,side,body:body.id,anchor:p,
          ...(slide?{slide:true}:{}),enter:points[a],exit:points[b]})
      })
    }
  }
  return {contacts:contacts.sort((a,b)=>a.start-b.start)}
}

export function proxies(id,j,prev,dt,rig) {
  const out=[]
  function capsule(key,a,b,radius) {
    if(!a||!b)return
    const old=prev?.find(p=>p.key===key)
    const va=old?mul(sub(a,old.a),1/dt):[0,0,0]
    const vb=old?mul(sub(b,old.b),1/dt):[0,0,0]
    out.push({id:JSON.stringify([id,key]),key,a,b,radius,va,vb})
  }
  capsule('seat',hip(j),hip(j),rig.seat)
  capsule('torso',j.Pelvis,j.Chest,.115)
  capsule('back',back(j),back(j),rig.back)
  capsule('head',j.Head,j.Head,.104)
  for(const s of sides) {
    const [a,b,c,d,e,f,g]=['Thigh','Shin','Foot','Toes','UpperArm','Forearm','Hand'].map(k=>j[s+k])
    capsule(s+'Thigh',a,b,.063)
    capsule(s+'Shin',b,c,.047)
    capsule(s+'Foot',c,d??c,rig.toe)
    capsule(s+'Heel',c,c,rig.heel)
    capsule(s+'Shoulder',e,e,.065)
    capsule(s+'UpperArm',e,f,.043)
    capsule(s+'Forearm',f,g,.034)
    capsule(s+'Hand',g,g,rig.hand)
  }
  return out
}
