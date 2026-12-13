import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,Group,Mesh,OrthographicCamera,ShaderMaterial} from 'three'
import {heldExtent,projectHeld,spinScale} from './screen.ts'

const skill={id:'turn',pattern:'field',spin:1.5,release:.4,duration:2,prop:'blade',propScale:1.45}
function rig(){
  const root=new Group()
  const asset=new Mesh(new BoxGeometry(.16,1,.12))
  asset.position.y=.5
  const halo=new Mesh(new BoxGeometry(.5,5,.4),new ShaderMaterial())
  const other=new Mesh(new BoxGeometry(.16,8,.12))
  other.visible=false
  root.add(asset,halo,other)
  const camera=new OrthographicCamera(-2,2,2,-2,.01,10)
  camera.position.z=4
  return {root,camera}
}
test('挂点跟随世界变换，量当前网格，忽略光晕与隐藏持物',()=>{
  const {root}=rig()
  root.position.set(.3,.5,1)
  root.rotation.z=Math.PI/2
  root.scale.setScalar(1.45)
  const a=heldExtent(root)
  assert.ok(a.grip.distanceTo(root.position)<1e-7)
  assert.ok(Math.abs(a.length-1.45)<1e-7)
  assert.ok(Math.abs(a.tip.x+1.15)<1e-7)
  root.visible=false
  assert.equal(heldExtent(root),undefined)
})
test('同一节点延迟施放，保留演员和帧窗，拒绝离屏和无效时间',()=>{
  const {root,camera}=rig()
  const at=t=>projectHeld(root,skill,34,.3,t,camera,600,600)
  assert.equal(at(.699),undefined)
  const v=at(.7)
  assert.deepEqual(v.grip,{x:300,y:300})
  assert.equal(v.tip.y,150)
  assert.equal(v.nodeId,skill.id)
  assert.equal(v.actorId,34)
  assert.equal(v.castStart,.3)
  assert.equal(at(2.7),undefined)
  assert.equal(at(NaN),undefined)
  root.position.x=3
  assert.equal(at(.9),undefined)
})
test('中心视线被挡时不透选，隐藏父节点和后方物体不挡选',()=>{
  const {root,camera}=rig()
  const block=new Group()
  block.add(new Mesh(new BoxGeometry(1,1,1)))
  block.position.set(0,.5,2)
  const pick=()=>{
    block.updateMatrixWorld()
    return projectHeld(root,skill,56,0,1,camera,800,800,[block])
  }
  assert.equal(pick(),undefined)
  block.visible=false
  assert.ok(pick())
  block.visible=true
  block.position.z=-2
  assert.ok(pick())
})
test('缩放只进旋转段，首尾渐变，其他时段保持原值',()=>{
  for(const fps of [24,30,60]){
    for(const duration of [2,.04]){
      const s={...skill,duration}
      for(let f=0;f<=3*fps;f++){
        const t=f/fps, v=spinScale(s,t)
        if(t<=s.release||t>=s.release+duration)assert.equal(v,1)
        else assert.ok(v>=1&&v<=1.45)
      }
      assert.ok(Math.abs(spinScale(s,s.release+duration/2)-1.45)<1e-7)
    }
  }
  assert.equal(spinScale({...skill,spin:0},.7),1)
  assert.ok(spinScale(skill,13/30)>1&&spinScale(skill,13/30)<spinScale(skill,14/30))
  assert.ok(Math.abs(spinScale(skill,13/30)-spinScale(skill,71/30))<1e-7)
})
