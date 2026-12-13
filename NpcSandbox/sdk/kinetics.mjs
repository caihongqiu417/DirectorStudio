// Engine-neutral, deterministic acting layer. t, duration, accent and time are
// seconds. The host supplies world travel, foot plants, gaze and event timing.
// Right-handed actor frame, +X left, +Y up, +Z forward. Angles in radians.
const clamp=x=>Math.max(0,Math.min(1,x))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
const mix=(a,b,u)=>a+(b-a)*u
const blend=(a,b,u)=>a.map((x,i)=>mix(x,b[i],u))
const norm=v=>{const d=Math.hypot(...v);return v.map(x=>x/d)}
function sample(rows,n){
  let i=1
  while(i<rows.length-1&&rows[i][0]<n)i++
  const a=rows[i-1],b=rows[i],u=clamp((n-a[0])/(b[0]-a[0]))
  return a.map((v,j)=>mix(v,b[j],u)*.001)
}

// Shoulder to elbow, elbow to wrist, finger extension, forearm roll and
// small wrist lift. All rows describe one side, reflected for the other.
const ready=[.37,-.88,-.29, .19,-.63,.75, .47,-.37,.06]
const gather=[.78,-.45,-.43, .24,.36,.9, .48,-.58,.11]
const arc=[.79,.28,.55, -.19,.90,.39, .87,-.34,.24]
const point=[-.16,-.06,.99, -.10,.26,.96, 1,.11,.33]
const check=[.37,-.61,.70, -.64,.68,.42, .69,.29,.09]
const trail=[.61,-.28,-.74, .73,-.67,.06, .82,-.36,-.1]
const folded=[.34,-.83,.44, -.62,.48,.64, .48,-.34,.09]
const out=[.92,-.32,-.24, .56,.45,.71, .89,-.18,.12]
const reach=[.21,-.52,.83, -.37,.72,.59, .84,-.18,.19]
// Three casting silhouettes: a lateral sweep, an overhead arc and a seal
// pressed out with both palms. These directions are actor-relative so the
// host can add elevation from the actual opponent, including during flight.
const invoke=[.56,.69,.44, -.34,.78,.54, .94,-.41,.21]
const seal=[.61,-.72,.38, -.48,.54,.69, .91,.22,.16]
const shield=[.44,-.59,.68, -.40,.73,.55, .74,.27,.11]
const send=[-.18,.03,.98, -.14,-.11,.98, 1,.28,.28]
const press=[.01,-.31,.95, -.02,.17,.97, 1,.24,.31]

function arm(row,sign,motion,j,influence){
  // Convert captured shoulder-space directions to the performing side.
  const dir=start=>{
    const k=6+j*6+start
    const [x,y,z]=motion.slice(k,k+3)
    const v=blend(row.slice(start,start+3),[j?-x:x,y,z],influence)
    v[0]*=sign
    return norm(v)
  }
  return {upper:dir(0),lower:dir(3),open:row[6],twist:sign*row[7],lift:row[8]}
}

// Opposed sweeps must follow an arc. A straight chord between nearly
// opposite directions would collapse at the midpoint and whip the wrist.
function sweepArm(a,b,t){
  const result=blend(a,b,t)
  for(const k of [0,3]){
    const x=norm(a.slice(k,k+3)),y=norm(b.slice(k,k+3))
    const theta=Math.acos(Math.min(1,Math.max(-1,x.reduce((s,v,i)=>s+v*y[i],0))))
    if(theta<.001)continue
    const u=Math.sin((1-t)*theta)/Math.sin(theta),v=Math.sin(t*theta)/Math.sin(theta)
    for(let i=0;i<3;i++)result[k+i]=u*x[i]+v*y[i]
  }
  return result
}

const accents={cast:.52,charge:.66,impact:.39,evade:.49,drive:.47,brace:.56,ready:.45}
export function kineticsAt(input,{time=0,step}={}){
  if(!input||!Object.hasOwn(accents,input.kind))return null
  const {kind,t,duration,accent=duration*accents[kind],strength=1,stance=0,air=0}=input
  if(![duration,t,accent,strength,stance,air,time].every(Number.isFinite)||duration<=0)return null
  const side=input.side===1?1:-1
  const event=Math.min(duration,Math.max(0,accent))
  const before=Math.max(event,.001),after=Math.max(duration-event,.001)
  const u=clamp(t/before),v=clamp((t-event)/after),dt=t-event
  const enter=ease(t/Math.min(.36,before*.8+.025,duration*.31))
  const exit=ease((duration-t)/Math.min(.54,after*.85+.05,duration*.4))
  const fantasy=input.fantasy===true
  // A held guard is continuous across cues. A confirmed hit goes straight
  // from that guard into the force, without anticipating the impact.
  const attack=kind==='impact'&&fantasy?ease(t/Math.min(.14,duration*.35)):enter
  const recoverGuard=fantasy&&kind==='cast'?ease((dt-.42)/.54):0
  const weight=fantasy&&kind==='ready'?0:attack*exit*clamp(strength)*(1-recoverGuard)
  const w=clamp(stance)
  if(!weight&&!w)return null
  // Keep release and compression fast even if the cue includes a long line.
  const onset=(lead,delay)=>ease((dt+Math.min(lead,before))/(Math.min(lead,before)+delay))
  const pulse=(rise,hold,fall)=>onset(rise,0)*ease(1-Math.max(0,dt-hold)/fall)
  const spring=(delay,rise,fall)=>ease((dt-delay)/rise)*ease(1-Math.max(0,dt-delay-rise)/fall)
  const breath=Math.sin(time*2.93+(fantasy?input.phase||0:0))
  const airborne=clamp(air/.56)
  const down=fantasy?clamp(input.down||0):0
  const load=fantasy?step?.load||0:0,land=fantasy?step?.catchStep||0:0
  const stride=step?.phase||0
  const gait=fantasy?Math.sin(2*Math.PI*stride)*Math.sin(Math.PI*stride)*clamp((step?.distance||0)/.5):0
  let x=0,z=0,drop=0,hips=0,turn=0,lean=0,roll=0,chin=0,look=0
  let a=ready,b=ready,motion,influence=0,aim=0
  if(kind==='ready'){
    motion=sample(cover,23+4*breath)
    influence=.11
    x=.026*breath
    z=.014*Math.sin(time*2.08)
    drop=.068+.008*breath
    lean=.179+.026*breath
    turn=-.18+.059*breath
    chin=.045-.023*breath
    a=folded
    b=blend(ready,gather,.08+.07*breath)
  }else if(kind==='cast'||kind==='charge'){
    const cast=kind==='cast'
    const recover=cast?ease((dt-.06)/.42):0
    const coil=ease(u/.68)*(1-recover),push=cast?pulse(.23,.11,.52):0
    const reachOut=cast?pulse(.16,.16,.48):0
    const settle=cast?spring(.025,.13,.31):0
    const rootLead=cast?onset(.31,0)*ease(1-Math.max(0,dt-.07)/.43):0
    const lift=cast?ease((u-.44)/.4):ease(u*.87)
    const loop=Math.sin(Math.PI*(u+.42*v))
    motion=sample(sweep,cast?300+18*u+12*onset(.23,0)+21*v:300+16*u+4*v)
    x=.087*coil-.171*rootLead
    z=-.09*coil+.201*rootLead-.028*settle
    drop=.119*coil-.073*rootLead+.071*settle+.065*recover+.007*breath
    hips=.22*coil-.45*rootLead
    turn=.47*coil-.91*push-.067*settle-.09*motion[3]
    lean=-.115*coil+.46*push+.103*settle+.15*motion[5]+.091*recover
    roll=.115*coil-.235*push+.047*loop
    chin=.089*coil-.16*push+.116*settle
    look=-.105*coil+.13*push
    // The off arm and then the leading elbow settle below the shoulder.
    // Do not run the preparation backwards when a spoken line outlasts release.
    a=sweepArm(blend(blend(gather,arc,lift),folded,recover),point,reachOut)
    b=sweepArm(blend(blend(reach,check,lift),ready,recover),trail,cast?pulse(.29,.095,.54):0)
    if(fantasy){
      const both=input.form===2
      const draw=ease(u/.82)
      const unfurl=cast?pulse(.255,.085,.51):0
      const raise=both&&input.leap
      const wind=raise?invoke:both?seal:input.form===1?invoke:out
      const start=sweepArm(gather,wind,draw)
      const cover=sweepArm(reach,raise?invoke:both?seal:check,draw)
      a=sweepArm(sweepArm(start,folded,recover),send,unfurl)
      b=sweepArm(sweepArm(cover,gather,recover),both?press:trail,cast?pulse(.32,.058,.53):0)
      aim=unfurl
      hips+=.12*coil-.22*rootLead
      turn=(turn+.26*coil-.39*push)*(both?.4:1)
      lean+=.115*push+.12*settle+.13*airborne-(raise?.18*draw*(1-unfurl)*(1-recover):0)
      roll+=.17*coil-.26*push+.11*settle
      drop+=.04*coil+.03*settle
    }
    if(!cast){
      // On a held charge the off hand describes a second, lower arc instead
      // of freezing both hands overhead until the next cue.
      const draw=ease((u-.27)/.68)*ease(1-v)
      b=sweepArm(b,gather,.79*draw)
      a=sweepArm(a,reach,.53*ease(v/.65))
    }
    influence=(.12+.17*loop)*(1-reachOut)*(1-.6*recover)
  }else if(kind==='evade'){
    motion=sample(duck,190+24*u+27*v)
    const dip=clamp((1.089-motion[1])/.371)
    const slide=pulse(.39,.07,.46)
    const catchStep=spring(.01,.17,.37)
    x=.107*slide-.049*catchStep
    z=-.065*dip+.063*catchStep
    drop=.178*dip+.032*catchStep
    lean=.39*dip+.38*(motion[5]-.5)
    roll=-.39*slide-.42*motion[4]+.19*catchStep
    hips=.28*(motion[2]+1.48)
    turn=.43*(motion[3]+1.33)-.20*slide+.20*catchStep
    chin=.215*dip-.12*catchStep
    look=.154*slide
    a=sweepArm(check,trail,slide)
    b=blend(folded,reach,slide)
    influence=.22
    if(fantasy){
      lean+=.17*slide
      roll-=.28*slide
      turn-=.18*slide
      b=sweepArm(b,out,slide)
    }
  }else if(kind==='drive'){
    motion=sample(cover,13+20*u+14*v)
    const run=pulse(.32,.07,.32)
    const land=spring(.015,.16,.36)
    const rhythm=Number.isFinite(step?.phase)?Math.sin(step.phase*2*Math.PI)*Math.sin(step.phase*Math.PI):0
    x=-.048*rhythm*side
    z=-.042+.101*run-.06*land
    drop=.076+.027*run+.081*land
    lean=.203+.285*run+.103*land
    hips=.196*rhythm
    turn=-.32*rhythm-.13*run+.15*land
    roll=-.094*run+.14*rhythm
    chin=.09*run+.12*land
    a=blend(gather,check,.5+.46*rhythm)
    b=blend(trail,reach,.44-.43*rhythm)
    influence=.14
  }else{
    // Commit the cover before contact. The visible compression starts only
    // after the event; head, shoulders and hips recover at different times.
    motion=sample(cover,9+35*ease(u)+16*v)
    const raised=ease(u/.85)
    const force=kind==='impact'?1:.28
    const kick=force*spring(0,.125,.32),shock=force*spring(.035,.124,.26)
    const bend=force*spring(.09,.21,.39)
    const follow=force*spring(.16,.22,.39)
    x=-.038*raised+.073*bend
    z=.018*raised-.102*bend
    drop=.044*raised+.51*(1.18-motion[1])+.091*bend
    hips=-.13*raised+.22*bend
    turn=-.205*raised+.365*kick-.154*follow
    lean=.35*motion[5]-.545*kick+.223*follow
    roll=.089*raised-.293*kick+.117*follow
    chin=.105*raised-.38*shock+.26*follow
    look=.21*shock-.11*follow
    a=blend(blend(ready,check,raised),out,kick)
    b=sweepArm(blend(ready,folded,raised),trail,bend)
    influence=.41*(1-kick)*(1-.7*bend)
    if(fantasy){
      if(kind==='impact'){
        turn+=.27*kick-.21*follow
        lean+=-.24*kick+.23*follow
        roll-=.15*kick
        a=sweepArm(a,arc,.69*shock)
      }else{
        a=sweepArm(a,shield,raised)
        b=sweepArm(b,seal,raised)
        influence*=.32
        lean+=.21*raised-.14*kick
        drop+=.067*raised
      }
    }
  }
  const amount=w+(1-w)*weight
  const poseWeight=weight/amount
  const arms=[1,-1].map(sign=>{
    const lead=sign===side
    // The host can switch leading hands on consecutive cues. A stable rest
    // silhouette at zero weight avoids a one-frame hand swap across the cut.
    const base=fantasy?
      (sign===1?blend(folded,check,.54+.25*breath+.18*gait):blend(gather,reach,.33-.23*breath-.09*gait)):
      blend(ready,folded,sign===1?.81:.15)
    const row=fantasy?sweepArm(base,lead?a:b,poseWeight):blend(base,lead?a:b,poseWeight)
    const low=sign===1?folded:[.31,-.93,.17, .03,-.95,.32, .7,-.24,.03]
    const hand=arm(down?sweepArm(row,low,down):row,sign,motion,lead?0:1,influence*poseWeight*(1-down))
    if(fantasy&&(lead||input.form===2))hand.aim=aim*poseWeight
    return hand
  })
  const pose={
    amount,stance:w,arms,air:Math.max(0,air),
    // Anatomical offsets as fractions of hip-to-ankle length, separate from travel.
    x:x*side*weight,drop:drop*weight+(.054+.006*breath)*w*(1-weight),z:z*weight,
    hips:hips*side*weight,turn:turn*side*weight,
    lean:lean*weight+.115*w*(1-weight),roll:roll*side*weight,
    chin:chin*weight,look:look*side*weight
  }
  if(fantasy){
    const guard=1-weight
    pose.x+=.033*breath*guard-.05*gait
    pose.z+=.038*breath*guard-.05*load+.042*land
    pose.turn+=(-.32+.13*breath)*guard-.19*gait
    pose.hips+=.13*gait-.12*guard
    pose.drop+=(.057-.021*breath)*guard+.13*load+.163*land-.07*airborne
    pose.lean+=(.12+.048*breath)*guard+.30*load+.34*land
    pose.chin+=.095*load+.16*land
    pose.roll+=.068*gait
    if(down){
      pose.x=mix(pose.x,-.036,down)
      pose.z=mix(pose.z,-.024,down)
      pose.drop=mix(pose.drop,.551,down)
      pose.hips=mix(pose.hips,-.07,down)
      pose.turn=mix(pose.turn,-.17,down)
      pose.lean=mix(pose.lean,.68+.035*breath,down)
      pose.roll=mix(pose.roll,-.15,down)
      pose.chin=mix(pose.chin,.85+.035*breath,down)
    }
  }
  return pose
}

// Generated by review/kinetics-bake.mjs. Rows contain a frame at 30 Hz then
// values scaled by 1000: hip height / leg length, hip and shoulder yaw, lateral
// and forward trunk tilt, L and R upper / lower arm directions.
// BEGIN CAPTURE
// CMU Graphics Lab Motion Capture Database, 02_07, NSF EIA-0196217. https://mocap.cs.cmu.edu/ . BVH conversion: Bruce Hahne / cgspeed. https://github.com/una-dinosauria/cmu-mocap/blob/09a07f54f3bbb58797325f009282d0b2048a2871/data/002/02_07.bvh . CMU permits inclusion in products but prohibits direct resale of its source data or conversions.
const sweep=[
  [300,1168,-1118,-1137,180,390,-442,-862,248,-342,-430,836,-206,-977,56,349,-802,485],
  [302,1172,-1065,-1090,79,309,-297,-861,413,-313,-276,909,-30,-981,192,481,-639,600],
  [303,1175,-1032,-1048,27,265,-241,-832,500,-340,-182,923,40,-963,267,521,-538,663],
  [304,1176,-1004,-1036,-10,221,-186,-786,589,-352,-78,933,119,-932,343,568,-419,708],
  [307,1177,-913,-942,-113,109,-127,-585,801,-524,165,835,277,-780,561,567,-29,823],
  [308,1177,-886,-904,-138,78,-139,-507,851,-607,209,767,313,-717,622,522,100,847],
  [311,1175,-802,-850,-180,2,-198,-297,934,-760,209,615,389,-540,746,387,425,818],
  [313,1176,-757,-823,-198,-30,-250,-209,945,-818,148,556,423,-445,789,285,568,772],
  [315,1176,-720,-802,-208,-51,-292,-157,943,-820,81,567,451,-387,804,223,667,710],
  [318,1176,-638,-724,-221,-68,-301,-110,947,-788,26,615,498,-329,803,202,731,652],
  [320,1173,-534,-595,-221,-89,-298,-68,952,-767,45,640,494,-308,813,207,736,644],
  [322,1170,-381,-449,-205,-116,-254,-15,967,-715,99,692,510,-281,813,266,729,631],
  [324,1165,-191,-215,-168,-151,-233,38,972,-652,182,736,510,-257,821,345,710,614],
  [327,1158,56,158,-118,-175,-90,112,990,-447,285,848,579,-228,783,553,629,547],
  [328,1156,108,286,-103,-176,-31,125,992,-360,303,883,605,-221,765,626,583,517],
  [330,1152,158,498,-73,-172,81,131,988,-135,311,941,670,-232,705,754,489,437],
  [332,1150,203,639,-46,-161,186,121,975,73,271,960,716,-270,643,843,410,349],
  [334,1148,277,760,-18,-148,225,74,972,152,237,959,708,-327,626,883,329,335],
  [335,1147,314,796,-7,-141,239,54,969,164,225,961,697,-358,621,895,288,339],
  [337,1145,369,834,12,-133,242,7,970,130,219,967,655,-404,639,901,221,373],
  [338,1145,384,832,11,-135,245,-27,969,102,245,964,623,-420,660,904,188,384],
  [339,1143,394,821,12,-137,254,-57,965,69,276,959,609,-435,663,887,168,431],
  [341,1143,375,772,5,-140,251,-124,960,33,376,926,559,-451,696,869,143,474],
  [344,1149,298,677,5,-147,234,-214,949,34,570,821,488,-437,755,825,114,553],
  [346,1152,241,615,3,-134,182,-246,952,115,679,725,441,-397,805,793,121,597],
  [347,1155,216,590,14,-151,152,-259,954,166,724,670,416,-367,832,777,134,615],
  [350,1156,125,524,25,-150,84,-259,962,330,743,582,351,-270,897,752,199,629],
  [351,1157,90,484,28,-153,82,-257,963,391,739,549,346,-237,908,769,218,600]
]
// CMU Graphics Lab Motion Capture Database, 76_03, NSF EIA-0196217. https://mocap.cs.cmu.edu/ . BVH conversion: Bruce Hahne / cgspeed. https://github.com/una-dinosauria/cmu-mocap/blob/09a07f54f3bbb58797325f009282d0b2048a2871/data/076/76_03.bvh . CMU permits inclusion in products but prohibits direct resale of its source data or conversions.
const duck=[
  [190,1089,-1478,-1323,-65,529,843,-194,501,-751,660,-20,-649,383,657,897,246,-367],
  [191,1081,-1481,-1350,-40,508,823,-187,536,-753,653,-84,-639,375,672,884,249,-396],
  [192,1074,-1495,-1378,-40,479,809,-186,558,-757,640,-132,-635,360,683,875,256,-411],
  [193,1069,-1529,-1425,-12,505,799,-194,569,-760,628,-166,-640,341,689,871,266,-414],
  [194,1064,-1581,-1497,-1,510,793,-215,570,-761,624,-179,-649,317,692,870,277,-407],
  [195,1061,-1639,-1538,-9,534,755,-236,612,-749,630,-205,-693,299,656,892,281,-353],
  [197,1051,-1718,-1691,13,596,694,-250,676,-751,610,-253,-733,254,631,900,294,-321],
  [199,1032,-1792,-1862,39,658,630,-254,734,-760,584,-285,-739,165,653,874,378,-304],
  [200,1021,-1851,-2117,198,670,721,-263,642,-808,563,-173,-611,93,787,785,438,-438],
  [201,1007,-1897,-2180,198,705,690,-260,675,-811,549,-203,-603,15,798,763,497,-414],
  [202,986,-1948,-2222,200,742,657,-304,690,-813,546,-200,-594,-65,802,742,552,-380],
  [203,961,-1994,-2251,229,765,631,-323,706,-805,550,-222,-588,-143,796,725,601,-336],
  [204,933,-2040,-2271,222,794,599,-377,706,-789,579,-207,-582,-213,785,700,649,-298],
  [206,874,-2111,-2286,184,834,555,-515,653,-749,647,-140,-497,-385,777,639,737,-222],
  [208,814,-2120,-2270,157,861,534,-581,614,-745,659,-104,-508,-414,756,627,752,-201],
  [210,764,-2110,-2258,145,877,505,-622,598,-731,676,-91,-468,-426,774,626,751,-211],
  [211,743,-2100,-2242,125,880,473,-603,642,-595,770,-231,-467,-417,779,623,748,-228],
  [212,729,-2122,-2204,76,886,417,-660,625,-568,794,-217,-480,-418,772,632,741,-225],
  [213,721,-2120,-2185,63,882,412,-701,582,-580,795,-178,-474,-420,774,646,730,-222],
  [214,718,-2111,-2179,15,895,435,-724,535,-613,781,-117,-468,-416,780,651,719,-243],
  [216,732,-2110,-2166,-3,906,481,-742,467,-674,739,-5,-484,-366,795,677,679,-283],
  [217,747,-2092,-2153,-21,912,495,-751,437,-690,722,39,-482,-347,805,681,664,-309],
  [218,764,-2100,-2133,-37,918,498,-767,406,-699,711,78,-500,-317,806,696,641,-323],
  [221,819,-2066,-2062,-93,915,522,-777,353,-702,699,134,-520,-268,811,704,614,-358],
  [222,837,-2045,-2043,-104,916,540,-777,324,-720,676,158,-504,-264,822,692,617,-374],
  [224,866,-1996,-1968,-131,892,636,-618,462,-756,648,91,-508,-246,825,672,628,-393],
  [225,879,-1967,-1930,-140,882,660,-579,478,-773,628,89,-511,-245,824,671,634,-385],
  [227,905,-1911,-1857,-159,853,685,-602,410,-796,588,145,-512,-234,827,673,629,-389],
  [228,917,-1860,-1818,-177,834,694,-619,368,-805,574,150,-526,-209,824,683,616,-393],
  [229,929,-1836,-1783,-190,817,712,-613,343,-813,562,155,-533,-176,827,696,595,-402],
  [231,952,-1781,-1741,-198,788,763,-556,329,-841,509,183,-542,-103,834,717,546,-433],
  [232,958,-1774,-1724,-209,770,792,-521,318,-861,473,187,-566,-63,822,738,526,-423],
  [235,974,-1817,-1757,-205,709,893,-412,183,-882,362,301,-688,37,725,839,406,-361],
  [237,990,-1814,-1805,-178,691,900,-407,154,-865,367,342,-809,100,579,902,352,-251],
  [238,1001,-1837,-1850,-159,700,891,-430,146,-849,388,358,-841,99,532,911,357,-207],
  [239,1014,-1904,-1901,-139,721,883,-451,132,-833,398,384,-868,88,489,915,366,-169],
  [240,1028,-2001,-1942,-126,736,876,-466,122,-827,395,399,-883,52,466,913,381,-147],
  [241,1033,-2075,-1976,-123,746,866,-485,122,-824,414,387,-882,14,471,912,384,-141]
]
// CMU Graphics Lab Motion Capture Database, 76_04, NSF EIA-0196217. https://mocap.cs.cmu.edu/ . BVH conversion: Bruce Hahne / cgspeed. https://github.com/una-dinosauria/cmu-mocap/blob/09a07f54f3bbb58797325f009282d0b2048a2871/data/076/76_04.bvh . CMU permits inclusion in products but prohibits direct resale of its source data or conversions.
const cover=[
  [9,1177,-1750,-1719,-17,30,-56,-975,-214,89,-909,408,28,-976,-214,15,-901,433],
  [12,1179,-1737,-1704,-30,43,-37,-956,-292,71,-824,562,37,-956,-291,-18,-806,591],
  [14,1179,-1733,-1678,-38,55,-13,-936,-352,34,-699,714,39,-939,-341,-56,-679,732],
  [17,1179,-1707,-1628,-38,72,46,-923,-383,-68,-412,908,6,-928,-373,-69,-379,923],
  [20,1179,-1625,-1541,-23,92,98,-944,-316,-199,-76,977,-44,-943,-331,-60,-6,998],
  [22,1178,-1556,-1462,-17,100,103,-969,-225,-280,127,952,-86,-960,-265,-31,198,980],
  [25,1178,-1461,-1329,-9,139,59,-991,-117,-356,368,859,-132,-973,-192,39,420,907],
  [28,1176,-1379,-1202,-16,209,45,-998,-39,-420,510,751,-160,-979,-128,131,535,835],
  [31,1169,-1303,-1100,-34,288,42,-999,20,-456,600,657,-191,-980,-48,219,624,750],
  [34,1152,-1267,-1064,-55,365,32,-992,119,-438,727,529,-236,-967,97,330,715,616],
  [37,1132,-1287,-1107,-41,415,13,-961,276,-412,834,366,-266,-924,274,408,787,463],
  [40,1114,-1325,-1202,11,444,-48,-917,395,-360,898,251,-260,-887,382,432,838,333],
  [44,1102,-1360,-1312,42,479,-141,-887,440,-349,919,186,-227,-871,436,401,887,229],
  [47,1096,-1393,-1352,34,500,-167,-869,466,-347,925,155,-229,-828,513,394,904,166],
  [50,1095,-1392,-1393,26,527,-184,-849,494,-328,936,127,-244,-761,602,362,929,76],
  [51,1094,-1396,-1432,42,535,-182,-847,500,-312,942,125,-226,-737,637,355,934,37],
  [53,1090,-1433,-1455,22,543,-201,-833,516,-302,949,93,-223,-704,674,338,941,-1],
  [55,1086,-1483,-1512,35,548,-204,-820,535,-303,951,59,-206,-676,708,324,945,-46],
  [58,1077,-1561,-1626,61,547,-184,-827,531,-314,944,99,-165,-674,720,298,953,-59],
  [60,1066,-1627,-1679,72,558,-183,-825,535,-314,944,105,-147,-680,718,291,954,-77]
]
// END CAPTURE
