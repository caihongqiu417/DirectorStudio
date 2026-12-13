import type {Input, ScoreOptions} from './schema.js'

type Point=NonNullable<Input['point']>
export function worldAt(options:ScoreOptions,fps:number){
  const actors=options.actors??[]
  const tracks=new Map(options.tracks?.map(t=>[t.id,t.keys]))
  const byId=new Map(actors.map(a=>[a.id,a]))
  function at(id:number,frame:number):Point{
    const keys=tracks.get(id)
    if(keys){
      let lo=0,hi=keys.length
      while(lo<hi){
        const mid=(lo+hi)>>>1
        if(keys[mid].frame<=frame)lo=mid+1
        else hi=mid
      }
      const a=keys[lo-1],b=keys[lo]
      if(!a)return b.pos
      if(!b)return a.pos
      const u=(frame-a.frame)/(b.frame-a.frame)
      return {x:a.pos.x+(b.pos.x-a.pos.x)*u,y:a.pos.y+(b.pos.y-a.pos.y)*u,z:a.pos.z+(b.pos.z-a.pos.z)*u}
    }
    const {pos,velocity}=byId.get(id)!
    const t=frame/fps
    return velocity?{x:pos.x+t*velocity.x,y:pos.y+t*velocity.y,z:pos.z+t*velocity.z}:pos
  }
  return {actors,at}
}

/** 以脚底为采样点，外轮廓边界算入内。无绘图运行库依赖。 */
export function inOutline(points:[number,number][],x:number,z:number){
  let odd=false
  for(let i=0;i<points.length;i++){
    const [ax,az]=points[i],[bx,bz]=points[(i+1)%points.length]
    if(Math.abs((bx-ax)*(z-az)-(bz-az)*(x-ax))<1e-8&&(x-ax)*(x-bx)+(z-az)*(z-bz)<=1e-8)return true
    if((az>z)!==(bz>z)&&ax+(z-az)*(bx-ax)/(bz-az)>x)odd=!odd
  }
  return odd
}
