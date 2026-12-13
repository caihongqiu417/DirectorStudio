import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group,Mesh,Raycaster,Vector3} from 'three'
import type {LineSegments2} from 'three/addons/lines/LineSegments2.js'
import {BuildGuide,type BuildGuideData} from '../renderer/build-guide.js'

const pose:BuildGuideData={origin:[11,3,-6],yaw:90,width:4,depth:2,low:-.25,high:1.5,
  guide:{a:[7,2,1],b:[7,3,3]}}
function line(g:BuildGuide,name:string){return g.group.getObjectByName(name) as LineSegments2}
function point(o:LineSegments2,k:number,end=false){
  const attr=o.geometry.attributes[end?'instanceEnd':'instanceStart']
  return o.localToWorld(new Vector3(attr.getX(k),attr.getY(k),attr.getZ(k)))
}
function near(actual:Vector3,x:number,y:number,z:number){
  assert.ok(actual.distanceTo(new Vector3(x,y,z))<1e-6,'actual '+actual.toArray().join(','))
}
function buffers(g:BuildGuide){
  const objects:unknown[]=[]
  g.group.traverse(o=>{
    if(o instanceof Mesh)objects.push(o,o.geometry,o.material,...Object.values(o.geometry.attributes))
  })
  return objects
}

test('hover uses the oriented footprint, relative heights and world-space snap endpoints',()=>{
  const g=new BuildGuide(),source=structuredClone(pose)
  assert.equal(g.group.visible,false)
  g.show(source)
  assert.deepEqual(source,pose)
  const rim=line(g,'footprint'),top=line(g,'height'),snap=line(g,'snap')
  near(point(rim,0),10,2.75,-4)
  near(point(rim,0,true),10,2.75,-8)
  near(point(top,0),10,4.5,-4)
  near(point(top,2),12,4.5,-8)
  near(point(snap,0),7,2,1)
  near(point(snap,0,true),7,3,3)
  assert.equal(snap.visible,true)
  g.show({...pose,guide:{a:[2,4,6],b:[2,8,6]}})
  near(point(snap,0),2,4,6)
  near(point(snap,0,true),2,8,6)
  g.show({...pose,guide:{a:[1,0,4],b:[1,0,4]},high:pose.low})
  assert.equal(snap.visible,false)
  assert.equal(top.visible,false)
  g.show({...pose,origin:[NaN,0,1]})
  assert.equal(g.group.visible,false)
  g.dispose()
})

test('hover, invalid marker and pulse never intercept picks or rebuild mesh buffers',()=>{
  const g=new BuildGuide()
  const original=buffers(g)
  g.show(pose)
  const color=line(g,'footprint').material.color.getHex()
  assert.equal(line(g,'blocked').visible,false)
  g.show({...pose,blocked:true})
  assert.equal(line(g,'blocked').visible,true)
  assert.notEqual(line(g,'footprint').material.color.getHex(),color)
  assert.equal(line(g,'snap').visible,false)
  g.pulse()
  assert.equal(line(g,'landing').visible,false)
  for(let i=0;i<120;i++){
    g.show({...pose,yaw:-i,width:2+i/10})
    if(i%15===0)g.pulse()
    g.update(1/60)
    g.group.updateMatrixWorld()
  }
  const after=buffers(g)
  assert.equal(after.length,original.length)
  after.forEach((value,i)=>assert.equal(value,original[i]))
  const o=line(g,'corners')
  assert.ok(Math.abs(point(o,0).distanceTo(point(o,0,true))-point(o,1).distanceTo(point(o,1,true)))<1e-6)
  const ray=new Raycaster(new Vector3(11,10,-6),new Vector3(0,-1,0))
  assert.deepEqual(ray.intersectObject(g.group,true),[])
  g.dispose()
})

test('landing remains fixed through hide and next hover until the animation ends',()=>{
  const g=new BuildGuide()
  g.show(pose)
  g.pulse()
  g.hide()
  const echo=line(g,'landing')
  assert.equal(g.group.visible,true)
  assert.equal(line(g,'hover').visible,false)
  assert.equal(line(g,'snap').visible,false)
  near(point(echo,0),10,2.75,-4)
  g.show({...pose,origin:[-45,0,2],width:1,yaw:-30})
  near(point(echo,0),10,2.75,-4)
  g.update(.18)
  near(echo.position,11,2.75,-6)
  assert.ok(echo.scale.x>1&&echo.scale.z>1)
  assert.ok(echo.material.opacity>0&&echo.material.opacity<.96)
  g.update(.20)
  assert.equal(echo.visible,false)
  assert.equal(g.group.visible,true)
  g.pulse()
  near(echo.position,-45,-.25,2)
  g.hide()
  g.update(1)
  assert.equal(g.group.visible,false)
  g.dispose()
})

test('reduced motion keeps a brief static mark, dispose detaches and frees each object once',()=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,'matchMedia')
  Object.defineProperty(globalThis,'matchMedia',{configurable:true,value:(query:string)=>{
    assert.equal(query,'(prefers-reduced-motion: reduce)')
    return {matches:true}
  }})
  try{
    const parent=new Group(),g=new BuildGuide()
    parent.add(g.group)
    g.show(pose)
    g.pulse()
    g.hide()
    const echo=line(g,'landing'),alpha=echo.material.opacity
    g.update(.15)
    assert.equal(echo.visible,true)
    near(echo.scale,1,1,1)
    assert.equal(echo.material.opacity,alpha)
    g.update(.08)
    assert.equal(g.group.visible,false)
    let count=0,freed=0
    g.group.traverse(o=>{
      if(!(o instanceof Mesh))return
      assert.equal(o.material.depthWrite,false)
      assert.equal(o.material.depthTest,false)
      count+=2
      o.geometry.addEventListener('dispose',()=>freed++)
      o.material.addEventListener('dispose',()=>freed++)
    })
    g.dispose()
    g.dispose()
    assert.ok(count>0)
    assert.equal(freed,count)
    assert.equal(parent.children.length,0)
    assert.equal(g.group.children.length,0)
  }finally{
    if(old)Object.defineProperty(globalThis,'matchMedia',old)
    else Reflect.deleteProperty(globalThis,'matchMedia')
  }
})
