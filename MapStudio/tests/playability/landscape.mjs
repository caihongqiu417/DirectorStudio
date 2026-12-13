// Editable terrain for the delivery-street fixture. All measurements in metres.
// Source arrangement: Émilien et al., Procedural Generation of Villages on
// Arbitrary Terrains, https://perso.liris.cnrs.fr/egalin/Articles/2012-villages.pdf
const group='谷地与街边'

function brush(id,name,mode,area,fade,settings){
  return {op:'insert',node:{id,name,group,body:{kind:'patch',mode,area,fade,...settings}}}
}

function outcrop(id,name,asset,x,z,height,yaw,burial){
  return {op:'insert',node:{id,name,group,position:[x,-burial,z],rotation:[0,yaw,0],
    body:{kind:'prop',asset,height}}}
}

function plants(id,name,assets,area,density,spacing,minScale,maxScale,seed){
  return {op:'insert',node:{id,name,group,body:{kind:'scatter',assets,area,density,spacing,
    minScale,maxScale,maxSlope:38,avoidRoads:true,seed}}}
}

/** Append the valley, the settlement bench and its soil transitions without
 * changing street geometry or placements authored by the other fixtures. */
export function landscape(ops){
  const terrain={span:84,profile:'weathered',form:'valley',relief:12,frequency:.84,bearing:79,
    gradeEntries:true,ground:'meadow',steep:'rock',high:'soil',cover:.012,water:null}
  const sky={cloud:.26,haze:.17}
  const land=[
    // A long ridge and a shorter opposite shoulder leave a lower saddle
    // between them. Both can be reshaped independently in the project.
    brush('valley-west-spur','西北岩脊','raise',
      [[-41,-40],[-14,-42],[-7,-33],[-13,-24],[-23,-17],[-36,-18],[-41,-27]],8,{amount:5.2}),
    brush('valley-east-spur','东面的山肩','raise',
      [[12,-41],[39,-40],[42,-23],[36,-11],[28,-10],[18,-21]],8.5,{amount:3.1}),
    brush('valley-green-bank','街南的缓坡','raise',
      [[-35,13],[-16,6],[2,8],[13,12],[30,10],[38,21],[4,25],[-34,25]],6,{amount:.85}),
    // The feather runs inward from the polygon. Its core includes the two
    // walking markers, the crate and both sides of the repair preview.
    brush('valley-street-bench','谷底的街坊台地','level',
      [[-29,-3],[-24,-13],[-12,-18],[2,-23],[16,-21],[25,-13],[29,-3],
       [24,10],[16,15],[7,14],[-4,10],[-13,17],[-24,13]],5,{amount:0}),
    // This is the worn parcel around the paving. The outer ground keeps
    // the meadow, slope rock and elevation layers supplied by the renderer.
    brush('valley-worn-soil','街沿与院场的砂砾','paint',
      [[-23,-3],[-17,-7],[-10,-6],[-6,-10],[0,-8],[5,-12],[9,-9],[15,-11],
       [23,-5],[24,.2],[17,2.5],[10,2.7],[5,3.7],[0,3.5],[-6,4.1],[-14,3.6],[-22,4.7]],1.5,{surface:'gravel'}),
    brush('valley-orchard-floor','坡脚的林地','paint',
      [[-28,-21],[-15,-24],[-7,-21],[-6,-15],[-12,-11],[-24,-13]],3.3,{surface:'soil'}),
    brush('west-yard','磨坊卸货场','paint',
      [[-21,3],[-15,2],[-11,4],[-10,9],[-15,12],[-20,10]],1.7,{surface:'gravel'}),
    brush('east-yard','茶铺院子','paint',
      [[7,2],[16,-1],[19,4],[17,10],[10,9],[8,6]],1.3,{surface:'gravel'}),
    brush('garden-bed','南园翻土','paint',
      [[-8,6],[3,6],[4,12],[-2,15],[-9,11]],1.8,{surface:'soil'}),
    outcrop('valley-ledge','岩脊露头','cliff',-17.8,-25.8,3.8,107,.8),
    outcrop('valley-stones','坡脚碎石','rocks',-14.8,-19.9,.82,41,.17),
    outcrop('valley-bank-stone','坡上孤石','boulder',26,-16.8,2.05,65,.58),
    plants('valley-spur-pines','岩脊旁的松树',['pine'],
      [[-24,-32],[-10,-33],[2,-25],[-3,-19],[-23,-24]],5,2.8,.48,.75,922),
    plants('valley-saddle-pines','东坡的松树',['pine','cedar'],
      [[8,-27],[25,-30],[28,-17],[17,-18],[10,-22]],5.5,3.1,.4,.64,138),
    plants('valley-bank-plants','坡脚草丛',['fern','shrub'],
      [[-19,-23],[-8,-22],[-7,-17],[-13,-13],[-21,-16]],6,.92,.5,.85,319),
    plants('west-windbreak','西口树丛',['pine','oak'],
      [[-27,-5],[-21,-7],[-17,-4],[-20,.4],[-26,2]],12,2.12,.57,.92,905),
    plants('east-windbreak','山边林荫',['oak','cedar'],
      [[17,-13],[25,-12],[20,-6.5],[15,-4.4]],14,2.3,.55,.79,706),
    plants('south-orchard','南园果林',['oak'],
      [[-9,8],[1,8],[4,13],[0,17],[-11,14]],13,2.15,.4,.65,71),
    plants('south-fringe','园边灌木',['underbrush','shrub','silvergrass'],
      [[-10,6],[4.5,6.2],[4.1,10.3],[-2.5,13.2],[-10.8,10.5]],46,.73,.6,1.08,142),
    plants('east-border','茶园树篱',['fern','underbrush','shrub'],
      [[8,2.86],[10.7,2.8],[9.3,7.3],[10,11],[7.5,10]],65,.54,.66,1.2,930),
    plants('east-grove','茶园林荫',['pine','oak'],
      [[17,.25],[21,-.5],[25,5],[23,10],[17,8]],12,2.08,.56,.84,219),
    plants('hill-grove','山道松林',['pine','cedar','oak'],
      [[24,-17],[36,-19],[38,-7],[29,-4],[23,-3]],9,2.76,.46,.78,421),
    plants('orchard-grove','园后坡地',['pine','oak'],
      [[1,21],[9,12],[20,10],[17,19],[8,24]],10,2.42,.54,.78,390),
    plants('orchard-meadow','田埂草木',['underbrush','silvergrass','oxeye','fern'],
      [[3,18],[8,9],[19,9],[16,15],[5,22]],32,.76,.69,1.14,531),
    plants('west-scrub','山坡林下',['underbrush','silvergrass','shrub'],
      [[-24,-15],[-13,-18],[-11,-11],[-18,-8],[-24,-7]],32,.82,.66,1.14,424),
  ]
  const ownIds=new Set(land.map(op=>op.node.id))
  const output=ops.filter(op=>!(op.op==='insert'&&ownIds.has(op.node.id)))
    .map(op=>op.op==='terrain'?{...op,values:{...op.values,...terrain}}:
      op.op==='sky'?{...op,values:{...op.values,...sky}}:op)
  if(!output.some(op=>op.op==='terrain'))output.push({op:'terrain',values:terrain})
  if(!output.some(op=>op.op==='sky'))output.push({op:'sky',values:sky})
  return [...output,...land]
}
