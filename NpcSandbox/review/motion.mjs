// Bake shoulder-frame direction vectors, not the source skeleton, dimensions or root path.
// Rebuild from DirectorStudio's existing CMU pair with "node review/motion.mjs".
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {BVHLoader} from 'three/addons/loaders/BVHLoader.js'
import {AnimationMixer, Vector3} from 'three'
const dir='../Assets/StreamingAssets/Examples/Motions/'
const pair=JSON.parse(readFileSync(dir+'paired.json')).takes[0]
const clips=[]
for(const key of ['a','b']){
  const {skeleton,clip}=new BVHLoader().parse(readFileSync(dir+pair[key].asset.slice(4)+'.bvh','utf8'))
  const root=skeleton.bones[0],mixer=new AnimationMixer(root)
  mixer.clipAction(clip).play()
  const point=name=>skeleton.getBoneByName(name).getWorldPosition(new Vector3())
  const delta=(a,b)=>point(b).sub(point(a)).normalize()
  const data=[]
  for(let n=0;n<Math.floor(clip.duration*30);n++){
    mixer.setTime(n/30)
    root.updateMatrixWorld(true)
    const up=new Vector3(0,1,0),x=delta('RightArm','LeftArm').setY(0).normalize()
    const z=x.clone().cross(up)
    const row=[]
    for(const p of ['Left','Right']){
      for(const [a,b] of [['Arm','ForeArm'],['ForeArm','Hand'],['Hand','HandIndex1']]){
        const v=delta(p+a,p+b)
        row.push(v.dot(x),v.y,v.dot(z))
      }
    }
    const lean=delta('Spine','Neck1')
    row.push(lean.dot(x),lean.dot(z),Math.atan2(-x.z,x.x))
    data.push(row.map(v=>Math.round(v*10000)/10000))
  }
  if(process.argv.includes('--stats')){
    console.log(key,clip.duration)
    for(let n=0;n<data.length;n+=15){
      const r=data[n]
      console.log(n, [0,1,2,3,4,5,9,10,11,12,13,14,18,19,20].map(j=>Math.round(r[j]*100)).join(' '))
    }
  }
  clips.push(data)
}
mkdirSync('app/humans',{recursive:true})
writeFileSync('app/humans/conversation.json',JSON.stringify({fps:30,sources:[pair.a.credit,pair.b.credit],clips}))
