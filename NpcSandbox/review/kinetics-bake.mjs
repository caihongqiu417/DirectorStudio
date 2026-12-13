// From NpcSandbox: node review/kinetics-bake.mjs [--write]
// Only the offline baker uses DirectorStudio's existing CMU BVHs. Sample first,
// then simplify; runtime needs neither Three.js nor the source skeleton.
import {readFileSync,writeFileSync} from 'node:fs'
import {BVHLoader} from 'three/addons/loaders/BVHLoader.js'
import {AnimationMixer,Vector3} from 'three'

const folder=new URL('../../Assets/StreamingAssets/Examples/Motions/',import.meta.url)
const {moves}=JSON.parse(readFileSync(new URL('combat.json',folder)))
const source={sweep:['cmuCast',300,351],duck:['cmuDodge',190,241],cover:['cmuGuard',9,60]}

function simplify(rows){
  // Error bounds on the original 30 Hz samples, in leg lengths, radians and
  // unit-vector components. Keep the rhythmic extremes even in quiet holds.
  const first=rows[0],last=rows.at(-1)
  let worst=1,cut=0
  for(const [i,row] of rows.entries()){
    for(let k=1;k<row.length;k++){
      const t=(row[0]-first[0])/(last[0]-first[0])
      const error=Math.abs(row[k]-first[k]-(last[k]-first[k])*t)/(k===1?5:k<6?12:22)
      if(error>worst){worst=error;cut=i}
    }
  }
  return cut?[...simplify(rows.slice(0,cut+1)).slice(0,-1),...simplify(rows.slice(cut))]:[first,last]
}

let baked=''
for(const [name,[role,start,end]] of Object.entries(source)){
  const {motion}=moves.find(m=>m.role===role)
  const path=new URL(motion.asset.slice(4)+'.bvh',folder)
  const {skeleton,clip}=new BVHLoader().parse(readFileSync(path,'utf8'))
  const root=skeleton.bones[0],mixer=new AnimationMixer(root)
  mixer.clipAction(clip).play()
  const point=name=>skeleton.getBoneByName(name).getWorldPosition(new Vector3())
  const axis=(a,b)=>point(b).sub(point(a)).normalize()
  const leg=point('LeftUpLeg').distanceTo(point('LeftLeg'))+point('LeftLeg').distanceTo(point('LeftFoot'))
  const rows=[]
  for(let n=start;n<=end;n++){
    mixer.setTime(n/30)
    const h=axis('RightUpLeg','LeftUpLeg'),x=axis('RightArm','LeftArm').setY(0).normalize()
    const z=x.clone().cross(new Vector3(0,1,0)),lean=axis('Hips','Neck1')
    const data=[point('Hips').y/leg,Math.atan2(-h.z,h.x),Math.atan2(-x.z,x.x),lean.dot(x),lean.dot(z)]
    for(const p of ['Left','Right']){
      for(const [a,b] of [['Arm','ForeArm'],['ForeArm','Hand']]){
        const v=axis(p+a,p+b)
        data.push(v.dot(x),v.y,v.dot(z))
      }
    }
    rows.push([n,...data.map(v=>Math.round(v*1000))])
  }
  const reduced=simplify(rows)
  baked+='// '+motion.credit+'\nconst '+name+'=[\n  '+reduced.map(row=>JSON.stringify(row)).join(',\n  ')+'\n]\n'
}
if(process.argv.includes('--write')){
  const file=new URL('../sdk/kinetics.mjs',import.meta.url)
  const src=readFileSync(file,'utf8').replaceAll('\r\n','\n')
  const start=src.indexOf('// BEGIN CAPTURE\n'),end=src.indexOf('// END CAPTURE')
  if(start<0||end<start)throw Error('Missing capture markers')
  writeFileSync(file,src.slice(0,start)+'// BEGIN CAPTURE\n'+baked+src.slice(end))
}else process.stdout.write(baked)
