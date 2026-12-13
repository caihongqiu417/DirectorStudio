import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { width, height, fps, recording } from '../tools/eden.mjs'

function track(){
  return {fps:30,trajectory:Array.from({length:930},(_,i)=>({
    time:i/30,
    view:{eye:[3,i/30,4],target:[3,2+i/30,0],fov:60,aspect:16/9}
  }))}
}
const recipe={id:'take-01',staticPrompt:'A "white", winding road.',seconds:30}
test('30 fps source follows timestamps at 24 fps and keeps full latent chunks',()=>{
  const r=recording(track(),recipe)
  assert.equal(r.frames.length,717)
  assert.equal(((r.frames.length-1)/4+1)/3,60)
  assert.equal(r.prompts.durationMs,29875)
  for(const [i,{view,time}] of r.frames.entries()){
    assert.ok(Math.abs(i/fps-time)<1e-10)
    assert.ok(Math.abs(view.eye[1]-time)<1e-10)
    assert.ok(Math.abs(view.target[1]-2-time)<1e-10)
    assert.equal(view.aspect,width/height)
    assert.ok(Math.abs(Math.tan(view.fov*Math.PI/360)*view.aspect-Math.tan(Math.PI/6)*16/9)<1e-10)
  }
  assert.equal(r.manifest,'id,prompt,proxy_video,first_frame\ntake-01,"A ""white"", winding road.",take-01/recording.mp4,take-01/cover.png\n')
})
test('offset, wider source and single complete chunk',()=>{
  const tour=track()
  for(const {view} of tour.trajectory)view.aspect=2
  const {frames,prompts}=recording(tour,{...recipe,start:30.625,seconds:.375})
  assert.equal(frames.length,9)
  assert.equal(prompts.durationMs,375)
  assert.equal(frames[0].time,30.625)
  assert.ok(Math.abs(frames.at(-1).view.fov-60)<1e-9)
})
test('reject ambiguous paths, malformed CSV input and invalid ranges',()=>{
  for(const id of ['../take','/tmp','http://a','CON','FrAmes','', 'a,b']){
    assert.throws(()=>recording(track(),{...recipe,id}),/Invalid recording id/)
  }
  for(const staticPrompt of ['','\n','x\rabc','x\0y',{}]){
    assert.throws(()=>recording(track(),{...recipe,staticPrompt}),/staticPrompt/)
  }
  assert.throws(()=>recording(track(),{...recipe,start:1.1}),/exceeds track/)
  assert.throws(()=>recording(track(),{...recipe,seconds:.374}),/latent chunk/)
})
test('only ordered single-line events within the encoded clip are allowed',()=>{
  const a={startMs:0,endMs:375,text:'Cross a bridge.'}
  const b={startMs:375,endMs:29875,text:'Pause.'}
  const events=dynamicPrompts=>recording(track(),{...recipe,dynamicPrompts})
  assert.deepEqual(events([a,b]).prompts.dynamicPrompts,[a,b])
  for(const broken of [{...b,startMs:374},{...b,endMs:29876},{...b,text:'\r'},{...b,startMs:375.5}]){
    assert.throws(()=>events([a,broken]),/Event/)
  }
})
test('reject repeated timestamps, invalid projections and zero view direction',()=>{
  const t=track()
  t.trajectory[1].time=0
  assert.throws(()=>recording(t,recipe),/Timestamps/)
  for(const patch of [{fov:'60'},{ortho:true},{eye:[1,2]},{aspect:0},{target:[3,0,4]}]){
    const s=track()
    Object.assign(s.trajectory[0].view,patch)
    assert.throws(()=>recording(s,recipe),/camera/)
  }
})
