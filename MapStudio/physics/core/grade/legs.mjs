import {Vector3,Quaternion} from 'three'
const point=(...xyz)=>new Vector3(...xyz)

// Original world rotations cannot be reused unchanged when a shin bends.
// Transfer the swing of each changed segment while retaining its twist.
export function rotatedLegs(src,next){
  const rotations={...src.rotations}
  const direction=(j,a,b)=>point(...j[b]).sub(point(...j[a])).normalize()
  for(const s of ['Left','Right'])for(const [p,q] of [['Thigh','Shin'],['Shin','Foot'],['Foot','Toes']]){
    const a=s+p,b=s+q
    if(!rotations[a])continue
    const turn=new Quaternion().setFromUnitVectors(direction(src.joints,a,b),direction(next,a,b))
    rotations[a]=turn.multiply(new Quaternion(...rotations[a])).normalize().toArray()
  }
  return rotations
}
