import { doorPoint, inside, v3,
  type Compiled, type Road, type XZ } from '../index.js'
import { boundary, touches, type Boundary } from '../corridor.js'
import { Blocked, type Earthwork, type Rules } from './types.js'

import {corridor,reach} from './corridor.js'

function intersect(r:Road,b:Boundary,margin:number){
  const work={edges:0},p=r.curve.points
  for(let i=1;i<p.length;i++)if(touches(p[i-1],p[i],b,margin,work))return p[i-1]
}
function confined(r:Road,area:XZ[]){
  const margin=reach(r)
  return !inside(r.curve.points[0],area)?r.curve.points[0]:
    intersect(r,boundary(area),margin-1e-7)
}
export function checkScope(site:Compiled,road:Road,area:XZ[],c:Rules,original?:Road){
  const {ground}=site
  const influence=original?[road,original]:[road]
  for(const r of influence){
    const {width,route}=r
    const policy={width,graded:route.gradeLimit!==undefined,border:route.border,bridge:route.use==='bridge'}
    if(r===road||policy.graded)corridor(site,c,area,policy).require(r.curve.points)
    else{
      // Removing ungraded pavement does not disturb its substrate. Restoring
      // a graded bed above still has to respect protected ground and water.
      const bad=confined(r,area)
      if(bad)throw new Blocked('scope','还原原路基也需要空间，请把原路肩圈入。',v3(bad,ground.height(bad)),r.node.id)
      for(const mask of c.avoid)if(inside(r.curve.points[0],mask)||intersect(r,boundary(mask),reach(r)))
        throw new Blocked('protected','还原原路基会进入禁入区。')
    }
  }
  for(const r of ground.decks){
    if(r.node.id===road.node.id||r.route.gradeLimit===undefined)continue
    if(influence.some(x=>intersect(x,boundary(r.curve.points,reach(r),false),reach(x)+1))){
      const p=confined(r,area)
      if(p)throw new Blocked('neighbor','相邻整平路「'+r.node.name+'」可能把变化传到圈外，请连同它圈入或远离其路肩。',
        v3(p,ground.height(p)),r.node.id)
    }
  }
}

/** Compare compiled instances as well as document nodes. An ungraded road
 * can evict a locked scatter instance without changing the scatter record. */
export function fixedObjects(before:Compiled,after:Compiled,id:string){
  const locks=new Set(before.world.nodes.filter(n=>n.locked).map(n=>n.id))
  // Wall and rail nodes keep their authored transform when the terrain
  // changes. Their actual footings follow the new ground nevertheless.
  for(const road of before.ground.roads.values()){
    if(!locks.has(road.node.id)||!road.node.visible||road.node.snap!=='surface'||
      !['wall','rail','fence'].includes(road.route.use))continue
    const n=Math.ceil(road.curve.length/.25)
    for(let i=0;i<=n;i++)for(const side of [0,-road.width/2,road.width/2]){
      const p=road.curve.at(i/n,side).point,y=before.ground.height(p)
      if(Math.abs(after.ground.height(p)-y)>1e-6)
        throw new Blocked('fixed','路肩会移动「'+road.node.name+'」的基础。',v3(p,y),road.node.id)
    }
  }
  for(const a of [before,after]){
    const b=a===before?after:before
    for(const n of a.objects){
      if(n.id===id||!locks.has(n.sourceId)&&n.body.kind!=='building')continue
      const other=b.byId.get(n.id)
      if(!other||JSON.stringify([n.position,n.rotation])!==JSON.stringify([other.position,other.rotation]))
        throw new Blocked('fixed','改线会移动或遮掉「'+n.name+'」，请避开其支撑范围。',n.position,n.id)
      if(a===after||n.body.kind!=='building'||n.body.entry==='closed')continue
      for(const side of ['front','back'] as const){
        if(side==='back'&&n.body.entry!=='through')continue
        const p=doorPoint(n,side)
        if(Math.abs(a.ground.height(p)-b.ground.height(p))>1e-6)
          throw new Blocked('door','「'+n.name+'」门口地面会变化。',v3(p,a.ground.height(p)),n.id)
      }
    }
  }
}

/** Integrate signed changes over a union of grid cells, counting a hairpin,
 * its shoulder and a removed roadbed only once. Sampled quantities in SI. */
export function earthwork(a:Compiled,b:Compiled,road:Road,original?:Road):Earthwork{
  const changed=[road,...(original?[original]:[])]
  const paths=changed.concat(a.ground.decks.filter(r=>r.route.gradeLimit!==undefined&&r.node.id!==road.node.id&&
    changed.some(x=>intersect(x,boundary(r.curve.points,reach(r),false),reach(x)+1))))
    .filter(r=>r.route.gradeLimit!==undefined)
  const pitchM=Math.min(.4,road.width/4)
  const out:Earthwork={pitchM,cutM:0,fillM:0,cutM3:0,fillM3:0,areaM2:0,bounds:null}
  const seen=new Set<number>()
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
  for(const r of paths){
    const buffer=reach(r)
    const n=Math.ceil(r.curve.length/buffer)
    const radius=Math.ceil(buffer*1.5/pitchM)+1
    if(radius>350)throw new Blocked('budget','道路过宽，请分区缩小测量范围。')
    for(let k=0;k<=n;k++){
      const [x,z]=r.curve.at(k/n).point
      const u=Math.floor(x/pitchM),v=Math.floor(z/pitchM)
      for(let i=u-radius;i<=u+radius;i++)for(let j=v-radius;j<=v+radius;j++){
        const key=i*2**24+j
        if(seen.has(key))continue
        seen.add(key)
        if(seen.size>400000)throw new Blocked('budget','挖填测量超过 40 万格，请分段绘制。')
        const p:XZ=[(i+.5)*pitchM,(j+.5)*pitchM]
        if(!paths.some(t=>t.curve.nearest(p).distance<=reach(t)))continue
        const d=b.ground.height(p)-a.ground.height(p)
        if(Math.abs(d)<1e-6)continue
        out.cutM=Math.max(out.cutM,-d)
        out.fillM=Math.max(out.fillM,d)
        out.cutM3+=Math.max(0,-d)*pitchM**2
        out.fillM3+=Math.max(0,d)*pitchM**2
        if(Math.abs(d)<.001)continue
        out.areaM2+=pitchM**2
        left=Math.min(left,i);right=Math.max(right,i+1)
        top=Math.min(top,j);bottom=Math.max(bottom,j+1)
      }
    }
  }
  if(out.areaM2)out.bounds=[[left*pitchM,top*pitchM],[right*pitchM,bottom*pitchM]]
  return out
}
