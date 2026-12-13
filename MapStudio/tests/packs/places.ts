// Test content only. Two hand-authored layouts to assemble from the very same library.
import {type Placement} from '../../app/packs/core.js'
import {type View,type XYZ,type Surface} from '../../sdk/index.js'
export type Example={id:string,title:string,ground:Surface,story:string,
  parts:Placement[],cameras:{name:string,view:View}[]}
function example(id:string,title:string,ground:Surface,story:string,eye:XYZ,back:XYZ){
  const camera=(name:string,eye:XYZ,target:XYZ,fov=48)=>({name,view:{eye,target,fov,aspect:16/9}})
  const e:Example={id,title,ground,story,parts:[],cameras:[
    camera('全景',eye,[0,1.37,0]),camera('背面',back,[0,1.6,-.8]),
    camera('近看',[1.86,1.74,5.84],[.3,1.67,2.52],63),
    camera('里面',[0,1.77,.18],[0,1.42,-2.88],82),
  ]}
  const add=(key:string,x:number,y:number,z:number,yaw=0)=>
    e.parts.push({key,at:[x,y,z],yaw,id:id+'_'+e.parts.length})
  return {e,add}
}
const sides=[-1,1],bays=[-3,0,3]
function market(){
  const {e,add}=example('market','花市茶亭','paving','石廊前摆花，木亭内卖茶。穿过廊下，能从另一侧的小门离开。',[9,6,14],[-9,5,-13])
  for(const x of bays)for(const s of sides){
    add('timber-deck',x,0,s*1.5)
    add('timber-roof',x,3.18,s*1.5,s===1?0:180)
  }
  for(const s of sides){
    for(const z of [-1.5,1.5])add('timber-window',s*4.5,.18,z,s*90)
    add('timber-gable',s*4.5,3.18,0,s*90)
    for(const t of sides)add('timber-post',s*4.5,.18,3*t)
    add('timber-window',s*3,.18,3)
    add('timber-wall',s*3,.18,-3,180)
    add('court-awning',s*3,2.29,3.81)
    add('court-planter',s*3.61,0,4.17)
    add('court-planter',s*2.25,0,3.93)
    add('timber-lantern',s*1.25,2.16,3.33)
    add('timber-stall',s*3.19,.18,-.4,-s*90)
    add('timber-lantern',s*1.24,2.15,-2.33)
    add('court-floor',s*6,0,1.5)
    add('court-floor',s*6,0,-1.5)
    add('court-arc',s*6,.18,3)
    add('court-column',s*7.39,.18,-2.89)
    add('court-rail',s*7.39,.18,1.5,s*90)
    add('court-twin',s*6,.18,-3,180)
    add('court-awning',s*6,2.44,2.18,180)
  }
  add('timber-gate',0,.18,3)
  add('timber-beam',0,2.72,3.17)
  add('timber-gate',0,.18,-3,180)
  add('court-basin',0,0,-5.29)
  add('court-planter',-2.81,0,-3.96)
  add('court-planter',2.81,0,-3.96)
  add('timber-beam',0,2.72,-2.51)
  add('timber-curtain',-3,2.1,-2.77)
  add('court-planter',1.53,.18,-1.91)
  return e
}
function yard(){
  const {e,add}=example('yard','港口检修间','concrete','穿过警示门，在通风窗下修理卷盘。外侧短梯通向吊装平台。',[-10,6.6,14],[11,6,-12])
  for(const x of bays){
    for(const s of sides){
      add('foundry-deck',x,0,s*1.5)
      add('foundry-roof',x,3.18,s*1.5)
    }
    add('foundry-window',x,.18,-3,180)
    add('foundry-truss',x,2.64,0)
    add('foundry-rail',x,3.5,-2.87)
  }
  for(const s of sides){
    add('foundry-wall',s*3,.18,3)
    add('foundry-window',s*4.5,.18,1.5,90*s)
    add('foundry-wall',s*4.5,.18,-1.5,90*s)
    for(const z of [-3,0,3])add('foundry-post',s*4.5,.18,z)
    add('foundry-bench',s*2.85,.18,-2.34)
    add('foundry-reel',s*2.7,.18,1.55,90*s)
    add('timber-deck',s*3,0,4.5)
    add('foundry-reel',s*3.72,.18,4.06)
    add('foundry-reel',s*2.35,.18,4.41,90)
  }
  add('foundry-portal',0,.18,3)
  add('foundry-bench',0,.18,-2.33)
  add('foundry-reel',1.64,.18,-1.23,-25)
  add('foundry-hoist',-2.65,.18,-.39)
  add('foundry-truss',0,2.64,3.18)
  for(const z of [1.5,-1.5]){
    add('foundry-deck',-6.15,.9,z)
    for(const sx of [-1,1])add('foundry-rail',-6.15+sx*1.43,1.08,z,90)
    add('foundry-deck',-6.15,.72,z)
    for(const s of sides)add('court-stair',-6.15,0,z+s*.685,s===1?0:180)
  }
  add('foundry-stair',-6.15,0,3.9)
  add('foundry-hoist',-6.15,1.08,-1.86)
  add('foundry-reel',-5.66,1.08,.18)
  add('foundry-rail',-6.15,1.08,-2.86)
  add('timber-deck',6,0,-1.5)
  add('timber-deck',6,0,1.5)
  add('foundry-hoist',6,.18,1.44,180)
  add('foundry-reel',6.28,.18,-1.73)
  return e
}
export const examples=[market(),yard()]
