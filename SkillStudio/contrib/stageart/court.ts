import * as T from 'three'
import {finish} from './stone.js'
const tau=Math.PI*2
/** Solid flagstones. Recess all joints, keeping the playing surface at y = 0. */
export function court() {
  const xyz:number[]=[],rgb:number[]=[],index:number[]=[]
  let seed=41
  const rand=()=>((seed=seed*16807%2147483647)/2147483647)
  const point=(a:number,r:number,y:number,c:T.Color,v:number)=>{
    rgb.push(c.r*v,c.g*v,c.b*v)
    return xyz.push(Math.cos(a)*r,y,Math.sin(a)*r)/3-1
  }
  let r=0
  for(const [outer,n,tint] of [
    [1.28,1,0x445964],[1.32,1,0x786448],[2.65,11,0x4c606f],[4.2,15,0x4a606d],
    [5.62,21,0x465e70],[5.65,1,0x8a7350],[5.85,24,0x374e60],[5.93,1,0x84684c],
    [7.15,29,0x435e6e],[8.87,34,0x39515e],[9,1,0x9b8964],[9.63,40,0x324459]
  ]) {
    const start=rand()
    for(let i=0;i<n;i++) {
      const a=start+tau*i/n,b=start+tau*(i+1)/n
      const c=new T.Color(tint).multiplyScalar(.92+.16*rand())
      const steps=Math.ceil(200/n),gap=n===1?0:.003/r
      const path=[[r,-.09,.3],[r,-.009,.49],[r+.008,0,1],[outer-.01,0,1],[outer,-.01,.54],[outer,-.09,.3]]
      for(let j=0;j<=steps;j++) {
        for(let k=0;k<path.length;k++) {
          const [radius,y,value]=path[k]
          const theta=T.MathUtils.lerp(a+gap,b-gap,j/steps)
          const p=point(theta,radius,y,c,value*(1+.07*Math.sin(theta*3+radius)))
          const q=p-path.length
          if(j&&k)index.push(q-1,p-1,p,q-1,p,q)
        }
      }
    }
    r=outer
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  g.setIndex(index)
  g.computeVertexNormals()
  const deck=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.82}))
  deck.name='青石'
  deck.receiveShadow=true
  finish(deck)
  deck.add(new T.Mesh(new T.CylinderGeometry(9.62,9.28,.82,144),new T.MeshStandardMaterial({color:0x324354})))
  deck.children[0].position.y=-.439
  return deck
}
