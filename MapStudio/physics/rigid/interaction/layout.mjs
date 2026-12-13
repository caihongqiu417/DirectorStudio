// Coordinates are metres, Y up. The positive local Z axis is the spawn heading.
export function interactionLayout(options={}) {
  const stage=options.stage??{}
  const origin=options.origin??stage.spawn?.()??{x:0,y:0,z:0,yaw:0}
  const yaw=origin.yaw??0, c=Math.cos(yaw),s=Math.sin(yaw)
  const ground=(x,z)=>stage.ground?.(x,z,origin.y)??origin.y??0
  const at=(u,v)=>({x:origin.x+c*u+s*v,z:origin.z-s*u+c*v})
  const rotation={x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)}
  const bodies=[],joints=[]
  function add(id,kind,p,y,size,mass,extra={}){
    const spec={id,kind,...p,y,size,mass,rotation,...extra}
    bodies.push(spec)
    return spec
  }
  // Keep the centre lane free for the player and partner. Search nearby ground
  // when a prop would otherwise appear inside a wall on an imported map.
  const reserved=[]
  function place(u,v,r=.42) {
    let p=at(u,v)
    for(const [du,dv] of [[0,0],[0,.65],[0,-.65],[.75,0],[-.75,0],[1.2,1.2],[-1.2,1.2],[0,1.5]]){
      const q=at(u+du,v+dv)
      if(stage.walkable&&!stage.walkable(q.x,q.z,ground(q.x,q.z)))continue
      if(reserved.some(({x,z,rad})=>Math.hypot(x-q.x,z-q.z)<rad+r))continue
      p=q
      break
    }
    reserved.push({...p,rad:r})
    return {...p,floor:ground(p.x,p.z)}
  }
  const crate=place(.74,1.05)
  add('crate','box',crate,crate.floor+.29,[.56,.56,.56],1.8,{name:'榫木箱',material:'wood'})
  const ball=place(-.83,1.15)
  add('ball','ball',ball,ball.floor+.265,[.5,.5,.5],.65,
    {name:'彩球',material:'jade',radius:.25,restitution:.72,friction:.46})
  const plate=place(1.12,3.25,.68)
  add('plate','plate',plate,plate.floor+.025,[1.28,.07,1.28],0,{name:'压板',material:'brass'})
  const pile=place(-1.42,3.85)
  for(let i=0;i<2;i++)add('stack-'+i,'box',pile,pile.floor+.274+.535*i,[.53,.53,.53],1.18,
    {name:i?'上层货箱':'下层货箱',material:'wood'})
  const fragile=place(-1.96,1.94)
  add('pot','ball',fragile,fragile.floor+.245,[.47,.47,.47],.81,
    {name:'陶球',material:'clay',radius:.235,restitution:.12,breakImpulse:3.35})
  const gate=place(0,5.5,1.17)
  add('door','door',gate,gate.floor+1.1,[2.05,2.18,.19],0,{name:'升降门',material:'wood'})
  for(const sign of [-1,1]){
    const foot={x:gate.x+c*1.16*sign,z:gate.z-s*1.16*sign}
    add('jamb-'+sign,'post',foot,gate.floor+1.45,[.21,2.9,.27],0,{material:'stone'})
  }
  add('lintel','post',gate,gate.floor+2.9,[2.7,.18,.4],0,{material:'wood',trim:true})
  const fulcrum=place(2.47,1.85,.79)
  add('fulcrum','post',fulcrum,fulcrum.floor+.24,[.28,.48,.36],0,{material:'stone'})
  const lever=add('lever','lever',fulcrum,fulcrum.floor+.48,[1.38,.14,.35],1.42,
    {name:'跷板',material:'wood',carry:false,angularDamping:1.25})
  joints.push({id:'pivot',type:'hinge',parent:'fulcrum',child:'lever',axis:[s,0,c],
    pivot:[lever.x,lever.y,lever.z],limits:[-.5,.5]})
  const beam=place(-2.54,5.48,.85)
  add('beam','post',beam,beam.floor+2.15,[2.42,.16,.2],0,{material:'wood',trim:true})
  for(const sign of [-1,1]){
    const foot={x:beam.x+c*1.1*sign,z:beam.z-s*1.1*sign}
    add('pole-'+sign,'post',foot,beam.floor+1.06,[.17,2.12,.19],0,{material:'wood'})
  }
  const bob=add('pendulum','pendulum',beam,beam.floor+.87,[.48,.48,.48],1.23,
    {name:'悬钟',material:'brass',radius:.24,carry:false,restitution:.4,angularDamping:.23})
  joints.push({id:'swing',type:'hinge',parent:'beam',child:'pendulum',axis:[s,0,c],
    pivot:[bob.x,beam.floor+2.09,bob.z],limits:[-1.08,1.08]})
  return {format:'director/interaction@1',origin,bodies,joints,
    plate:{id:'plate',threshold:1},lever:{id:'lever',joint:'pivot',threshold:.255},
    door:{id:'door',lift:2.34,speed:2.85}}
}
