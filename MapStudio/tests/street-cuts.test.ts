import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DoubleSide,Mesh,Ray,Vector3} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {blank,compile,readWorld,type XZ} from '../sdk/index.js'
import {Palette,TextureBank,disposeGeometry} from '../renderer/kit.js'
import {ribbon} from '../renderer/routes.js'

// Keep the ray at the authored double-precision point. The backends round mesh
// positions to float metres or convert those floats once more to centimetres.
test('开放道路起终点与倒画、旋转版本均落在实体路面，换成厘米后仍可命中',()=>{
  const line:XZ[]=[[-4.42,22.01085757876],[-4.42,6.05555],[5.3200007,-4.345678],[15.3333338,-18.104616]]
  for(const angle of [0,29,93,207])for(const flip of [false,true])for(const scale of [.5,1.5]){
    const points=flip?line.slice().reverse():line
    const {ground,world}=compile(readWorld({...blank(),terrain:{span:140,form:'hills',relief:5},
      nodes:[{id:'r',name:'路',rotation:[0,angle,0],scale:[scale,1,scale],
        body:{kind:'path',use:'road',points,width:3.2,border:false}}]}))
    const road=ground.decks[0],pal=new Palette(world,new TextureBank()),mesh=ribbon(ground,road,pal)
    try{
      const geometry=(mesh.children[0] as Mesh).geometry
      for(const units of [1,100]){
        const g=geometry.clone().scale(units,units,units)
        const tree=new MeshBVH(g,{indirect:true})
        for(const t of [0,1])for(const side of [-.25,0,.25]){
          const p=road.curve.at(t,side*road.width).point
          const ray=new Ray(new Vector3(p[0]*units,100*units,p[1]*units),new Vector3(0,-1,0))
          const hit=tree.raycastFirst(ray,DoubleSide)
          assert.ok(hit,JSON.stringify({angle,flip,scale,units,t,side,p}))
          assert.ok(Math.abs(hit.point.y/units-ground.streetHeight(road,p))<.015)
        }
        g.dispose()
      }
    }finally{disposeGeometry(mesh);pal.dispose()}
  }
})
