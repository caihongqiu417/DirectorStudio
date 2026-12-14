import {add,sub,mul,dot,unit,len} from '../../../actors/math.mjs'
const check=(v,msg)=>{if(!v)throw Error(msg)}

// Exact volume of the union of collinear spheres by integration of the
// maximum squared cross-section. Difference of any two arcs is linear.
export function soleVolume(shapes){
  check(shapes.length>=2,'需要一列脚掌球')
  const a=shapes[0].offset,axis=unit(sub(shapes.at(-1).offset,a))
  const breaks=[],arcs=[]
  for(const {type,offset,radius:r} of shapes){
    const delta=sub(offset,a),c=dot(delta,axis)
    check(type==='sphere'&&r>0&&Number.isFinite(r)&&len(sub(delta,mul(axis,c)))<1e-8&&
      (!arcs.length||c>arcs.at(-1).c&&c-arcs.at(-1).c<r+arcs.at(-1).r),'鞋底须由轴向连续、相互重叠的球构成')
    for(const b of arcs)breaks.push((b.r**2-b.c**2-r*r+c*c)/(2*(c-b.c)))
    breaks.push(c-r,c+r)
    arcs.push({c,r})
  }
  breaks.sort((a,b)=>a-b)
  let volume=0
  for(let i=1;i<breaks.length;i++){
    const lo=breaks[i-1],hi=breaks[i],mid=(lo+hi)/2
    const height=b=>b.r*b.r-(mid-b.c)**2
    const best=arcs.reduce((m,b)=>height(m)>height(b)?m:b)
    if(height(best)<=0)continue
    volume+=Math.PI*(best.r**2*(hi-lo)-((hi-best.c)**3-(lo-best.c)**3)/3)
  }
  return volume
}

export function extendToe(shoe,mm){
  const list=shoe.shapes,tip=list.at(-1)
  const before=soleVolume(list)
  check(Number.isFinite(mm)&&mm>=0&&mm<=tip.radius*1000/32&&len(list[0].offset)<1e-9,
    '只允许从脚跟原点向趾端小幅外扩，最多脚尖半径的 1/32')
  const original=tip.offset
  tip.offset=add(original,mul(unit(original),mm/1000))
  const after=soleVolume(list)
  check(after>=before-1e-12&&after<=before*1.005,'脚掌并集体积变化过大')
  return {joint:shoe.joint,mm,original,updated:tip.offset,before,after}
}
