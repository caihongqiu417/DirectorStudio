import * as T from 'three'
import {regalia} from './regalia.mjs'

const v=(...p)=>new T.Vector3(...p)
const white=0xfff8d9

// Reliefs, combs and clasps are drawn on the two existing outfits. Dimensions
// below are in millimetres in their bind poses, face towards +Z. Batch all
// ornaments for one actor on the same joint palette and material.
export function inlay(look,bones){
  const {silk,shade,trim,flash,stone}=regalia[look]
  const frost=look==='azurite',fire=look==='cinnabar',moon=look==='harborWoman',night=look==='harborMan'
  const woman=frost||moon
  const index=[],position=[],color=[],skinIndex=[],skinWeight=[]
  const names=bones.map(b=>b.name)
  const surface=(joint,rows,columns,sample)=>{
    const j=names.indexOf(joint)
    if(j<0)throw Error('未知骨骼 '+joint)
    for(let r=0;r<=rows;r++)for(let c=0;c<=columns;c++){
      const [p,col,value]=sample(r/rows,c)
      const k=position.length/3
      position.push(.001*p.x,.001*p.y,.001*p.z)
      const rgb=new T.Color(col)
      color.push(rgb.r*value,rgb.g*value,rgb.b*value)
      skinIndex.push(j,0,0,0)
      skinWeight.push(1,0,0,0)
      if(r&&c)index.push(k-columns-2,k-1,k,k-columns-2,k,k-columns-1)
    }
  }

  // A tapered and cambered plate. The profiled cross-section gives it a
  // raised polished rim, recessed enamel and a fine, brighter central ridge.
  function plume(joint,start,middle,end,width,enamel=stone,normal=[0,0,1]){
    const curve=new T.QuadraticBezierCurve3(v(...start),v(...middle),v(...end))
    const guide=v(...normal)
    const section=[-1,-.96,-.87,-.80,-.73,-.18,-.06,0,.06,.18,.73,.80,.87,.96,1]
    surface(joint,15,section.length-1,(t,c)=>{
      const tangent=curve.getTangent(t)
      const across=guide.clone().cross(tangent).normalize()
      const along=tangent.clone().cross(across)
      const u=section[c],a=Math.abs(u)
      const w=width*Math.pow(Math.max(.0002,Math.sin(Math.PI*t**.78)),.78)
      const h=.41*(1-a)+.13*(a>.79&&a<1?1:0)
      const p=curve.getPoint(t).addScaledVector(across,u*w).addScaledVector(along,h*w)
      const col=a===1||a===.73?shade:a>.79||a<.1?trim:enamel
      const light=(.68+.43*t)*(u<0?.8:1.12)*(a===.96||!a?1.44:1)
      return [p,col,light]
    })
  }
  // Domed backing spans the cut edges of the shoulder pieces. Wrap the
  // relief around the back where the mantle is pinned.
  function shell(joint,s){
    surface(joint,12,26,(t,c)=>{
      const a=(t-.5)*Math.PI,b=c*Math.PI/13
      const x=woman?129:157,y=woman?1206:1342,z=woman?25:0
      const p=v(s*(x+(woman?71:94)*Math.cos(a)*Math.sin(b)),
        y+(woman?49:72)*Math.sin(a),(woman?86:128)*Math.cos(a)*Math.cos(b)+z)
      const l=.42+.45*t+.082*Math.cos(10*b)
      return [p,t===.5?trim:t<.5?shade:silk,l]
    })
  }
  function jewel(joint,x,y,z,r,elongate=1.34){
    const rings=[[.81,-.48,shade],[1,-.23,trim],[1,0,trim],[.87,.15,white],[.75,.15,shade],[.70,.13,stone],[.47,.46,flash],[.01,.55,flash]]
    surface(joint,rings.length-1,8,(t,c)=>{
      const [a,h,col]=rings[Math.round(t*(rings.length-1))]
      const phase=c*Math.PI/4
      const l=c===7?1.54:c===4?.53:1
      return [v(x+r*a*Math.sin(phase),y+elongate*r*a*Math.cos(phase),z+r*h),col,l*(col===flash?1.54:1)]
    })
  }
  const head='head',chest='spine01'
  for(const s of [-1,1]){
    const shoulder='clavicle'+(s===1?'L':'R')
    shell(shoulder,s)
    const blade=(joint,p,m,q,w,col,n)=>plume(joint,[s*p[0],...p.slice(1)],[s*m[0],...m.slice(1)],[s*q[0],...q.slice(1)],w,col,n)
    if(frost){
      blade(head,[64,1415,94],[118,1455,58],[141,1541,-51],17,0xdff9ff)
      blade(head,[79,1428,72],[115,1432,48],[146,1489,-40],13,silk)
      blade(head,[80,1432,71],[128,1466,56],[110,1526,50],7,flash)
      blade(head,[0,1447,149],[42,1476,172],[88,1412,93],5,trim)
      jewel(head,s*86,1430,96,10)
      blade(head,[85,1434,95],[75,1380,64],[83,1310,56],3.2,trim)
      jewel(head,s*82,1325,60,5,2.9)
    }
    if(moon){
      blade(head,[0,1508,65],[88,1517,-17],[72,1418,10],10,trim)
      blade(head,[0,1510,101],[43,1496,126],[56,1447,103],11,0xffe9be)
      blade(head,[0,1479,114],[43,1536,124],[88,1461,47],12,stone)
      blade(head,[34,1482,72],[123,1479,52],[125,1529,6],8,trim)
      blade(head,[42,1480,75],[139,1494,52],[139,1453,4],5,stone)
      jewel(head,s*79,1482,64,9)
      blade(head,[104,1473,42],[114,1421,41],[118,1386,35],1.2,trim)
      for(let j=0;j<6;j++)jewel(head,s*(105+j*2.1),1470-j*15,43-j*1.4,2.7)
      jewel(head,s*118,1385,35,6,2.65)
    }
    if(fire){
      blade(head,[0,1597,176],[43,1622,180],[60,1709,123],12,silk)
      blade(head,[0,1608,176],[23,1676,181],[9,1737,120],10,trim)
      blade(head,[110,1539,74],[189,1588,33],[159,1661,-73],19,stone)
      blade(head,[110,1541,70],[173,1547,46],[191,1616,-87],10,trim)
    }
    if(night){
      blade(head,[0,1584,142],[35,1607,141],[78,1561,67],9,shade)
      blade(head,[57,1558,115],[126,1605,53],[98,1755,-63],21,shade)
      blade(head,[74,1569,102],[115,1609,86],[162,1669,18],11,stone)
      blade(head,[73,1565,96],[128,1557,50],[148,1607,-63],12,shade)
      blade(head,[67,1578,105],[86,1537,108],[75,1506,66],7,trim)
      jewel(head,s*80,1578,98,10)
    }
    if(woman){
      // A split gorget bridges the standing collar and sleeve cap.
      blade(shoulder,[41,1210,83],[96,1309,19],[185,1209,-35],46,moon?silk:0xb6e6ff,[.24*s,.9,.32])
      blade(shoulder,[64,1201,111],[116,1283,83],[224,1208,56],32,moon?stone:silk)
      blade(shoulder,[75,1199,119],[134,1237,119],[210,1168,86],23,moon?silk:0xdcedff)
      blade(shoulder,[104,1214,84],[175,1232,57],[moon?248:285,moon?1260:1315,-40],27,moon?silk:stone)
      blade(shoulder,[114,1198,61],[201,1204,71],[moon?237:268,moon?1191:1231,-10],22,moon?stone:silk)
      jewel(shoulder,s*133,1211,115,19)
      blade(chest,[0,1167,172],[74,1184,165],[101,1224,98],10,trim)
      blade(chest,[0,1147,189],[52,1152,186],[83,1199,117],9,moon?stone:flash)
      blade('root',[0,869,186],[75,876,172],[128,937,56],11,trim)
    }else{
      blade(shoulder,[75,1323,66],[147,1461,26],[209,1334,-118],65,shade,[s*.34,.87,.42])
      blade(shoulder,[78,1348,106],[161,1476,74],[night?377:336,night?1520:1418,-73],47,night?shade:stone)
      blade(shoulder,[106,1329,94],[212,1415,118],[night?395:365,1379,-17],36,silk)
      blade(shoulder,[133,1315,101],[224,1382,151],[347,1282,68],28,night?shade:stone)
      blade(shoulder,[169,1335,118],[220,1343,118],[285,1285,142],11,trim)
      jewel(shoulder,s*182,1337,130,26)
      blade(chest,[0,1220,148],[75,1228,145],[129,1334,64],17,trim)
      blade(chest,[0,1182,159],[94,1191,158],[148,1298,52],15,night?stone:silk)
      blade(chest,[0,1165,159],[117,1195,146],[156,1276,49],5,trim)
      blade('root',[0,944,182],[96,922,177],[156,995,48],15,silk)
    }
  }
  if(frost)jewel(head,0,1451,153,9,1.69)
  if(moon)jewel(head,0,1506,113,13,1.55)
  if(fire)jewel(head,0,1610,177,21)
  if(night)jewel(head,0,1587,143,10,1.84)
  if(woman){
    jewel(chest,0,1169,173,23)
    jewel('root',0,887,184,25)
  }else{
    jewel(chest,0,1218,153,34)
    jewel('root',0,967,179,32)
  }
  const g=new T.BufferGeometry()
  g.setIndex(index)
  g.setAttribute('position',new T.Float32BufferAttribute(position,3))
  g.setAttribute('color',new T.Float32BufferAttribute(color,3))
  g.setAttribute('skinIndex',new T.Uint16BufferAttribute(skinIndex,4))
  g.setAttribute('skinWeight',new T.Float32BufferAttribute(skinWeight,4))
  g.computeVertexNormals()
  const m=new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,roughness:.37,metalness:.56})
  m.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      totalEmissiveRadiance+=diffuseColor.rgb*(.13+.68*smoothstep(1.02,2.,max(max(vColor.r,vColor.g),vColor.b)));
    `)
  }
  return {geometry:g,material:m}
}
