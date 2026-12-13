import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Mesh,Raycaster,Vector3} from 'three'
import {blank,compile,dist,mid,readWorld,type XZ} from '../sdk/index.js'
import {Palette,TextureBank,disposeGeometry} from '../renderer/kit.js'
import {ribbon} from '../renderer/routes.js'

function street(points:XZ[],width=3.2,border=true,curve=0){
  const {ground,world}=compile(readWorld({...blank('弯道',347,'street'),
    terrain:{form:'plane',span:4096},
    nodes:[{id:'r',name:'路',body:{kind:'path',use:'road',points,width,border,curve}}]}))
  const road=ground.decks[0]
  return {ground,world,road,...ground.sections(road)}
}

const elbow:XZ[]=[[-6,0],[0,0],[0,6]]
const loop:XZ[]=[[-3,-3],[3,-3],[3,3],[-3,3],[-3,-3]]

test('both inner roots meet exactly and the exposed outer arc keeps its kerb, including at a loop seam',()=>{
  for(const points of [elbow,loop])for(const reverse of [false,true]){
    for(const width of [.36,3.2])for(const border of [false,true]){
      const {cells,tops,height}=street(reverse?[...points].reverse():points,width,border)
      const inner=reverse?1:-1
      for(const p of points.slice(points===loop?0:1,-1)){
        const at=(q:XZ)=>dist(p,q)<1e-9
        const roots=cells.filter(c=>c.side===inner&&(at(c.a.center)||at(c.b.center)))
        assert.equal(roots.length,2)
        for(const cell of roots){
          const s=at(cell.a.center)?cell.a:cell.b
          assert.equal(s.width,0)
          assert.deepEqual(s.edge,s.center)
          assert.ok(!cell.edge&&!tops.has(cell))
        }
        const fan=cells.filter(c=>at(c.a.center)&&at(c.b.center))
        assert.ok(fan.length)
        for(const cell of fan){
          assert.equal(cell.side,-inner)
          assert.equal(cell.a.width,width/2)
          assert.equal(cell.b.width,width/2)
          assert.ok(cell.edge)
          assert.equal(tops.has(cell),border)
          const y=height(mid(cell.a.edge,cell.b.edge))
          if(border)assert.ok(y!==undefined&&Math.abs(y-.185)<1e-8)
          else assert.equal(y,undefined)
        }
      }
    }
  }
})

test('a short inside span retains its middle and a nearly straight miter retains both half widths',()=>{
  const tight=street([[-2,0],[0,0],[0,.16],[-2,.16]])
  const inner=tight.cells.filter(c=>c.side===-1&&c.a.center[0]===0&&c.b.center[0]===0)
  assert.ok(inner.length>=2)
  assert.ok(inner.every(c=>c.a.width>0||c.b.width>0))
  assert.ok(inner.some(c=>dist(c.b.center,[0,.08])<1e-9&&c.b.width>0))
  const gentle=street([[-6,0],[0,0],[6,.01]])
  const ends=gentle.cells.flatMap(c=>[c.a,c.b]).filter(s=>dist(s.center,[0,0])<1e-9)
  assert.equal(ends.length,4)
  assert.ok(ends.every(s=>s.width===gentle.road.width/2))
})

test('Float32 road triangles remain measurable at smoothed bends and far from the origin',()=>{
  for(const [x,curve] of [[0,.65],[0,0],[2000,0]])for(const reverse of [false,true]){
    const points=elbow.map(([u,v]):XZ=>[u+x,v])
    const {ground,world,road}=street(reverse?points.reverse():points,3.2,true,curve)
    const bank=new TextureBank(),palette=new Palette(world,bank),mesh=ribbon(ground,road,palette)
    try{
      const asphalt=mesh.children[0] as Mesh
      const a=new Vector3(),b=new Vector3(),c=new Vector3()
      for(const child of mesh.children){
        const geometry=(child as Mesh).geometry
        const index=geometry.index!,position=geometry.getAttribute('position')
        assert.ok(index.count>0)
        // The unnormalised face normal has length twice the area, in m².
        for(let i=0;i<index.count;i+=3){
          a.fromBufferAttribute(position,index.getX(i))
          b.fromBufferAttribute(position,index.getX(i+1)).sub(a)
          c.fromBufferAttribute(position,index.getX(i+2)).sub(a)
          assert.ok(b.cross(c).length()>1e-5,'thin face at '+a.toArray())
        }
      }
      // Probe the two inner wedges and their common diagonal independently
      // of the raised kerb. Removing the slivers must not leave a pinhole.
      if(!curve)for(const [u,v] of [[-.003,.001],[-.002,.002],[-.001,.003]]){
        const ray=new Raycaster(new Vector3(x+u,1,v),new Vector3(0,-1,0))
        const hit=ray.intersectObject(asphalt,false)[0]
        assert.ok(hit&&Math.abs(hit.point.y-.055)<1e-6)
      }
    }finally{disposeGeometry(mesh);palette.dispose();bank.dispose()}
  }
})
