// Authored example. Keep the previous street as the input to the camera and
// navigation comparison. Every piece here remains a normal editable World node.
import {readFile} from 'node:fs/promises'
import {Session,blank,compile} from '../../sdk/index.ts'
import {planFrontages} from '../../sdk/playability/frontages.ts'
import {landscape} from './landscape.mjs'

export async function district(){
  const street=JSON.parse(await readFile(new URL('./player-example.json',import.meta.url),'utf8'))
  const ops=landscape(street.ops)
  const node=id=>ops.find(o=>o.node?.id===id).node
  const place=(id,x,z,yaw)=>Object.assign(node(id),{position:[x,0,z],rotation:[0,yaw,0]})
  const insert=(id,name,body,position=[0,0,0],angle=0)=>{
    ops.push({op:'insert',node:{id,name,body,position,rotation:[0,angle,0]}})
  }
  const session=new Session(blank())
  const preview=()=>{
    const draft=session.propose(ops)
    try{return compile(draft.world)}finally{session.discard(draft.id)}
  }
  const main=node('paving')
  main.body.width=4.45
  main.body.border=false
  main.body.points=[[-21,3.2],[-13,1],[-7,0],[7,0],[14,-.8],[20,-3]]
  place('shed',-14.5,-5.2,14)
  place('store',2.7,-7.45,17)
  place('hall',11.65,-6.55,-11)
  place('lane-house',3.45,-16.3,4)
  place('flowers',-.62,-4.2,23)
  place('bench',-16.3,-2.4,3)
  place('sign',-6.47,-2.58,-14)
  place('barrel',1.18,-3.43,38)
  place('basket',1.94,-3.35,-18)
  place('jars',1.68,-3.94,-5)
  place('bag',1.45,-2.97,-23)
  place('doorplant',-3.16,-3.48,-6)
  place('oak2',-1.13,-6.7,51)
  for(const id of ['flowers','shrub','fern','doorplant'])node(id).body.solid=false

  // Explicit junctions at surveyed centreline stations. The two side lanes
  // make the rear storefront reachable from either end of the blocked street.
  const streetCurve=preview().ground.roads.get(main.id).curve
  const along=x=>streetCurve.at(streetCurve.nearest([x,0]).t).point
  const west=[-9.75,-11.52],east=[7.75,-11.85]
  const lane=(id,name,width,points)=>insert(id,name,{
    kind:'path',use:'road',width,surface:'paving',border:false,points,curve:.22,
  })
  lane('west-lane','仓房巷',2.05,[along(-9.87),[-9.93,-4.4],[-10.35,-9.8],west])
  lane('back-lane','山脚后街',2.1,[west,[-4.3,-12.35],[.6,-11.76],east])
  lane('east-lane','石阶巷',2.26,[east,[7.63,-9.1],[7.5,-4.35],along(7.6)])

  // A low stone edge and planted bank define the near side. Leave breaks
  // opposite each junction so the path continues naturally out of the lane.
  // A wall spline means full-height masonry to the shared renderer. Use
  // measured, individually editable stone courses for low retaining edges.
  function wall(id,name,points,height){
    for(let i=1;i<points.length;i++){
      const [x,z]=points[i-1],[u,v]=points[i]
      const length=Math.hypot(u-x,v-z)
      insert(id+'-'+i,name+' '+i,{kind:'shape',shape:'box',width:length+.012,
        depth:.32,height:height+.12,surface:'ashlar'},[(x+u)/2,-.12,(z+v)/2],
        Math.atan2(z-v,u-x)*180/Math.PI)
    }
  }
  wall('orchard-edge','果园矮墙',[[-7.7,3.37],[-4.8,3.18],[-.2,3.38],[2.6,3.24]],.43)
  wall('east-bank','坡脚挡土墙',[[9.68,2.75],[13.47,2.31],[16.5,1.47]],.58)
  wall('well-edge','后院石坎',[[-7.78,-9.87],[-5,-9.7],[-1.86,-10.03]],.7)
  insert('bank-grass','路肩草木',{kind:'scatter',assets:['fern','shrub','weed'],density:83,spacing:.54,
    minScale:.33,maxScale:.66,maxSlope:39,seed:716,area:[[-8,3.75],[2.14,3.51],[1.15,5.82],[-6.4,6.3]]})
  insert('east-oak','东巷口的树',{kind:'prop',asset:'oak',height:5.4},[9.22,0,-3.78],13)
  insert('courtyard','巷口旧石地',{kind:'patch',mode:'paint',surface:'stone',fade:1.32,
    area:[[.21,-6],[5.7,-5.63],[7.41,-4.24],[7,-1.7],[.74,-1.65]]})
  insert('low-orchard','墙后草坡',{kind:'patch',mode:'raise',amount:.38,fade:1.28,
    area:[[-9,3.42],[-3.7,3.17],[2.8,3.18],[2.2,6.93],[-7.55,8.35]]})
  const site=preview()
  const buildings=site.world.nodes.filter(n=>n.body.kind==='building')
  const entrances=planFrontages(site,buildings.map(n=>n.id))
  for(const edit of entrances){
    if(edit.op==='replace')Object.assign(node(edit.node.id).body,{entry:edit.node.body.entry})
    else ops.push(edit)
  }
  const built=preview()
  const closed=buildings.filter(n=>built.byId.get(n.id).body.entry==='closed')
  if(closed.length)throw Error('仍需接通的门口 '+closed.map(n=>n.name).join('、'))
  return {pins:street.pins,ops}
}
