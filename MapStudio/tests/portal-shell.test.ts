import test from 'node:test'
import assert from 'node:assert/strict'
import {Raycaster,Vector3,Mesh} from 'three'
import {blank,buildingSchema,entrySlabs,landing,opening,plinth,compile,Session,interpret, type Building,type XYZ} from '../sdk/index.js'
import {building} from '../renderer/architecture.js'
import {Palette,TextureBank,disposeGeometry} from '../renderer/kit.js'
import {reviewFacts} from '../app/review.js'

// Shoot the actual merged mesh. A collision-only check cannot catch an
// ornamental sill, slab, column, handle, or shutter across the clear route.
function mesh(b:Building){
  const bank=new TextureBank(),pal=new Palette(blank(),bank)
  const root=building(b,pal,'测试构造','subject')
  root.updateMatrixWorld(true)
  const cast=(origin:XYZ,direction:XYZ,far=Infinity)=>{
    const ray=new Raycaster(new Vector3(...origin),new Vector3(...direction).normalize(),0,far)
    return ray.intersectObject(root,true)[0]?.distance??Infinity
  }
  const close=()=>{disposeGeometry(root);pal.dispose();bank.dispose()}
  return {cast,close,root}
}
function near(actual:number,expected:number){
  assert.ok(Math.abs(actual-expected)<1e-5,actual+' m vs '+expected+' m')
}
test('portal fronts, backs and visible steps match the collision cross-section with every roof and the open top',()=>{
  for(const roof of buildingSchema.shape.roof.unwrap().options){
    for(const [width,depth,floorHeight,floors] of [[2.4,3,2.7,1],[8,11,4.8,1],[23,17,6.5,3]]){
      const b=buildingSchema.parse({kind:'building',frame:'portal',entry:'through',width,depth,
        floorHeight,floors,roof,stepped:.31,detail:1})
      const c=opening(b),{cast,close,root}=mesh(b)
      try{
        for(const sign of [-1,1]){
          for(const y of [.015,c.clearance*.52,c.clearance-.01]){
            const origin:XYZ=[0,landing+y,sign*b.depth/2]
            near(cast(origin,[1,0,0]),c.clear/2)
            near(cast(origin,[-1,0,0]),c.clear/2)
          }
          near(cast([0,landing,sign*b.depth/2],[0,1,0]),c.clearance)
          for(const x of [-c.clear/2+.005,0,c.clear/2-.005]){
            for(const y of [.01,c.clearance/2,c.clearance-.01])
              assert.equal(cast([x,landing+y,sign*(b.depth/2+2)],[0,0,-sign],b.depth+4),Infinity)
          }
        }
        for(const slab of entrySlabs(b)){
          const y=landing+.5
          near(y-cast([0,y,slab.z],[0,-1,0]),slab.top)
        }
        if(floors>1)near(cast([0,landing+.1,0],[0,1,0]),plinth+floorHeight-.12-landing-.1)
        root.traverse(m=>{
          if(!(m instanceof Mesh))return
          for(const name of ['position','uv','normal'])
            assert.ok(m.geometry.attributes[name].array.every(Number.isFinite))
        })
      }finally{close()}
    }
  }
})

test('a closed hall keeps its shutter and an open front cannot walk through a closed back',()=>{
  for(const entry of ['closed','front','through'] as const){
    const b=buildingSchema.parse({kind:'building',frame:'portal',entry,detail:0})
    const {cast,close}=mesh(b)
    try{
      assert.equal(cast([0,1,0],[0,0,1])===Infinity,entry!=='closed')
      assert.equal(cast([0,1,0],[0,0,-1])===Infinity,entry==='through')
    }finally{close()}
  }
})

test('existing shells retain ID, scope, explicit dimensions and approval while changing their use',()=>{
  const session=new Session({...blank(),nodes:[
    {id:'one',name:'门厅',body:{kind:'building'},scale:[1.25,1.5,.95]},
    {id:'two',name:'背景',body:{kind:'building'},position:[25,0,-20],locked:true},
  ]})
  const before=session.world
  const proposal=interpret(compile(before),{summary:'改为大开间',actions:[{
    action:'edit',target:'selection',frame:'portal',trim:'metal',tiles:'rust',material:'brick',depth:8,
    floorHeight:4.8,entry:'through',width:7,
  }]},{selection:{ids:['one']},scope:'selected'})
  const revised=session.propose(proposal)
  assert.equal(before,session.world)
  assert.deepEqual(revised.diff.modified,['one'])
  const body=revised.world.nodes[0].body
  if(body.kind!=='building')throw Error()
  assert.equal(body.depth,8)
  assert.equal(body.floorHeight,4.8)
  assert.equal(body.trim,'metal')
  assert.equal(body.tiles,'rust')
  assert.equal(body.wall,'brick')
  assert.match(reviewFacts(before,revised).join(),/门宽 4.26 米，高 6.00 米/)
  session.approve(revised.id)
  assert.deepEqual(session.world.nodes[1],before.nodes[1])
  session.approve(session.undo().id)
  assert.equal(session.world,before)
})
