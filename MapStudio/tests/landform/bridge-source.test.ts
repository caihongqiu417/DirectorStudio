import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Mesh} from 'three'
import {Palette,TextureBank,disposeGeometry} from '../../renderer/kit.js'
import {v3,type XYZ} from '../../sdk/index.js'
import {bridgeStructure,compileLandform} from '../../sdk/landform/bridge.js'
import {bridgeRibbon} from '../../app/landform/bridge-render.js'
import {layouts,bridgeCase,compareBridge} from './bridge-survey.js'
import {auditMesh} from './mesh.js'

test('桥板首材质，三角形、顶点、面向和 UV 与共享结构一致',()=>{
  for(const config of layouts.filter(c=>c.kind==='deck')){
    const {site,path}=bridgeCase(config,false)
    const road=site.ground.roads.get(path)!
    const bridge=bridgeStructure(site.ground,road)
    const bank=new TextureBank(),pal=new Palette(site.world,bank)
    const root=bridgeRibbon(site.ground,road,pal)
    try{
      assert.equal(root.children[0].userData.bridgeRole,'deck')
      assert.deepEqual(root.children.map(o=>o.userData.bridgeRole),Array.from(new Set(bridge.faces.map(f=>f.role))))
      for(const mesh of root.children){
        assert.ok(mesh instanceof Mesh)
        const {position,uv,color}=mesh.geometry.attributes
        const group=bridge.faces.filter(f=>f.role===mesh.userData.bridgeRole)
        const indices=mesh.geometry.index!
        assert.equal(indices.count,group.length*3)
        group.forEach((face,i)=>{
          for(let j=0;j<3;j++){
            const k=indices.getX(3*i+j)
            const p=face.points[j],v=[position.getX(k),position.getY(k),position.getZ(k),uv.getX(k),uv.getY(k),color.getX(k)]
            assert.ok(v.every(Number.isFinite))
            assert.deepEqual(v,[...p,face.uv[2*j],face.uv[2*j+1],face.shade].map(Math.fround))
          }
        })
      }
    }finally{disposeGeometry(root);pal.dispose();bank.dispose()}
  }
})

for(const config of layouts)test('按真实足点对照两版桥梁，正反重画 '+config.name,async()=>{
  const pair=[await compareBridge(config,false),await compareBridge(config,true)]
  const blocked=config.kind==='pier'||config.kind==='beam'
  for(const {stats,legacy,structure,proof} of pair){
    assert.ok(stats.walkErrorM<1e-6)
    assert.equal(legacy.samples,structure.samples)
    assert.equal(legacy.toleranceM,.03)
    for(const a of [legacy,structure,proof]){
      assert.equal(a.toleranceM,legacy.toleranceM)
      assert.equal(a.missingDeck.length+a.floating.length+a.sunken.length,0)
    }
    assert.equal(stats.reachable,!blocked)
    assert.equal(!!stats.stopped,blocked)
    assert.equal(proof.blocked.length,0)
    if(blocked){
      assert.ok(stats.rejections.length>0)
      assert.ok(structure.blocked.length>0)
      assert.equal(structure.lowest?.part,config.kind)
      assert.equal(structure.lowest?.blocker,'upper')
      assert.ok(structure.minHeadroomM!<structure.heightM)
    }else{
      assert.equal(structure.blocked.length+proof.blocked.length,0)
      assert.ok(stats.newWalkErrorM<1e-6)
      if(config.kind==='deck'){
        assert.ok(legacy.maxSinkM>.02)
        assert.ok(structure.maxSinkM<legacy.maxSinkM)
      }else{
        assert.ok(proof.minHeadroomM!>proof.heightM)
        assert.ok(stats.sharedHeadroomM!==null&&stats.sharedHeadroomM<=proof.minHeadroomM!+1e-5)
      }
    }
  }
  const [a,b]=pair
  if(config.kind==='under')assert.ok(Math.abs(a.stats.newHeadroomM!-b.stats.newHeadroomM!)<1e-5)
  if(config.name==='rolled')assert.ok(Math.abs(a.stats.oldHeadroomM!-b.stats.oldHeadroomM!)>.07)
  if(config.name==='rolled-low'){
    assert.ok(a.stats.oldBlocked>0)
    assert.equal(b.stats.oldBlocked,0)
  }
})

test('弯桥在路心两侧四分之一桥宽处都有连续支撑',async()=>{
  const curve=layouts.find(c=>c.bend)!
  for(const reverse of [false,true]){
    const {site,path}=bridgeCase(curve,reverse)
    const shared=compileLandform(site.world)
    const road=shared.ground.roads.get(path)!
    const n=Math.ceil(road.curve.length/.125)
    for(const side of [-road.width/4,road.width/4]){
      const probes:XYZ[]=Array.from({length:n},(_,i)=>{
        const t=(i+.5)/n
        return v3(road.curve.at(t,side).point,shared.ground.roadHeight(road,t,side))
      })
      const report=await auditMesh(shared,probes,path,{source:'structure'})
      assert.equal(report.missingDeck.length+report.floating.length+report.sunken.length+report.blocked.length,0)
    }
  }
})
