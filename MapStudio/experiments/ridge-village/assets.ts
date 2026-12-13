import {MeshBuilder} from './mesh.js'
import {needles} from './needles.js'
import {rng} from '../../sdk/geometry.js'
import type {XYZ} from '../../sdk/model.js'

/** Distant trees use crossed, drooping branch fans with lit tips. Only the
 * trunk blocks travel. Close-up canopies and grasses use SDK wind instead. */
function fir(id:string,name:string,seed:number,h:number,r:number,tone:number,pitch:number){
  const m=new MeshBuilder(needles()),rand=rng(seed)
  const p=(a:number,d:number,y:number):XYZ=>[Math.cos(a)*d,y,Math.sin(a)*d]
  for(let k=0;k<8;k++){
    const a=k*Math.PI/4,b=a+Math.PI/4
    m.quad(p(b,.19,0),p(a,.19,0),p(a,.02,h),p(b,.02,h),0x735a41,.81,.32)
  }
  for(let i=0;i<69;i++){
    const a=i*2.399+rand()*.7,t=i/69
    const y=h*(.275+.72*t),l=r*(.75+.36*rand())*(1-t)**.62
    const drop=l*(pitch+rand()*.25)
    const base=p(a,0,y),tip=p(a,l,y-drop+.19),u=p(a,.43*l,y+.24-drop*.3)
    const shade=(.51+rand()*.78)*(.9+.42*t)
    for(const s of [-1,1]){
      const v=p(a+s*.58,l*(.48+.16*rand()),y-drop*.69-rand()*.33)
      const w=p(a+s*.21,l*(.89+.15*rand()),y-drop-rand()*.43)
      const edge=s<0?0:1
      m.tri(base,u,v,tone,[.16,shade,shade*.74],[.01,.5,.43,.5,.29,edge])
      m.tri(u,w,v,tone,[shade,shade*1.26,shade*.74],[.43,.5,.86,edge*.7+.15,.29,edge])
      m.tri(u,tip,w,tone,[shade,shade*1.42,shade*1.26],[.43,.5,.99,.5,.86,edge*.7+.15])
      const inner=p(a+s*.27,l*.48,y-drop*.67-.56)
      m.tri(base,inner,u,tone,[.18,shade*.74,shade],[.01,.5,.27,edge,.43,.5])
    }
  }
  return m.pack(id,name,'原创建模 · assets.ts / fir',.24)
}

/** Shallow upturned eaves. Each course follows a continuous catenary-like
 * profile, with a bead on every tile seam and a copper strip at each end. */
function cap(){
  const m=new MeshBuilder(),d=1.28,n=52,rand=rng(2715)
  for(const side of [-1,1]){
    const p=(u:number,v:number,k=0):XYZ=>[u*(4.76+.34*v),.58*(1-v)**2+.67*u**6*(.77+.23*v)+k,side*d*v]
    for(let i=0;i<n;i++){
      const u=i*2/n-1,U=(i+1)*2/n-1,c=rand()>.54?0x46535c:0x3b484e
      for(let j=0;j<6;j++){
        const a=j/6,b=(j+1)/6
        m.quad(p(u,a),p(u,b),p(U,b),p(U,a),c,.71,1)
        m.quad(p(u,a),p(u,a,.049),p(u,b,.049),p(u,b),0x343a3d)
        m.quad(p(u,a,.049),p(u+.011,a,.049),p(u+.011,b,.049),p(u,b,.049),0x657475)
        m.quad(p(u+.011,a,.049),p(u+.011,a),p(u+.011,b),p(u+.011,b,.049),0x39404a)
        if(i===0||i===n-1){
          const x=i===0?u:U
          m.quad(p(x,a,-.29),p(x,b,-.29),p(x,b,.15),p(x,a,.15),0x424244)
        }
      }
      m.quad(p(u,1,-.21),p(U,1,-.21),p(U,1),p(u,1),0x343c43,.63,.94)
      m.quad(p(u,1,-.21),p(U,1,-.21),p(U,0,-.51),p(u,0,-.51),0x632e20,.74,.41)
      m.quad(p(u,.08),p(U,.08),p(U,.08,.22),p(u,.08,.22),0x4a5558)
      m.quad(p(u,.08,.22),p(U,.08,.22),p(U,0,.22),p(u,0,.22),0x767976)
    }
  }
  return m.pack('tile_cap','青瓦飞檐','原创建模 · assets.ts / cap')
}

/** Cloth with seams and woven diamonds, modelled on both faces. */
function silk(){
  const m=new MeshBuilder()
  const n=24,h=78
  const p=(i:number,j:number):XYZ=>{
    const u=i/n-.5,t=j/h
    return [u*.97+.14*t*t,2.86*(1-t)+.38*Math.abs(2*u)*t**5,
      .079*Math.sin(15*u+3*t)+.037*Math.sin(t*17-u*3)+t*t*.26]
  }
  for(let j=0;j<h;j++)for(let i=0;i<n;i++){
    const u=Math.abs(i+.5-n/2),v=Math.abs(j+.5-h*.37)
    const a=u+v*.69
    const trim=u===10.5||j===63||j===66||j===4||a>=7&&a<8||a<3.2||u===.5&&v<15
    const c=trim?0xfdd591:u>=11||j>=67?0x6b2320:0xc72e1e
    m.quad(p(i,j+1),p(i+1,j+1),p(i+1,j),p(i,j),c,.9+.085*Math.sin(i*2+j*9))
  }
  return m.pack('silk','驿站菱纹红幡','原创建模 · assets.ts / silk')
}
export async function assets(){
  const packed=await Promise.all([fir('fir_d','山地铁杉',123,12,2.65,0x436960,.28),
    fir('fir_h','岭上青松',852,9,2.3,0x697544,.12),cap(),silk()])
  return {items:packed.map(p=>p.asset),media:new Map(packed.map(p=>[p.asset.hash,p.blob]))}
}
