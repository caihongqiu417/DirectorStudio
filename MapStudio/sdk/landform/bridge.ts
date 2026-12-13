import { compile, deg, dist, horizontal, mid, v3, type Compiled, type Ground, type Obstacle,
  type Road, type World, type XYZ, type XZ } from '../index.js'

/** Metres. Bridge elevations are read from Ground.roadHeight. The same
 * cross sections describe the visible solids and the navigation volumes. */
export const bridgeSection=Object.freeze({
  panelPitch:.45,jointWidth:.025,beamDepth:.33,beamWidth:.18,
  postSpacing:1.85,postWidth:.16,postHeight:1.12,railWidth:.13,railHeight:.102,
  inset:.105,pierRadius:.32,pierTop:.21,pierFooting:.72,pierSpacing:5.55
})
type Member='beam'|'pier'|'post'|'rail'
export type BridgeObstacle=Obstacle&{bridgePart:Member}
export type BridgeFace={role:'deck'|Member,points:[XYZ,XYZ,XYZ],shade:number,uv:number[]}
export type BridgeStructure={
  faces:BridgeFace[],obstacles:BridgeObstacle[],clearWidth:number,
  panels:{left:XYZ,center:XYZ,right:XYZ,t:number}[]
}
export function bridgeExtent(width:number){
  const s=bridgeSection
  return width/2+Math.max(s.beamWidth/2,s.pierRadius-s.inset)
}

const structures=new WeakMap<Ground,WeakMap<Road,BridgeStructure>>()
export function bridgeStructure(ground:Ground,road:Road):BridgeStructure{
  if(road.route.use!=='bridge')throw Error('请选择一座桥。')
  let cached=structures.get(ground)
  if(!cached)structures.set(ground,cached=new WeakMap())
  const ready=cached.get(road)
  if(ready)return ready
  const s=bridgeSection,{curve,width}=road,length=curve.length,half=width/2
  if(length>5000)throw Error('单桥超过 5000 米，请拆成多段。')
  const faces:BridgeFace[]=[],obstacles:BridgeObstacle[]=[]
  const point=(t:number,side:number,y:number):XYZ=>v3(curve.at(t,side).point,y)
  const at=(t:number)=>ground.roadHeight(road,t)
  const up=(p:XYZ,h:number):XYZ=>[p[0],p[1]+h,p[2]]
  function triangle(role:BridgeFace['role'],a:XYZ,b:XYZ,c:XYZ,shade:number,uv:number[]){
    faces.push({role,points:[a,b,c],shade,uv})
  }
  function quad(role:BridgeFace['role'],a:XYZ,b:XYZ,c:XYZ,d:XYZ,shade:number,u=0,v=0,
    w=dist(horizontal(a),horizontal(d)),h=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])){
    triangle(role,a,b,c,shade,[u,v,u,v+h,u+w,v+h])
    triangle(role,a,c,d,shade,[u,v,u+w,v+h,u+w,v])
  }
  // The joint is a strip of the bearing surface, with shared boundaries.
  // No additional box protrudes through the foot plane. Include every arc
  // table knot so neither half of the deck cuts a chord through a bend.
  const count=Math.max(1,Math.ceil(length/s.panelPitch))
  const joint=Math.min(s.jointWidth/2/length,.25/count)
  const knots=curve.lengths.map(x=>x/length)
  for(let i=0;i<=count;i++)knots.push(Math.max(0,i/count-joint),Math.min(1,i/count+joint))
  knots.sort((a,b)=>a-b)
  const panels=knots.filter((t,i)=>!i||t-knots[i-1]>1e-10).map(t=>{
    const y=at(t)
    return {t,left:point(t,-half,y),center:point(t,0,y),right:point(t,half,y)}
  })
  for(let i=1;i<panels.length;i++){
    const a=panels[i-1],b=panels[i],u=(a.t+b.t)*count/2
    const tone=Math.abs(u-Math.round(u))<=joint*count?.52:1
    quad('deck',a.left,b.left,b.center,a.center,tone,0,length*a.t,half,length*(b.t-a.t))
    quad('deck',a.center,b.center,b.right,a.right,tone,half,length*a.t,half,length*(b.t-a.t))
  }
  // Vertical prisms use a horizontal normal, never a rotation between two
  // 3D vectors. Reversing a line cannot roll a beam or change its soffit.
  function timber(role:'beam'|'rail'|'post',a:XYZ,b:XYZ,w:number,h:number){
    const p=horizontal(a),q=horizontal(b),l=dist(p,q)
    if(l<1e-9)return
    const x=(q[1]-p[1])*w/(2*l),z=(p[0]-q[0])*w/(2*l)
    const edge=([u,y,v]:XYZ,k:number):XYZ=>[u+x*k,y,v+z*k]
    const rim=[edge(a,-1),edge(b,-1),edge(b,1),edge(a,1)]
    const top=rim.map(v=>up(v,h))
    quad(role,top[0],top[1],top[2],top[3],1)
    quad(role,rim[3],rim[2],rim[1],rim[0],.6)
    for(let i=0;i<4;i++){
      const j=(i+1)%4
      quad(role,rim[i],rim[j],top[j],top[i],.83,0,0,h)
    }
    obstacles.push({id:road.node.id,bridgePart:role,center:mid(p,q),half:[w/2,l/2],
      yaw:Math.atan2(q[0]-p[0],q[1]-p[1])/deg,round:false,low:Math.min(a[1],b[1]),high:Math.max(a[1],b[1])+h})
  }
  function pier(p:XYZ,yaw:number){
    const bottom=ground.height(horizontal(p))-s.pierFooting
    const base:XYZ=[p[0],Math.min(bottom,p[1]-s.beamDepth),p[2]]
    const corner=(v:XYZ,r:number,i:number):XYZ=>{
      const angle=i*Math.PI/4-yaw*deg
      return [v[0]+r*Math.cos(angle),v[1],v[2]+r*Math.sin(angle)]
    }
    for(let i=0;i<8;i++){
      const a=corner(base,s.pierRadius,i),b=corner(base,s.pierRadius,i+1)
      const u=corner(p,s.pierTop,i),v=corner(p,s.pierTop,i+1)
      quad('pier',b,a,u,v,.9,0,0,p[1]-base[1])
      triangle('pier',p,v,u,1,[0,0,1,0,0,1])
      triangle('pier',base,a,b,.7,[0,0,1,0,0,1])
    }
    obstacles.push({id:road.node.id,bridgePart:'pier',center:horizontal(p),round:true,yaw:0,
      half:[s.pierRadius,s.pierRadius],low:base[1],high:p[1]})
  }
  const posts=Math.ceil(length/s.postSpacing),spans=Math.ceil(length/s.pierSpacing)
  for(const sign of [-1,1]){
    const side=sign*(half-s.inset)
    for(let i=1;i<=count;i++){
      const t=(i-1)/count,u=i/count
      timber('beam',point(t,sign*half,at(t)-s.beamDepth),point(u,sign*half,at(u)-s.beamDepth),s.beamWidth,s.beamDepth)
    }
    // Distribute equal bays between end supports. Counting every third
    // post from the start made the foundations depend on drawing order.
    for(let i=0;i<=spans;i++){
      const t=i/spans
      pier(point(t,side,at(t)),curve.at(t).yaw)
    }
    if(!road.route.border)continue
    for(let i=0;i<=posts;i++){
      const t=i/posts,p=point(t,side,at(t)),{right}=curve.at(t)
      const end=(d:number):XYZ=>[p[0]-d*right[1],p[1],p[2]+d*right[0]]
      timber('post',end(-s.postWidth/2),end(s.postWidth/2),s.postWidth,s.postHeight)
      if(i===0)continue
      const u=(i-1)/posts
      for(const h of [.34,.97]){
        const dy=h-s.railHeight/2
        timber('rail',point(u,side,at(u)+dy),up(p,dy),s.railWidth,s.railHeight)
      }
    }
  }
  const clearWidth=width-2*Math.max(s.beamWidth/2,s.inset+s.pierTop,road.route.border?s.inset+s.postWidth/2:0)
  const result={faces,panels,obstacles,clearWidth}
  cached.set(road,result)
  return result
}

const compiled=new WeakMap<Compiled,Compiled>()
/** Keep the editor's stable object IDs. Each volume carries both its path
 * ID and the piece kind, like the multiple wall proxies of one building. */
export function compileLandform(input:World|Compiled):Compiled{
  const site='ground' in input?input:compile(input)
  const prior=compiled.get(site)
  if(prior)return prior
  const parts=site.ground.decks.filter(r=>r.route.use==='bridge').flatMap(r=>bridgeStructure(site.ground,r).obstacles)
  const result=parts.length?{...site,obstacles:site.obstacles.concat(parts)}:site
  compiled.set(site,result)
  compiled.set(result,result)
  return result
}
