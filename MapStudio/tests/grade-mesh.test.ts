import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {BackSide,FrontSide,Mesh,Ray,Vector3} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {blank,compile,readWorld,type XZ} from '../sdk/index.js'
import {Palette,TextureBank,disposeGeometry} from '../renderer/kit.js'
import {ribbon} from '../renderer/routes.js'

// Query the first material bin (road surface and skirts) independently from
// kerbs. A raised edge must not hide a missing road triangle in this check.
function surfaces(geom:Mesh){
  const index=new MeshBVH(geom.geometry,{indirect:true})
  const above=new Ray(new Vector3(),new Vector3(0,-1,0))
  const below=new Ray(new Vector3(),new Vector3(0,1,0))
  return (p:XZ)=>{
    above.origin.set(p[0],100,p[1])
    below.origin.set(p[0],-100,p[1])
    const a=index.raycastFirst(above,FrontSide),b=index.raycastFirst(below,BackSide)
    assert.ok(a&&b,'missed road from above or below at '+p)
    assert.ok(Math.abs(a.point.y-b.point.y)<.001,'overlapping layers at '+p)
    return a.point.y
  }
}

test('curved half-width strips share a continuous centre edge across scale and traversal direction',()=>{
  for(const scale of [1,1.35])for(const reverse of [false,true]){
    const points=[[-31,-28],[-13,19],[25,14],[32,-11]]
    const {ground,world}=compile(readWorld({...blank('curve',42,'test'),
      terrain:{span:130,form:'hills',relief:6,profile:'weathered'},
      nodes:[{id:'curve',name:'弯道',rotation:[0,scale===1?0:37,0],scale:[scale,1,scale],
        body:{kind:'path',width:6,points:reverse?points.reverse():points,border:false}}]}))
    const road=ground.decks[0],pal=new Palette(world,new TextureBank())
    const mesh=ribbon(ground,road,pal)
    try{
      const sample=surfaces(mesh.children[0] as Mesh)
      const n=Math.ceil(road.curve.length/.125)
      for(let i=0;i<n;i++){
        const t=(i+.5)/n
        const left=sample(road.curve.at(t,-.00005).point)
        const right=sample(road.curve.at(t,.00005).point)
        sample(road.curve.at(t).point)
        assert.ok(Math.abs(left-right)<.001,'vertical centre seam at '+t)
      }
    }finally{disposeGeometry(mesh);pal.dispose()}
  }
})

test('tight inner bends are covered without joining two different road heights',()=>{
  for(const reverse of [false,true]){
    const p=[[-27,-27],[-15,-21],[-3,-24],[9,-15],[21,-21],[27,-27]]
    const points=reverse?p.reverse():p
    const {world,ground}=compile(readWorld({...blank('tight',1,'tight'),terrain:{form:'plane',span:66},
      nodes:[0,3.2].map((height,i)=>({id:'r'+i,name:'路'+i,
        body:{kind:'path',points,width:5,height,border:true}}))}))
    const pal=new Palette(world,new TextureBank())
    for(const road of ground.decks){
      const mesh=ribbon(ground,road,pal)
      try{
        const sample=surfaces(mesh.children[0] as Mesh)
        const n=Math.ceil(road.curve.length/.125)
        for(let i=0;i<n;i++)for(const d of [-2.46,2.46]){
          const p=road.curve.at((i+.5)/n,d).point
          if(!ground.deckAt(road,p,false))continue
          assert.ok(Math.abs(sample(p)-ground.streetHeight(road,p))<.00001)
        }
      }finally{disposeGeometry(mesh)}
    }
    pal.dispose()
  }
})
