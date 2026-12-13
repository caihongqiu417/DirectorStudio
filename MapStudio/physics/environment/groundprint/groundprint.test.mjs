import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {createGroundprint} from './index.mjs'
import {createGroundprintView} from '../../../../StudioKit/groundprint-view.js'

const surface=(material='snow')=>(x,z)=>({height:.05*x-.02*z,material,water:null})
const foot=(x=0,z=0)=>({x,y:.05*x-.02*z,z})
const walking=(p,more={})=>({actors:[{id:'a',...p,feet:[p],...more}]})
const hit=(more={})=>({hits:[{id:0,x:0,y:0,z:0,strength:1,radius:.55,...more}]})
const epsilon=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,a+' != '+b)
test('material response, wet soil, real raised rims, protected surfaces and custom rules',()=>{
  const widths=[]
  for(const material of ['snow','mud','sand','soil']){
    const sim=createGroundprint({surface:surface(material)})
    sim.step(.02,walking(foot()))
    assert.ok(sim.sample(.079,.05).offset>0)
    assert.ok(sim.sample(0,.05).offset<0)
    assert.equal(sim.sample(.5,.5).offset,0)
    widths.push(-sim.sample(0,.05).offset)
  }
  assert.ok(widths.every((n,i)=>!i||n<widths[i-1]))
  const sim=createGroundprint({surface:surface('soil')})
  sim.step(.02,{...walking(foot()),weather:{rain:1}})
  assert.ok(-sim.sample(0,.05).offset>widths.at(-1))
  const custom=createGroundprint({surface:surface('peat'),materials:{peat:{depth:.04}}})
  custom.step(.05,hit());assert.ok(custom.sample(0,0).offset<0)
  for(const s of [{material:'stone'},{material:'wood'},{water:.05},{water:{depth:.2}},{water:true},{normal:{y:.05}}]){
    const blocked=createGroundprint({surface:()=>({height:0,material:'snow',...s})})
    blocked.step(.01,{...walking(foot()),...hit()});assert.equal(blocked.marks.length,0)
  }
})
test('contact, no repeated stamping while planted, no connection across gaps, drag on support',()=>{
  const s=createGroundprint({surface:surface()})
  s.step(.03,walking(foot(),{grounded:false}))
  s.step(.03,walking(foot(),{feet:[{...foot(),y:.19}]}))
  assert.equal(s.marks.length,0)
  for(let i=0;i<45;i++)s.step(1/30,walking(foot()))
  assert.equal(s.marks.length,1)
  s.step(.05,walking(foot(.28)))
  assert.equal(s.marks.at(-1).kind,'drag')
  assert.ok(s.sample(.19,0).offset<0)
  s.step(.05,walking(foot(.45),{grounded:false}))
  s.step(.05,walking(foot(.63)))
  assert.equal(s.sample(.45,0).offset,0)
  s.step(.02,walking(foot(-8)))
  assert.equal(s.sample(-3,0).offset,0)
})
test('yaw, speed, fallback cadence and signed terrain offset are rate independent',()=>{
  const simulate=fps=>{
    const s=createGroundprint({surface:surface()})
    for(let i=0;i<=3*fps;i++)s.step(1/fps,walking(foot(2*i/fps),{feet:[],yaw:Math.PI/2,vx:2}))
    assert.ok(s.marks.length>=9)
    assert.ok(s.marks.every((m,i)=>i===0||m.z*s.marks[i-1].z<0))
    assert.ok(s.sample(.1,.102).offset<0)
    assert.equal(s.sample(0,.22).offset,0)
    return s.marks.map(m=>m.x)
  }
  const a=simulate(24),b=simulate(120)
  assert.equal(a.length,b.length)
  a.forEach((x,i)=>epsilon(x,b[i]))
  const s=createGroundprint({surface:surface()})
  s.step(.01,walking(foot()));s.step(.01,walking(foot(1),{vx:6}))
  assert.ok(s.marks[1].depth>s.marks[0].depth)
})
test('impulse reach, overlap saturation, decay under precipitation, budget and reset',()=>{
  const s=createGroundprint({surface:surface(),maxMarks:3})
  s.step(.01,hit({y:1}));s.step(.01,hit({strength:0}))
  assert.equal(s.marks.length,0)
  s.step(.01,hit())
  const first=s.sample(0,0).offset
  assert.ok(first<0&&s.sample(.45,0).offset>0)
  for(let i=0;i<6;i++)s.step(.01,hit())
  assert.equal(s.marks.length,3)
  epsilon(s.sample(0,0).offset,first)
  s.step(4)
  assert.ok(s.sample(0,0).offset>first)
  s.step(6,{weather:{snow:1}})
  assert.equal(s.marks.length,0)
  s.step(.01,hit());s.reset();assert.equal(s.sample(0,0).offset,0)
  assert.throws(()=>s.step(-1))
})
function stage(width=4,n=10){
  const scene=new THREE.Scene()
  const geo=new THREE.PlaneGeometry(width,width,n,n).rotateX(-Math.PI/2)
  const p=geo.attributes.position
  const colors=new Float32Array(p.count*3).fill(.8)
  for(let i=0;i<p.count;i++)p.setY(i,foot(p.getX(i),p.getZ(i)).y)
  geo.computeVertexNormals()
  geo.setAttribute('color',new THREE.BufferAttribute(colors,3))
  const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({vertexColors:true}))
  mesh.userData.terrain=true;scene.add(mesh)
  return {scene,THREE,mesh,surface:surface()}
}
const yAt=(stage,x,z)=>new THREE.Raycaster(new THREE.Vector3(x,3,z),new THREE.Vector3(0,-1,0))
  .intersectObjects(stage.scene.children)[0]?.point.y
test('real triangles over the original slope, no ground cover or cracks, shared cache fully restored',()=>{
  for(const [width,n] of [[4,10],[60,5],[12,80]]){
    const st=stage(width,n),geo=st.mesh.geometry,start=geo.index.array.slice()
    const view=createGroundprintView(st,{createGroundprint})
    view.step(.01,hit());view.draw()
    assert.notEqual(st.mesh.geometry,geo)
    assert.deepEqual(start,geo.index.array)
    const centre=view.simulation.sample(.01,.02)
    epsilon(yAt(st,.01,.02),centre.height,.002)
    assert.ok(yAt(st,.445,.02)>foot(.445,.02).y)
    for(let i=0;i<80;i++){
      const x=-1.9+i*.048,z=.033
      epsilon(yAt(st,x,z),view.simulation.sample(x,z).height,.003)
    }
    view.step(45,{});view.draw()
    assert.equal(st.mesh.geometry,geo)
    view.step(.03,walking(foot()));view.draw();view.reset()
    assert.equal(st.mesh.geometry,geo)
    assert.equal(st.scene.children.length,1)
    view.step(.03,hit());view.draw();view.dispose();view.dispose()
    assert.equal(st.mesh.geometry,geo)
    assert.deepEqual(start,geo.index.array)
    assert.equal(st.scene.children.length,1)
  }
})
test('surface-only adapter creates bounded 3D banks and removes all owned objects',()=>{
  const st=stage()
  st.mesh.userData.terrain=false
  const geo=st.mesh.geometry
  const view=createGroundprintView(st,{createGroundprint})
  view.step(.02,walking(foot()));view.draw()
  assert.equal(st.mesh.geometry,geo)
  assert.ok(yAt(st,.079,.05)>foot(.079,.05).y)
  view.dispose();assert.equal(st.scene.children.length,1)
})
test('live changes apply only after validation and can independently disable actor and impact response',()=>{
  const s=createGroundprint({surface:surface(),rules:{footsteps:0}})
  s.step(.01,{...walking(foot()),...hit()})
  assert.deepEqual(s.marks.map(m=>m.kind),['hit'])
  assert.throws(()=>s.setRules({contact:-1}))
  assert.equal(s.marks.length,1)
  s.setRules({footsteps:1,impacts:0})
  s.step(.01,{...walking(foot()),...hit()})
  assert.deepEqual(s.marks.map(m=>m.kind),['foot'])
  s.setRules({materials:{snow:false}})
  s.step(.01,walking(foot()))
  assert.equal(s.marks.length,0)
})
