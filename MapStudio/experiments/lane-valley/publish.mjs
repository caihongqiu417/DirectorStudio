// A local, offline report. The overlay is a projection of the measured
// journey, not an artist's substitute for the unmodified viewport pictures.
import { readFileSync,writeFileSync,existsSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync,strFromU8 } from 'fflate'
import { PerspectiveCamera,Vector3 } from 'three'
import { readWorld,buildNavigation } from '../../sdk/index.ts'
import { compileLandform } from '../../sdk/landform/bridge.ts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
const root=process.env.LANE_OUT
const bytes=name=>readFileSync(join(root,name))
const json=name=>JSON.parse(bytes(name+'.json'))
const unpack=file=>readWorld(JSON.parse(strFromU8(unzipSync(bytes(file+'.zaojing'))['world.json'])))
const roads=json('roads'),field=json('field'),fine=json('fine'),play=json('play')
for(const [s,count] of [[roads,18],[field,4],[fine,4]]){
  assert.deepEqual(s.problems,[])
  assert.equal(s.records.length,count)
}
const rows=[.78,1,1.24].map(scale=>{
  const vals=roads.records.filter(r=>r.name==='scene'&&r.scale===scale).map(r=>r.forward.length)
  return '<tr><td>'+Math.round(scale*100)+'%</td>'+vals.map(m=>'<td>'+m.toFixed(2)+'</td>').join('')+'</tr>'
}).join('')
const routes={}
for(const phase of ['open','closed']){
  const {rules,forward,swapped}=roads.records.find(r=>r.scale===1&&r.phase===phase&&r.name==='scene')
  const w=unpack(phase==='open'?'scene':'scene-closed'),nav=json('scene-nav')
  const {eye,target,fov,aspect}=w.cameras[0].view
  const camera=new PerspectiveCamera(fov,aspect,.07,3000)
  camera.position.fromArray(eye);camera.lookAt(...target);camera.updateMatrixWorld()
  const graph=buildNavigation(compileLandform(w),nav,rules)
  function project(p){
    const v=new Vector3(...p).project(camera)
    return [Math.round(960*(1+v.x)),Math.round(540*(1-v.y))]
  }
  function get({from,to,length}){
    const j=graph.route(from,to)
    assert.ok(Math.abs(j.length-length)<.00001)
    return {length,pts:j.points.filter((_,i,a)=>i%3===0||i===a.length-1).map(project)}
  }
  const resources=nav.markers.filter(m=>m.tags.includes('补给')).map(m=>project(graph.vertices[graph.markers.get(m.id)]))
  routes[phase]={forward:get(forward),swapped:get(swapped),resources}
}
for(const name of ['scene','yard']){
  const orig=unpack(name)
  assert.deepEqual(orig,unpack(name+'-saved'))
  assert.deepEqual(orig,unpack(name+'-restored'))
  assert.equal(json(name+'-ui').events.at(-1).rev,'2')
}
// Historical captures exist in the original review folder only.
const template=readFileSync(new URL('./index.html',import.meta.url),'utf8')
  .replace(/<details>.*?<\/details>/g,s=>/src="(first|yard-prior)\//.test(s)&&
    !existsSync(join(root,s.match(/src="([^"]+)"/)[1]))?'':s)
const html=template.replace('{{rows}}',rows).replace('{{seconds}}',Math.round(play.path.at(-1).elapsedMs/1000)).replace('{{routes}}',JSON.stringify(routes))
const refs=[...html.matchAll(/(?:src|href|poster|data-file)="([^"]+)"/g)].map(([tag,url])=>tag.startsWith('data-file')?url+'.jpg':url).filter(v=>!v.startsWith('#'))
for(const f of refs)assert.ok(existsSync(join(root,f)),f)
assert.ok(!html.includes('{{'))
writeFileSync(join(root,'index.html'),html)
const files=[...new Set([...refs,'index.html','yard-nav.json','scene-saved.zaojing','yard-saved.zaojing'])]
const digest=b=>createHash('sha256').update(b).digest('hex')
const hashes=Object.fromEntries(files.map(f=>[f,digest(bytes(f))]))
writeFileSync(join(root,'sha256.json'),JSON.stringify(hashes,null,2))
console.log('verified',files.length,'files')
