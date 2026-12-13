import {Paint,V,ring,tau,random,color,sin,cos,pow,type P} from './paint.js'
import * as T from 'three'

const amber=[0x352d3a,0x713738,0x9c4c36,0xec8a42,0xffbb67]
const jade=[0x122f42,0x145053,0x247263,0x629253,0x94ba67]
const blue=[0x162d49,0x173e50,0x256269,0x468078,0x7bab84]

export function garden(){
  const group=new T.Group(),rng=random(8519)
  const garden=new Paint()
  const brown=color(0x372d36)
  function bush(p:P,r:number,h:number,ramp:number[],count:number){
    const lo=color(ramp[0]),mid=color(ramp[2]),hi=color(ramp[3])
    // Broken silhouette built from tapered, folded sprays, underpainted
    // by a lobed volume to keep the value masses together from the back.
    const lobes=9
    const edge=Array.from({length:lobes},(_,i)=>ring(i*tau/lobes,r*(.68+.35*rng()),h*rng()*.22).add(p))
    for(let i=0;i<lobes;i++){
      const a=edge[i],b=edge[(i+1)%lobes]
      garden.tri(a,b,p.clone().setY(p.y+h*.78),mid,mid,hi)
      garden.tri(a,b,p.clone().setY(p.y-h*.33),lo,lo,lo)
    }
    for(let j=0;j<count;j++){
      const a=rng()*tau,rad=pow(rng(),.58)
      const y=(1-rad*rad)*.74+rng()*.48-.22
      const base=ring(a,rad*r,h*y).add(p)
      const f=Math.max(.06,Math.min(.97,.37+y*.56+rng()*.34-.18-.13*sin(a)))
      const hue=f*4,k=Math.floor(hue)
      const tip=color(ramp[k]).lerp(color(ramp[k+1]),hue-k)
      const inner=tip.clone().lerp(lo,.52)
      const direction=a+.48*rng(),sz=(.13+.18*rng())*r
      const lobe=ring(direction,sz,h*(rng()*.68-.4))
      const wing=ring(direction+1.57,sz*.46)
      const top=base.clone().add(lobe)
      const root=base.clone().addScaledVector(lobe,-.53)
      const A=base.clone().add(wing),B=base.clone().sub(wing)
      garden.quad(root,A,top,B,inner,color(tip,.83),tip,tip)
      const l=top.clone().addScaledVector(wing,.52).addScaledVector(lobe,.25)
      garden.tri(A,base,l,inner,inner,color(tip,1.16))
      if(j%2)garden.tri(B,base,top.clone().addScaledVector(wing,-.58),tip,inner,tip)
    }
  }
  function pine(base:P,s:number,side:number,autumn:boolean){
    const ramp=autumn?amber:blue
    const point=(x:number,y:number,z:number)=>new V(x*side*s,y*s,z*s).add(base)
    const stem=[point(0,-1,0),point(-.5,.69,0),point(.2,1.84,-.12),point(.05,2.42,0),point(1,3.27,.1),point(1.18,4.37,0)]
    for(let i=1;i<stem.length;i++){
      const r=.69-i*.103
      garden.stroke(stem[i-1],stem[i],s*r*.78,s*(r-.07)*.84,brown,8,true)
    }
    for(let i=0;i<7;i++){
      const tip=ring(i*2.4,s*2,-.62).add(base)
      garden.stroke(stem[1],tip,.26*s,.03*s,brown)
    }
    for(let i=0;i<17;i++){
      const j=2+i%4,root=stem[j]
      const a=i*2.4
      const delta=ring(a,s*(1+rng())*(j===5?.8:1.65),s*(.31+rng()*.7))
      delta.x+=s*side*.34
      const elbow=root.clone().addScaledVector(delta,.52).sub(new V(0,.32*s,0))
      const tip=root.clone().add(delta)
      garden.stroke(root,elbow,.15*s,.094*s,brown)
      garden.stroke(elbow,tip,.11*s,.034*s,brown)
      const twig=tip.clone().add(ring(a+.87,.55*s,.32*s))
      garden.stroke(elbow,twig,.057*s,.017*s,brown,4)
      const r=s*(.62+rng()*.77)
      bush(tip,r,.58*r,ramp,87)
      bush(twig,r*.6,.48*r,ramp,48)
    }
  }
  // Embankments and distinct trees frame the outside of both play cameras.
  for(const [x,z,h,s,side,ochre] of [
    [-13.8,-10,-1.97,1.18,1,1],[9.55,-11.9,-1.46,.99,-1,0],[-10.7,11,-1.9,1.25,1,0],
    [11.97,10,-2.14,1.22,-1,1],[16,1,-.66,1.55,1,1],[-15,-1,-.73,1.2,-1,0],
    [6.7,-16,-2.6,1.25,-1,1],[-6,17,-2.15,1.1,1,1]
  ]){
    const at=new V(x,h,z)
    garden.turned(at,[[-12,3.6,0],[-2,3,0x314f61],[-.14,2.72,0x243f51],[.12,2.31,0x436853],[.18,0,0x455947]],7)
    pine(at,s,side,!!ochre)
    for(let k=0;k<8;k++)bush(ring(k*2.4,2.4,.21).add(at),.74+rng()*.58,.72,blue,48)
  }
  for(let i=0;i<150;i++){
    const a=rng()*tau
    const h=.12+.92*pow(sin(a-.1),2)
    const d=9.76+rng()*.58
    const p=ring(a,d,-.18+rng()*h*.32)
    const r=.25+rng()*.56
    bush(p,r,h*.63+rng()*.24,i%4===0?jade:blue,34)
  }
  // Ferns, flowering bank and a scatter of fallen leaves. Avoid geometry
  // anywhere above shin height inside the editing radius.
  for(let i=0;i<370;i++){
    const a=rng()*tau,r=8.79+rng()*.63
    const p=ring(a,r,.002),size=.052+rng()*.27
    if(i%2===0)bush(p,.16+size,.78*size,blue,14)
    for(let k=0;k<10;k++){
      const b=2.4*k+a,w=size*(rng()*.65+.5)
      const tip=ring(b,w*.7,w*(.45+rng())).add(p)
      const bend=ring(b,w*.31,w*.75).add(p)
      const side=ring(b+1.57,.17*w)
      const shade=color(k%2?0x387069:0x649056)
      garden.quad(p,bend.clone().sub(side),tip,bend.add(side),color(0x173b43),shade,color(shade,1.39),shade)
    }
    if(i%7===0){
      for(let j=0;j<4;j++){
        const end=p.clone().add(ring(j*1.61,.13,.15+rng()*.21))
        garden.stroke(p,end,.011,.008,color(0x426653),3)
        bush(end,.056,.043,i%14===0?amber:jade,6)
      }
    }
  }
  for(let i=0;i<342;i++){
    const a=rng()*tau,p=ring(a,8.75-pow(rng(),4)*5.23,.004)
    const s=.019+.064*rng(),b=6*rng()
    const t=ring(b,s,.003),w=ring(b+1.57,s*.4,.001)
    const c=color(i%4?0xa35f2c:0xce9653,.46+.52*rng())
    const edge=p.clone().add(w)
    garden.quad(p.clone().sub(t),edge,p.clone().add(t),p.clone().sub(w),color(c,.53),c,color(c,1.23),c)
    garden.tri(p,edge.clone().addScaledVector(t,.38),edge.clone().addScaledVector(w,1.03),color(c,.59),c,c)
  }
  const trees=garden.mesh('丹枫与苍松')
  const seconds={value:0}
  trees.material.fog=false
  trees.material.onBeforeCompile=shader=>{
    shader.uniforms.windTime=seconds
    shader.vertexShader='uniform float windTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float wave=sin(windTime*.84+position.x*.47+position.z*.31);
      transformed.x+=wave*.054*smoothstep(.45,4.4,position.y);
      transformed.z+=wave*.021*smoothstep(.45,4.4,position.y);
    `).replace('#include <color_vertex>',`
      #include <color_vertex>
      float bank=smoothstep(8.,10.,length(position.xz));
      float distanceMist=smoothstep(10.,24.,length(position.xz));
      float warm=.62+.33*smoothstep(.23,3.,position.y);
      vColor.xyz=mix(vColor.xyz*warm,vec3(.023,.061,.094),
        bank*.15+distanceMist*.62);
    `)
  }
  group.add(trees)
  return {group,update(t:number){seconds.value=t}}
}
