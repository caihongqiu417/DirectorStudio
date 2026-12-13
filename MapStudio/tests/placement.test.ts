import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,compile,nodeSchema,readWorld,rotate,Session,type NewNode,type XYZ} from '../sdk/index.js'
import {placeFootprint,snapPlacement} from '../sdk/placement.js'

const scene=(...nodes:NewNode[])=>compile(readWorld({...blank(),nodes}))
const shape=(id:string,position:XYZ,width=2,depth=1,yaw=0)=>nodeSchema.parse({
  id,name:'模块',position,rotation:[0,yaw,0],body:{kind:'shape',shape:'box',width,depth,height:1},
})
function near(a:number,b:number){assert.ok(Math.abs(a-b)<1e-8,a+' ≠ '+b)}
function local(base:XYZ,p:XYZ,yaw:number){return rotate([p[0]-base[0],p[2]-base[2]],-yaw)}

test('measured variants include custom heights, scaled widths and offsets below the support pivot',()=>{
  const site=scene()
  for(const asset of ['pipes','books','condenser']){
    const item=site.library.get(asset)!
    for(const [variant,b] of item.bounds!.entries()){
      const height=item.height*1.3
      const n=nodeSchema.parse({id:'p',name:'物件',position:[31,7,1],scale:[2,3,.5],
        rotation:[0,127,0],body:{kind:'prop',asset,height,variant}})
      const f=placeFootprint(site,n)
      near(f.width,b.width*height*2);near(f.depth,b.depth*height*.5)
      near(f.low,b.low*height*3);near(f.high,height*3)
    }
  }
})

test('pivot envelopes include offset extrusions, tilted blocks, the bulb and the actual building steps',()=>{
  const site=scene()
  const size=(body:NewNode['body'])=>placeFootprint(site,nodeSchema.parse({id:'q',name:'物件',body}))
  assert.deepEqual(size({kind:'shape',shape:'extrusion',area:[[-1,-1],[3,0],[2,2]],height:3}),
    {width:6,depth:4,low:0,high:3})
  near(size({kind:'shape',shape:'ring',depth:3}).depth,.6)
  const block=placeFootprint(site,{...shape('p',[0,0,0]),scale:[1.5,2,1],rotation:[90,61,0]})
  near(block.width,3);near(block.depth,4);near(block.high,.5);near(block.low,-.5)
  const light=size({kind:'light',type:'spot',distance:25})
  near(light.width,.174);near(light.low,-.087);near(light.high,.087)
  const hall=size({kind:'building',width:10,depth:8,roof:'flat',frame:'portal',floors:2,
    floorHeight:5,porch:1,entry:'through',detail:1})
  near(hall.width,12.59);near(hall.depth,12.02);near(hall.low,-.94);near(hall.high,.32+10+.894)
})

test('grid snaps authored XZ only, over a slope or in absolute mode, without committing the result',()=>{
  const s=new Session({...blank(),terrain:{form:'hills',relief:7,span:50}})
  const site=compile(s.world)
  const n=shape('moving',[-2.375,.32,1.18])
  const r=snapPlacement(site,n,'grid',.25)
  assert.deepEqual(r.node.position,[-2.5,.32,1.25])
  assert.deepEqual(n.position,[-2.375,.32,1.18])
  near(r.guide!.a[1],site.ground.height([-2.5,1.25])+.32)
  near(snapPlacement(site,{...n,snap:'absolute'},'grid',.25).guide!.a[1],.32)
  const preview=s.propose([{op:'insert',node:r.node}])
  assert.equal(s.world.nodes.length,0)
  s.discard(preview.id)
  assert.equal(s.revision,0)
  for(const invalid of [0,-1,NaN,Infinity])assert.equal(snapPlacement(site,n,'grid',invalid).node,n)
  assert.equal(snapPlacement(site,n,'free',.5).node,n)
})

test('either side of a rotated face uses physical dimensions and preserves tangential position and yaw',()=>{
  const origin:XYZ=[-4,0,7]
  for(const yaw of [0,90,-61,127,180])for(const sign of [-1,1])for(const axis of [0,1]){
    const target={...shape('base',origin,4,2,yaw),locked:true}
    const site=scene(target),distance=axis===0?2+.25:1+.5
    const offset=sign*(distance+.07)
    const [dx,dz]=rotate(axis===0?[offset,.13]:[.13,offset],yaw)
    const n=shape('moving',[origin[0]+dx,.3,origin[2]+dz],1,.5,yaw+90)
    const result=snapPlacement(site,n,'edge',.25)
    const p=local(origin,result.node.position,yaw)
    near(p[axis],sign*distance);near(p[1-axis],.13)
    assert.deepEqual(result.node.rotation,n.rotation)
    near(result.node.position[1],.3)
    assert.match(result.hint!,/贴齐/)
    for(const pt of [result.guide!.a,result.guide!.b]){
      near(local(origin,pt,yaw)[axis],sign*(axis?1:2))
      near(pt[1],.3)
    }
    const again=snapPlacement(site,result.node,'edge',.25)
    assert.equal(again.node,result.node)
  }
})

test('an oblique corner must touch the finite segment, not its extension',()=>{
  const site=scene(shape('base',[0,0,0],2,2))
  const x=1+1.6*Math.SQRT1_2
  const a=shape('tip',[x+.05,0,-.7],3,.2,45)
  near(snapPlacement(site,a,'edge',.5).node.position[0],x)
  const miss=shape('miss',[x+.05,0,.6],3,.2,45)
  assert.equal(snapPlacement(site,miss,'edge',.5).node,miss)
  const offset=nodeSchema.parse({id:'offset',name:'偏心',position:[1.55,0,0],
    body:{kind:'shape',shape:'extrusion',area:[[-.5,-.4],[3,-.4],[3,.4],[-.5,.4]]}})
  near(snapPlacement(site,offset,'edge',.25).node.position[0],1.5)
})

test('alignment keeps the gap, rejects distant neighbours and skips unrelated floors or instances',()=>{
  const site=scene(shape('base',[0,0,0],2,2))
  const a=shape('moving',[2.55,0,.54])
  const r=snapPlacement(site,a,'edge',.5)
  assert.deepEqual(r.node.position,[2.55,0,.5])
  assert.match(r.hint!,/对齐/)
  for(const n of [shape('far',[45,0,.54]),shape('over',[2.05,7,0]),shape('base',[2.05,0,0])]){
    assert.equal(snapPlacement(site,n,'edge',10).node,n)
  }
  const hidden=scene({...shape('base',[0,0,0],2,2),visible:false})
  assert.equal(snapPlacement(hidden,a,'edge',.5).node,a)
  const field=scene({id:'field',name:'分布',body:{kind:'scatter',assets:['crate'],area:[[-9,-6],[9,-6],[9,6],[-9,6]]}})
  assert.ok(field.objects.length)
  assert.equal(snapPlacement(field,a,'edge',.5).node,a)
})

test('a held prop, path attachment and locked node retain their original offsets',()=>{
  const site=scene(shape('base',[0,0,0],2,2))
  const n=nodeSchema.parse({id:'p',name:'物件',position:[1.23,.7,.06],body:{kind:'prop',asset:'bowl'}})
  for(const protectedNode of [{...n,locked:true},{...n,rest:'desk'},{...n,anchor:{path:'r',side:2,t:.4,face:true}}]){
    for(const mode of ['grid','edge'] as const)assert.deepEqual(snapPlacement(site,protectedNode,mode,.5),{node:protectedNode})
  }
})
