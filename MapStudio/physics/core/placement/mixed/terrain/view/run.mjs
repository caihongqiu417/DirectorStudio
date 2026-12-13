// Isolated CPU comparison. The actor and ground are never edited here.
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {Vector3} from 'three'
import {scene,createTake} from '../../../../../index.mjs'
import {matrix} from '../../../../../scene/space.mjs'

const review=process.env.ZAOJING_REVIEW??join(homedir(),'Documents/ZaojingReview')
const core=join(review,'CinePhysics-1213/core')
const root=join(core,'placement/mixed/terrain/view')
await mkdir(root,{recursive:true})
const input=process.argv[2],debug=!input
const out=await mkdtemp(join(root,debug?'pilot-':'run-'))
console.log(out)
const save=(name,v)=>writeFile(join(out,name+'.json'),JSON.stringify(v))
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const map=await scene.loadScene(join(review,'dock-shift01/dressed.zaojing'),{exchangePath:join(review,'engines/dock-v2/exchange')})
const terrain=map.bodies.find(b=>b.kind==='terrain'&&b.collision==='floor')
assert.ok(terrain?.geometry)
const mesh=map.meshes[terrain.geometry],m=matrix(terrain)
const bounds=[Infinity,Infinity,-Infinity,-Infinity]
const sources={}
for(const name of ['original','moved']){
  const seed=JSON.parse(await readFile(join(core,'placement/mixed/long-f5Cq7s',name+'.take.json'),'utf8'))
  assert.equal(seed.metadata.sceneBase,map.revision)
  let sample
  if(debug){
    const timeline=createTake(seed)
    const frames=[]
    try{
      for(let tick=0;tick<timeline.length;tick++){
        const j=timeline.at(tick).actors[0].joints
        frames.push({tick,before:j,after:j})
      }
    }finally{timeline.dispose()}
    sample={fps:seed.fps,frames}
  }else{
    const bytes=await readFile(join(input,name+'.json'))
    sources[name]=digest(bytes)
    sample=JSON.parse(bytes)
  }
  assert.equal(sample.fps,24)
  assert.equal(sample.frames.length,seed.frames.length)
  for(const [i,f] of sample.frames.entries()){
    assert.equal(f.tick,i)
    for(const j of [f.before,f.after]){
      for(const k of ['Pelvis','Head','LeftFoot','RightFoot','LeftToes','RightToes']){
        assert.ok(j[k]?.length===3&&j[k].every(Number.isFinite),k+' @'+i)
      }
      for(const [x,,z] of Object.values(j)){
        bounds[0]=Math.min(bounds[0],x)
        bounds[1]=Math.min(bounds[1],z)
        bounds[2]=Math.max(bounds[2],x)
        bounds[3]=Math.max(bounds[3],z)
      }
    }
  }
  await save(name,sample)
}
// Keep actual transformed GLB triangles. Include every face whose projected
// XZ bounds cross the camera window, even if no corner is inside.
const triangles=[]
for(const [pi,{positions,indices}] of mesh.primitives.entries()){
  const pts=[]
  for(let i=0;i<positions.length;i+=3)pts.push(new Vector3().fromArray(positions,i).applyMatrix4(m).toArray())
  for(let i=0;i<indices.length;i+=3){
    const [a,b,c]=[pts[indices[i]],pts[indices[i+1]],pts[indices[i+2]]]
    if(Math.min(a[0],b[0],c[0])>bounds[2]+1.5||Math.max(a[0],b[0],c[0])<bounds[0]-1.5||
       Math.min(a[2],b[2],c[2])>bounds[3]+1.9||Math.max(a[2],b[2],c[2])<bounds[1]-1.9)continue
    triangles.push({pi,face:i/3,points:[a,b,c]})
  }
}
await save('ground',{debug,sources,revision:map.revision,id:terrain.id,geometry:mesh.hash,triangles})
const env={...process.env,OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',MKL_NUM_THREADS:'1',
  PYTHONUTF8:'1',TEMP:out,TMP:out,PYTHONDONTWRITEBYTECODE:'1',CUDA_VISIBLE_DEVICES:'-1'}
execFileSync(process.env.PYTHON??'python',['-B',join(import.meta.dirname,'draw.py'),out],{stdio:'inherit',env})
