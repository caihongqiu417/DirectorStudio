import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Raycaster, Vector3} from 'three'
import {blank,compile,readWorld,type XZ,type XYZ} from '../sdk/index.js'
import {ribbon} from '../renderer/routes.js'
import {Palette,TextureBank,disposeGeometry} from '../renderer/kit.js'

const segment=(id:string,points:XZ[],border=true,yaw=0,kind='road',height=0)=>({
  id,name:id,rotation:[0,yaw,0],body:{kind:'path',points,width:4,curve:0,use:kind,border,height},
})
const street=(...nodes:unknown[])=>compile(readWorld({...blank(),nodes})).ground
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-5,a+' ≠ '+b)

test('both edges have full-height support including the part outside the asphalt',()=>{
  const points:XZ[]=[[0,-9],[0,9]]
  const plain=street(segment('flat',points,false))
  const raised=street(segment('raised',points))
  for(const s of [-1,1]){
    for(const x of [1.896,1.96,2,2.104])near(raised.floor([x*s,.25]),.185)
    near(raised.floor([1.89*s,.25]),.055)
    near(raised.floor([2.11*s,.25]),0)
    near(plain.floor([1.96*s,.25]),.055)
    near(plain.floor([2.04*s,.25]),0)
    near(raised.floor([2*s,9.15]),0)
  }
})

test('no invisible lip at a junction, no recursive dependency on neighbouring roads',()=>{
  const a=segment('first',[[0,-14],[0,14]])
  for(const h of [0,4]){
    const b=segment('cross',[[-12,0],[12,0]],true,0,'road',h)
    for(const list of [[a,b],[b,a]]){
      const g=street(...list)
      const road=g.roads.get('first')!
      near(g.deckAt(road,[1.97,0])!.y,h?.185:.055)
      near(g.deckAt(road,[1.97,5])!.y,.185)
    }
  }
})

test('orientation, bends and vertical sampling agree with the actual kerb triangles',()=>{
  for(const yaw of [0,38,93,179,-45]){
    const {ground,world}=compile(readWorld({...blank(),terrain:{form:'hills',span:85,relief:3},
      nodes:[segment('turn',[[-9,-9],[7,-9],[7,12]],true,yaw)]}))
    const road=ground.decks[0],bank=new TextureBank(),pal=new Palette(world,bank)
    const obj=ribbon(ground,road,pal)
    obj.updateMatrixWorld(true)
    try{
      const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0))
      const {tops}=ground.sections(road)
      assert.ok(tops.size>60)
      let count=0
      for(const [a,b,c,d] of tops.values()){
        for(const tri of [[a,b,c],[a,c,d]]){
          const [x,y,z]=[0,1,2].map(i=>tri.reduce((sum,v)=>sum+v[i],0)/3) as XYZ
          ray.ray.origin.set(x,20,z)
          // At an inner turn two end blocks can overlap. Both triangles
          // must exist, and a foot must rest on the higher of the two.
          const hits=ray.intersectObject(obj,true)
          assert.ok(hits.some(hit=>Math.abs(hit.point.y-y)<1e-5))
          near(ground.floor([x,z]),hits[0].point.y)
          count++
        }
      }
      assert.equal(count,2*tops.size)
    }finally{disposeGeometry(obj);pal.dispose();bank.dispose()}
  }
})

test('a closed map edge includes the coping, during a width preview and after discard',async()=>{
  const {reviewFacts}=await import('../app/review.js')
  const {Session}=await import('../sdk/index.js')
  for(const side of [-1,1])for(const border of [true,false]){
    const offset=side*7.95
    const road=segment('check',[[offset,-6],[offset,6]],border)
    const session=new Session({...blank(),terrain:{span:20},nodes:[{...road,body:{...road.body,width:3}}]})
    const base=compile(session.world).ground
    const n=session.world.nodes[0]
    if(n.body.kind!=='path')throw Error('missing street')
    const preview=session.propose([{op:'replace',node:{...n,body:{...n.body,width:4}}}])
    const next=compile(preview.world).ground
    near(next.streetMargin(next.decks[0]),border?-.055:.05)
    assert.equal(reviewFacts(session.world,preview,base).some(s=>s.includes('超出地图')),border)
    assert.deepEqual(reviewFacts(session.world,preview,base),reviewFacts(session.world,preview,next))
    session.discard(preview.id)
    assert.ok(base.streetMargin(base.decks[0])>0)
    assert.equal(session.revision,0)
  }
})
