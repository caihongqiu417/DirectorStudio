// Editable content only. All tracks, proxy definitions, masses and shapes are serialized.
import {mix,add,sub,mul,length,dot,unit} from './math.mjs'
const box=(id,position,size,mass=0,color='#607684')=>({id,position,shape:{type:'box',size},mass,color})
const floor=()=>box('floor',[0,-.04,0],[9,.08,8],0,'#e4dfd1')
const key=(f,p)=>[f,...p]
const hand=(id,actor,joint)=>({id,actor,joint,radius:.046,mass:1.3})
const actor=(id,x,z,joint,keys,lean)=>({id,x,z,joint,keys,lean,pole:[-1,.6,1],restPole:[-1,-1,.5]})
const root=()=>({fps:24,frames:132,actors:[],config:{hz:240,prediction:.008,bodies:[floor()],joints:[],proxies:[]},events:[]})

export function counter() {
  const t=root(), {bodies,proxies}=t.config
  bodies.push(box('counter',[0,.745,0],[1.56,.07,.58],0,'#997760'))
  for(const x of [-.68,.68]) bodies.push(box('leg'+x,[x,.355,0],[.07,.71,.50]))
  for(let i=0;i<8;i++) bodies.push(box('tile'+i,[-.45+i*.119,.89,-.125],[.036,.22,.105],.13,
    ['#28676a','#327c7e','#389496','#55aca7'][i%4]))
  bodies.push(box('parcel',[.535,.865,.105],[.17,.17,.17],1.2,'#dc793e'))
  proxies.push(hand('push','A','LeftHand'),hand('pick','B','LeftHand'))
  t.actors.push(actor('A',-1.025,.006,'LeftHand',[
    [0,-.92,.84,-.19],[10,-.89,1.01,-.18],[21,-.57,.96,-.125],[28,-.36,.95,-.125],
    [38,-.64,1.15,-.17],[59,-.92,.87,-.19]],[[0,0],[25,.245],[54,0]]),
  actor('B',1.025,.006,'LeftHand',[
    [0,.92,.84,.19],[12,.82,1.07,.18],[23,.535,.996,.105],[30,.535,.996,.105],
    [46,.535,1.235,.105],[66,.235,1.235,.105],[79,.235,1.075,.105],
    [83,.235,1.075,.105],[94,.46,1.265,.11],[118,.93,.855,.195]],
    [[0,0],[25,.18],[62,.335],[86,.33],[116,0]]))
  t.events.push({tick:27,type:'rigid.grab',body:'parcel',proxy:'pick'},
    {tick:82,type:'rigid.release',body:'parcel'})
  return t
}

export function cabinet() {
  const t=root(), {bodies,proxies,joints}=t.config
  bodies.push(box('frame',[0,.61,-.22],[1.46,1.22,.12]),
    box('plinth',[0,.28,-.025],[1.46,.56,.46]),
    box('leaf',[-.37,.91,.185],[.61,.65,.06],6,'#368d88'),
    box('tray',[.39,.91,.023],[.605,.32,.38],3,'#db753a'),
    box('doorStop',[-.48,.38,.6],[.09,.76,.09],0,'#b13747'),
    box('railStop',[.64,.46,.487],[.09,.92,.09],0,'#b13747'))
  const leaf=bodies.find(b=>b.id==='leaf')
  leaf.shapes=[leaf.shape,{type:'box',size:[.046,.09,.048],offset:[-.223,.09,.054],
    weight:.02,color:'#edb769'}]
  delete leaf.shape
  joints.push({id:'swing',type:'hinge',parent:'frame',child:'leaf',axis:[0,1,0],pivot:[-.065,.91,.185],limits:[0,1.19],maxForce:18},
    {id:'rail',type:'slider',parent:'frame',child:'tray',axis:[0,0,1],pivot:[.39,.91,.023],limits:[0,.415],maxForce:60})
  proxies.push(hand('swingHand','A','RightHand'),hand('railHand','B','LeftHand'))
  const path=[],slide=[]
  for(let i=0;i<=80;i+=2){
    const f=i+18, a=Math.min(1,i/28,(80-i)/28), s=(1-Math.cos(a*Math.PI))*.5
    const c=Math.cos(1.33*s), r=Math.sin(1.33*s)
    path.push(key(f,[-.065-.551*c+.125*r,1,.185+.551*r+.125*c]))
    slide.push(key(f,[.515,1,.26+.46*s]))
  }
  t.actors.push(actor('A',-.895,.51,'RightHand',[
    [0,-.8,.87,.67],[8,-.71,1.04,.51],...path,[109,-.72,1.05,.51],[128,-.8,.87,.67]],
    [[0,0],[18,.115],[48,.345],[71,.345],[98,.115],[128,0]]),
    actor('B',.895,.51,'LeftHand',[
      [0,.8,.87,.67],[8,.71,1.04,.51],...slide,[109,.72,1.05,.51],[128,.8,.87,.67]],
      [[0,0],[18,.165],[97,.165],[128,0]]))
  for (const [body,proxy] of [['leaf','swingHand'],['tray','railHand']]) {
    t.events.push({tick:19,type:'rigid.grab',body,proxy},{tick:99,type:'rigid.release',body,proxy})
  }
  return t
}

function sample(keys,t) {
  const i=keys.findIndex(k=>k[0]>t)
  if (i<1) return keys.at(i).slice(1)
  const a=keys[i-1], b=keys[i], u=(t-a[0])/(b[0]-a[0])
  return mix(a.slice(1),b.slice(1),b[0]-a[0]<=2?u:u*u*(3-2*u))
}
function elbow(a,b,pole) {
  const axis=unit(sub(b,a))
  const bend=sub(pole,mul(axis,dot(axis,pole)))
  return add(mix(a,b,.5),mul(unit(length(bend)>1e-5?bend:[0,0,1]),Math.sqrt(Math.max(0,.344**2-(length(sub(a,b))*.5)**2))))
}
export function performer(p,tick,actual) {
  const d=-Math.sign(p.x), [lean]=sample(p.lean,tick)
  const point=(x,y,z=0)=>[p.x+x*d,y,p.z+z*d]
  const joints={Pelvis:point(.17*lean,.88-.17*lean),Chest:point(.91*lean,1.315-.48*lean),
    Neck:point(lean,1.445-.51*lean), Head:point(lean+.047,1.59-.57*lean)}
  for (const side of ['Left','Right']) {
    const k=side==='Left'?-1:1
    const shoulder=joints[side+'UpperArm']=point(lean,1.35-.48*lean,k*.168)
    const h=joints[side+'Hand']=side+'Hand'===p.joint?(actual??sample(p.keys,tick)):
      point(-.022+lean*.32,.79-.1*lean,k*.235)
    const [x,y,z]=side+'Hand'===p.joint?p.pole:p.restPole
    joints[side+'Forearm']=elbow(shoulder,h,[d*x,y,d*k*z])
    joints[side+'Thigh']=point(.17*lean,.88-.17*lean,k*.094)
    joints[side+'Shin']=point(k*.054+.06+.22*lean,.456-.09*lean,k*.114)
    joints[side+'Foot']=point(k*.106,.062,k*.125)
    joints[side+'Toes']=point(k*.106+.141,.045,k*.125)
  }
  return {id:p.id,joints}
}
export const sampleFrame=(t,tick)=>({tick,time:tick/t.fps,dt:1/t.fps,actors:t.actors.map(a=>performer(a,tick)),
  bodies:[],events:t.events.filter(e=>e.tick===tick)})
