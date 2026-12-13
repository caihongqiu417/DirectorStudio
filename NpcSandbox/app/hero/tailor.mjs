import * as T from 'three'

// New folded collars use the actor’s bind coordinates, in metres. The upper
// roll follows part of the neck turn and the lower edge stays on the tunic.
export function collar(face,scholar) {
  const {bones}=face.skeleton
  const chest=bones.findIndex(b=>b.name==='spine01')
  const neck=bones.findIndex(b=>b.name==='neck01')
  const pos=[],idx=[],color=[],joint=[],weight=[]
  const warp=scholar?0x482333:0x1c1a20
  const top=scholar?1.295:1.419
  const width=scholar?.063:.077
  const height=scholar?.070:.073
  // Cross section of piping, turned cloth and three plaited gold threads.
  const rows=[
    [-.20,.89,warp],[-.05,.98,warp],[.02,1,0x271523],
    [.045,.99,0xffdc8c],[.055,.965,0xd1964a],[.055,.949,0xc08b40],
    [.054,.934,warp],[.082,.84,warp],[.096,.817,0xecad59],
    [.10,.795,0xffe092],[.10,.776,warp],[.09,.72,warp],
    [.11,.64,warp],[.15,.56,warp],[.135,.48,warp],[.14,.36,warp],
    [.17,.30,0x15121a],[.18,.26,0xdea354],[.19,.23,0x915531],
    [.17,.22,warp],[.145,.15,warp],[.068,0,warp],[-.28,-.04,0x151218]
  ]
  const n=96
  for(let j=0;j<rows.length;j++){
    const [r,f,c]=rows[j]
    const col=new T.Color(c)
    for(let i=0;i<n;i++){
      const a=2*Math.PI*i/n
      const u=Math.sin(a),v=Math.cos(a)
      const fold=.0024*Math.sin(3*a+f*4)+.001*Math.sin(11*a+f*2)
      const l=(width*(1+r)+fold)
      // The short tunic dips along the shoulder seam, immediately outside
      // the upright collar. Let the bottom fold fan over the seam at the sides.
      const flare=scholar?.020*u*u*(1-T.MathUtils.smoothstep(f,.19,.48)):0
      const x=(l+flare)*u
      const y=top-height*(1-f)-(.025+.013*(1-f))*v+.008*u
      const z=(scholar?.019:.012)+l*v+.023*(1-f)*Math.max(v,0)
      pos.push(x,y,z)
      const mix=.26*Math.max(0,f)
      joint.push(chest,neck,0,0)
      weight.push(1-mix,mix,0,0)
      const b=.94+.058*Math.cos(4*a+f*8)
      color.push(col.r*b,col.g*b,col.b*b)
      if(j){
        const lo=(j-1)*n+i,hi=(j-1)*n+(i+1)%n
        idx.push(lo,lo+n,hi,hi,lo+n,hi+n)
      }
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(color,3))
  geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(joint,4))
  geo.setAttribute('skinWeight',new T.Float32BufferAttribute(weight,4))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.6,metalness:.16,side:T.DoubleSide})
  const roll=new T.SkinnedMesh(geo,mat)
  roll.name='ThreadedCollar'
  roll.bind(face.skeleton,face.bindMatrix)
  face.parent.add(roll)
}
