import assert from 'node:assert/strict'
import test from 'node:test'
import { skinActor,measureSkin,glovePin } from './index.mjs'
import { sub,cross,norm,closest } from '../contact.mjs'
import { blank,populate,sample,settings } from '../takes.mjs'
import { createSystem } from '../index.mjs'

const triangle=(vertices,material='patch')=>({vertices,triangles:[[0,1,2]],materials:[material]})
const cloth=vertices=>({...triangle(vertices),kind:'cloth',id:'sheet',radius:.005})
const rope=(vertices,radius)=>({id:'strand',kind:'rope',radius,vertices,triangles:[]})
const patch=triangle([[0,0,0],[1,0,0],[0,1,0]])
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<=e,`${a} vs ${b}`)
const project=populate(blank())

test('crossing, plane gap, coplanar containment, edge-edge and collapsed features',()=>{
  const cases=[
    [[[.2,.1,-1],[.2,.1,1],[.3,.2,1]],0],
    [[[.2,.1,.003],[.2,.2,.003],[.3,.2,.003]],.003],
    [[[.2,.1,0],[.2,.2,0],[.3,.2,0]],0],
    [[[.25,-1,.02],[.25,2,.02],[.3,2,.1]],.02],
    [[[1,0,0],[2,0,0],[1,1,0]],0],
    [[[.2,.1,.4],[.2,.1,.4],[.2,.1,.4]],.4],
    [[[2,0,-1],[2,0,1],[2,0,0]],1]
  ]
  for (const [vertices,d] of cases) {
    const a=measureSkin(patch,cloth(vertices))
    near(a.minDistance,d)
    near(norm(sub(a.nearest.skinPoint,a.nearest.itemPoint)),d)
    near(measureSkin(triangle(vertices),cloth(patch.vertices)).minDistance,d)
    assert.equal(a.intersectingFaces,Number(d===0))
    assert.equal(a.intersectingPairs,a.pairs.length)
  }
})

test('per-face material and unique skin faces with multiple cloth triangles',()=>{
  const mesh={...patch,triangles:[[0,1,2],[1,0,2]],materials:['LeftCuff','RightPalm']}
  const item={...cloth(patch.vertices),triangles:mesh.triangles}
  const result=JSON.parse(JSON.stringify(measureSkin(mesh,item)))
  assert.equal(result.intersectingFaces,2)
  assert.equal(result.intersectingPairs,4)
  assert.equal(result.materials.LeftCuff.intersectingPairs,2)
  assert.equal(result.materials.RightPalm.intersectingFaces,1)
  assert.deepEqual(result.pairs.sort(),[[0,0],[0,1],[1,0],[1,1]])
})

test('rope wall, axis gap, end cap, tangency, collapsed segment and enclosed triangle',()=>{
  for (const [vertices,r,d,clearance,count] of [
    [[[.2,.2,.3],[.2,.3,.3]],.1,.2,.2,0],
    [[[.2,.2,.1],[.2,.3,.1]],.1,0,0,1],
    [[[.2,.2,-.5],[.2,.2,.5]],.1,0,-.1,1],
    [[[.2,.2,-.6],[.2,.2,0]],.2,0,-.2,1],
    [[[0,0,0],[0,0,0]],1.5,.5,-1.5,0],
    [[[0,0,0],[0,0,0]],.3,0,-.3,1]
  ]) {
    const a=measureSkin(patch,rope(vertices,r))
    near(a.minDistance,d)
    near(a.minClearance,clearance)
    near(norm(sub(a.nearest.skinPoint,a.nearest.itemPoint)),d)
    assert.equal(a.intersectingFaces,count)
    assert.equal(a.insideFaces,Number(clearance<0))
  }
})

test('fast triangle path matches an exhaustive six segment-to-face reference',()=>{
  let seed=1213
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32)*2-1
  function soup(size) {
    const vertices=Array.from({length:size*3},()=>[random(),random(),random()])
    return {vertices,triangles:Array.from({length:size},(_,i)=>[3*i,3*i+1,3*i+2]),
      materials:Array.from({length:size},(_,i)=>'m'+i%3)}
  }
  function edges(f,g) {
    return Math.min(...g.map((p,i)=>closest(...f,p,g[(i+1)%3]).d2))
  }
  for (let k=0;k<25;k++) {
    const a=soup(11),b=soup(9),pairs=[],dist={m0:Infinity,m1:Infinity,m2:Infinity}
    for (const p of b.vertices) p[0]+=k/9
    const result=measureSkin(a,{...b,id:'test',kind:'cloth'})
    for (const [i,f] of a.triangles.entries()) for (const [j,g] of b.triangles.entries()) {
      const u=f.map(n=>a.vertices[n]), v=g.map(n=>b.vertices[n])
      const d=Math.sqrt(Math.min(edges(u,v),edges(v,u)))
      if (d<=1e-9) pairs.push([i,j])
      const m=a.materials[i]
      dist[m]=Math.min(dist[m],d)
    }
    assert.deepEqual(result.pairs.sort(),pairs.sort())
    for (const [key,d] of Object.entries(dist)) {
      const {minDistance,nearest}=result.materials[key]
      near(minDistance,d)
      near(norm(sub(nearest.skinPoint,nearest.itemPoint)),d)
    }
  }
})

test('all poses keep palms local, feet grounded and topology stable, independent of seek order',()=>{
  const first=skinActor(sample(project.shots[0],0).actors[0])
  assert.equal(first.triangles.length,first.materials.length)
  const indices=material=>[...new Set(first.triangles.filter((_,i)=>first.materials[i]===material).flat())]
  const sides=['Left','Right'].map(s=>({s,palm:indices(s+'Palm'),foot:indices(s+'Boot'),tips:indices(s+'Fingers')}))
  for (const shot of project.shots) for (let f=0;f<shot.frames;f++) {
    for (const actor of sample(shot,f).actors) {
      const m=skinActor(actor)
      assert.equal(m.triangles,first.triangles)
      for (const {s,palm,foot,tips} of sides) {
        const distance=i=>norm(sub(m.vertices[i],actor.joints[s+'Hand']))
        assert.ok(Math.max(...palm.map(distance))<.065,'palm drift '+f)
        assert.ok(Math.max(...tips.map(distance))>.10)
        near(Math.min(...foot.map(i=>m.vertices[i][1])),0,.001)
      }
      for (const [a,b,c] of m.triangles) {
        const p=m.vertices[a]
        assert.ok(norm(cross(sub(m.vertices[b],p),sub(m.vertices[c],p)))>1e-9)
      }
    }
  }
  assert.deepEqual(first,skinActor(sample(project.shots[0],0).actors[0]))
})

test('translation and yaw of input transform all skinned vertices identically',()=>{
  const a=sample(project.shots[0],49).actors[0], before=structuredClone(a)
  const transform=([x,y,z])=>[z+2,y-1,-x+3]
  const b={...a,joints:Object.fromEntries(Object.entries(a.joints).map(([k,v])=>[k,transform(v)]))}
  const x=skinActor(a),y=skinActor(b)
  assert.deepEqual(a,before)
  for (let i=0;i<x.vertices.length;i++) near(norm(sub(transform(x.vertices[i]),y.vertices[i])),0)
})

test('live step item can be measured without mutating either input',()=>{
  for (const shot of project.shots) {
    const frame=sample(shot,0)
    const {items}=createSystem(settings(shot)).step(frame).channels.cloth
    const before=structuredClone(items)
    for (const a of frame.actors) for (const item of items) {
      const mesh=skinActor(a), copy=structuredClone(mesh), result=measureSkin(mesh,item)
      assert.deepEqual(mesh,copy)
      assert.ok(Number.isFinite(result.minDistance))
      assert.equal(result.minDistance===0,shot.type==='line')
      assert.doesNotMatch(JSON.stringify(result),/null/)
    }
    assert.deepEqual(items,before)
  }
})

test('rejects missing joints, bad topology and invalid radii',()=>{
  assert.throws(()=>skinActor({joints:{}}),/Pelvis/)
  assert.throws(()=>measureSkin(patch,cloth([[0,0,0],[1,2,3]])),/triangle/)
  assert.throws(()=>measureSkin(patch,rope([[0,0,0],[1,2,3]],-1)),/radius/)
  assert.throws(()=>glovePin({},'LeftHand',-1),/pin/)
})

test('external mount keeps both end caps and line outside skin without changing rest length',()=>{
  const shot=project.shots[1], original=settings(shot), edited=structuredClone(original)
  const {pins,radius}=edited.items[0]
  for (const pin of pins) pin.joint+='GlovePin'
  const a=createSystem(original),b=createSystem(edited)
  for (let i=0;i<=70;i++) {
    const frame=sample(shot,i)
    const first=a.step(frame).channels.cloth.items[0]
    for (const pin of pins) {
      const actor=frame.actors.find(v=>v.id===pin.actor)
      actor.joints[pin.joint]=glovePin(actor,pin.joint.replace('GlovePin',''),radius)
    }
    const second=b.step(frame).channels.cloth.items[0]
    near(first.metrics.restLength,second.metrics.restLength)
    if (![0,45,58,70].includes(i)) continue
    for (const actor of frame.actors) {
      const mesh=skinActor(actor),before=measureSkin(mesh,first),after=measureSkin(mesh,second)
      assert.ok(before.insideFaces>0)
      assert.equal(after.insideFaces,0)
      assert.equal(after.intersectingFaces,0)
      assert.ok(after.minDistance>0 && after.minDistance<=.000101)
    }
  }
})
