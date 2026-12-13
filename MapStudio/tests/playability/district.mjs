// Authored example. Keep the previous street as the input to the camera and
// navigation comparison. Every piece here remains a normal editable World node.
import {readFile} from 'node:fs/promises'
import {Session,blank,compile,defaultGradeLimit} from '../../sdk/index.ts'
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
  insert('mill','谷仓磨坊',{...node('lane-house').body,width:5.35,depth:4.8,
    floorHeight:3.08,tiles:'roof',wall:'ashlar'},[-14.6,0,8.35],169)
  insert('tea-house','茶铺',{...node('bakery').body,width:5.07,depth:4.43,
    porch:.48,wall:'brick'},[12.73,0,6.53],172)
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
  const trail=(id,name,points,width=2.24)=>insert(id,name,{
    kind:'path',use:'road',width,surface:'dirt',border:false,points,curve:.58,gradeLimit:defaultGradeLimit,
  })
  trail('mill-road','磨坊外的小路',[main.body.points[0],[-24.4,4.4],[-26.3,7.8],[-31,10.6],
    [-36,9.8],[-40.9,11.5]])
  trail('hill-road','出村山道',[main.body.points.at(-1),[22.6,-4.2],[24.4,-7.6],[30.5,-9.3],
    [33.6,-12.25],[37.6,-13.5],[40.8,-13]])
  trail('garden-road','果园小路',[along(6.5),[6.07,4.8],[5.28,8.6],[6.6,12.7],[5.3,17],
    [.8,18.4],[-5,17.3],[-10.1,14.2],[-16,13.1],[-20.1,10.2],along(-19.8)],1.68)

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
  wall('east-bank','茶园挡土墙',[[8.43,6.32],[8.63,2.85],[11.41,2.42]],.58)
  wall('tea-bank','茶铺外院墙',[[15.36,1.52],[17.08,1.05],[17.56,3.97]],.66)
  wall('orchard-wall','南园门前石坎',[[3.96,6.66],[3.34,8.3],[4.28,11.7]],.53)
  wall('well-edge','后院石坎',[[-7.78,-9.87],[-5,-9.7],[-1.86,-10.03]],.7)
  insert('bank-grass','路肩草木',{kind:'scatter',assets:['underbrush','fern','shrub','silvergrass'],density:174,spacing:.42,
    minScale:.6,maxScale:.94,maxSlope:39,seed:716,area:[[-8,3.54],[2.34,3.41],[1.15,5.82],[-6.4,6.3]]})
  insert('orchard-verge','坡边小花',{kind:'scatter',assets:['oxeye','salvia','coreopsis'],density:245,spacing:.32,
    minScale:.57,maxScale:1.16,maxSlope:40,seed:572,area:[[-7.8,3.7],[.9,3.52],[1.6,5.1],[-5.4,5.48]]})
  insert('little-court','树下花圃',{kind:'scatter',assets:['underbrush','fern','shrub','salvia'],density:108,spacing:.52,
    minScale:.66,maxScale:1.08,maxSlope:35,seed:721,area:[[-2.66,-7.2],[.07,-7.8],[.18,-3.74],[-2.24,-3.96]]})
  insert('east-oak','东巷口的树',{kind:'prop',asset:'oak',height:5.4},[9.22,0,-3.78],13)
  insert('tea-tree','院里的树',{kind:'prop',asset:'oak',height:5.62},[9.5,0,4.08],65)
  insert('mill-cart','磨坊的木箱',{kind:'prop',asset:'crate',height:.87},[-17.36,0,5.33],-11)
  insert('mill-barrel','磨坊的水桶',{kind:'prop',asset:'barrel',height:1},[-17.94,0,7.24],0)
  insert('tea-bench','茶铺的长凳',{kind:'prop',asset:'bench',height:.91},[15.7,0,2.44],-12)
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
