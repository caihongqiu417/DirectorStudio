import {add,check,dot} from '../../sdk/assembly-query.js'
import {clamp,dist,patternStations,type XZ} from '../../sdk/index.js'
import {unit} from './pitches.js'

// Split only an unsafe miter. The new connecting edge must leave enough
// room for both angled cuts on the inside face of a wall.
export function bevel(input:XZ[],closed:boolean,thickness:number){
  let count=0,depth=0
  const points:XZ[]=[],sources:number[]=[]
  for(const [i,p] of input.entries()){
    if(closed||i>0&&i<input.length-1){
      const a=input.at(i-1)!,b=input[(i+1)%input.length]
      const u=unit(p,a),v=unit(p,b)
      const halfAngle=Math.acos(clamp(dot(u,v),-1,1))/2
      if(halfAngle<=Math.PI/6+.00001){
        const minWidth=thickness*Math.tan(Math.PI/4-halfAngle/2)+.065
        const trim=minWidth/(2*Math.sin(halfAngle))
        check(trim<.36*Math.min(dist(a,p),dist(p,b)),'尖角两侧的墙太短，请拉开一点再画。')
        count++
        depth=Math.max(depth,trim*Math.cos(halfAngle))
        points.push(add(p,u,trim),add(p,v,trim))
        sources.push(-1,i)
        continue
      }
    }
    points.push(p);sources.push(i)
  }
  if(count){
    check(points.length<=128,'尖角太多，请减少转折。')
    if(closed)patternStations(points,true,3,'inward')
  }
  return {points,sources,count,depth,notice:count?count+' 处尖角改为短斜边，最多向内收 '+Math.ceil(depth*100)+' 厘米。':''}
}
