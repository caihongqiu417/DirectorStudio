import assert from 'node:assert/strict'
import test from 'node:test'
import {blank,buildNavigation,compile,dist,horizontal,readWorld,replayWalk,rotate,v3,walk,
  type Compiled,type NewNode,type Traversal,type XZ} from '../sdk/index.js'

function site(...nodes:NewNode[]){return compile(readWorld({...blank('通行',22,'test'),nodes}))}
function cross(s:Compiled,a:XZ,b:XZ,cfg:Traversal={}){
  return buildNavigation(s,{worldId:s.world.id,markers:[{id:'a',at:a},{id:'b',at:b}],
    links:[{id:'path',from:'a',to:'b',twoWay:true}]},{mode:'links',...cfg})
}
function solid(shape:'box'|'cylinder',yaw:number,height=2,base=0,walkable=false):NewNode{
  return {id:'blocker',name:'Block',rotation:[0,yaw,0],position:[0,base,0],snap:'absolute',
    body:{kind:'shape',shape,width:1,depth:1,height,walkable}}
}
const route:NewNode={id:'strip',name:'Strip',body:{kind:'path',use:'road',points:[[-5,0],[5,0]],width:2,border:false}}
const resolutions=[.28,.1,.05,.0125]

test('coarse and fine samples agree on box corner clips at three rotations',()=>{
  for(const yaw of [0,37,-115]){
    const s=site(solid('box',yaw))
    const a=rotate([.705,.795],yaw),b=rotate([.795,.705],yaw)
    for(const resolution of resolutions){
      const g=cross(s,a,b,{resolution})
      for(const pair of [['a','b'],['b','a']] as const)assert.equal(g.route(pair[0],pair[1]),null)
      assert.ok(g.rejections.every(r=>r.blocker==='blocker'&&r.reason==='obstacle'))
    }
    for(const [p,q] of [[a,b],[b,a]]){
      const feet=walk(s,v3(p),q[0]-p[0],q[1]-p[1])
      assert.ok(dist(horizontal(feet),q)>1e-6)
    }
  }
})

test('round tangency is allowed and a true incursion is blocked even between samples',()=>{
  const s=site(solid('cylinder',0))
  for(const resolution of resolutions){
    const clip=cross(s,[-.11,.775],[.11,.775],{resolution})
    assert.equal(clip.route('a','b'),null)
    const through=cross(s,[-.11,.78],[.11,.78],{resolution}).route('a','b')!
    assert.ok(Math.abs(through.minWidth!-.56)<1e-6)
    assert.ok(replayWalk(s,through).maxError!<1e-6)
  }
  assert.equal(walk(s,[-.11,0,.775],.22,0)[0],-.11)
})

test('sweeps respect the actual head gap and avoid floor-crossing voids',()=>{
  for(const [base,safe] of [[1.74,false],[1.75,true],[2.5,true]] as const){
    const s=site(solid('box',0,.1,base)),a:XZ=[.705,.795],b:XZ=[.795,.705]
    const g=cross(s,a,b)
    assert.equal(!!g.route('a','b'),safe)
    if(!safe)assert.equal(g.rejections[0].reason,'overhead')
    assert.equal(dist(horizontal(walk(s,v3(a),.09,-.09)),b)<1e-6,safe)
  }
})

test('street lips, kerbs, and horizontal slabs obey step and drop limits independently of grade',()=>{
  for(const s of [site(route),site({...route,body:{kind:'path',use:'road',points:[[-5,0],[5,0]],width:2,border:true}}),site(solid('box',31,.23,0,true))]){
    const a:XZ=[0,-3],b:XZ=[0,3]
    for(const resolution of resolutions){
      const g=cross(s,a,b,{resolution,slope:1})
      for(const [from,to] of [['a','b'],['b','a']]){
        const trip=g.route(from,to)!
        assert.ok(trip)
        assert.ok(trip.maxSlope<1e-6)
        assert.ok(replayWalk(s,trip).maxError!<1e-6)
      }
      assert.equal(cross(s,a,b,{resolution,slope:90,step:.03}).route('a','b'),null)
      assert.equal(cross(s,a,b,{resolution,slope:90,drop:.03}).route('a','b'),null)
    }
  }
})

test('continuous steep grades on both terrain and bridge are still rejected in both directions',()=>{
  const hill:NewNode={id:'hill',name:'Hill',body:{kind:'patch',mode:'raise',amount:1,fade:1.2,area:[[-4,0],[4,0],[4,4],[-4,4]]}}
  const arch:NewNode={id:'arch',name:'Arch',body:{kind:'path',use:'bridge',points:[[0,-3],[0,3]],width:3}}
  for(const s of [site(hill),site(hill,route),site(arch)])for(const resolution of resolutions){
    const g=cross(s,[0,-2],[0,2],{resolution,slope:4})
    assert.equal(g.route('a','b'),null)
    assert.equal(g.route('b','a'),null)
    assert.ok(g.rejections.every(r=>r.reason==='slope'))
    assert.ok(cross(s,[0,-2],[0,2],{resolution,slope:80}).route('a','b'))
  }
})

test('a grade refinement counts against the explicit sampling budget',()=>{
  assert.throws(()=>cross(site(route),[0,-1.05],[0,-.95],{maxSamples:4}),/采样预算/)
})
