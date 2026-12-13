/** Test content only. Use the authored viewport and the same Session contract
 * as the workbench. No image-specific placement rule belongs in the SDK. */
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {strFromU8,unzipSync} from 'fflate'
import {PerspectiveCamera,Vector3} from 'three'
import {Session,arrangeOn,compile,nodeSchema,propBox,rotate} from '../sdk/index.ts'

export const size=[1280,800]
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const sets=[
  {source:'table-start02/bare',host:'desk',title:'秋谷写生',yaw:32,stretch:[1.04,1,1],
    sky:{hour:15.3,azimuth:36,haze:.14,season:'autumn',wet:0},
    pieces:[['jar',-12],['books',78,12],['vase',9],['bowl',-20]],views:[[11,23,40],[-15,27,39]]},
  {source:'table-legacy02/bare',host:'teatable',title:'山舍夜宿',at:[1.45,-4.35],yaw:-12,stretch:[1.49,1,.87],
    sky:{hour:16.6,azimuth:74,haze:.18,season:'summer',exposure:.23},
    light:[-.93,2.23,.38,4.3,'#ffcc94'],
    pieces:[['bag',7,1],['lanternOil',-24],['books',-73,0]],views:[[-11,18,44],[9,24,43]]},
  {source:'dock-portal02/reopened',host:'desk',title:'码头检修',at:[-23.6,27.6],yaw:-13,stretch:[1.13,1,1.26],
    sky:{hour:11.3,azimuth:296,haze:.12,season:'spring',exposure:.14},
    light:[.93,2.5,-.48,5.8,'#ffe0b8'],
    pieces:[['boxes',-16],['lanternOil',22],['switchbox',12]],views:[[13,21,39],[-8,25,42]]},
  {source:'grade-coast/port/grade',host:'desk',title:'海岸旧货',at:[-21,12],yaw:-82,stretch:[1.42,1,1.14],
    sky:{hour:10.8,azimuth:128,haze:.18,wet:.1,season:'summer',warmth:.05},
    pieces:[['chest',9],['lantern',-16],['plant',32]],views:[[-8,17,41],[12,21,43]]},
]

// Fit both cameras to measured geometry. These coarse projected bounds do
// not enter the labels, which always come from the visible ID raster.
function makeView(site,host,children,[skew,pitch,fov],rear){
  const corners=[]
  for(const n of children){
    const obj=site.byId.get(n.id),b=propBox(obj,site.library.get(n.body.asset))
    for(const u of [-1,1])for(const v of [-1,1])for(const y of [b.low,b.high]){
      const [x,z]=rotate([u*b.half[0],v*b.half[1]],b.yaw)
      corners.push(new Vector3(b.center[0]+x,y,b.center[1]+z))
    }
  }
  const c=new Vector3()
  for(const k of ['x','y','z']){
    const values=corners.map(p=>p[k])
    c[k]=(Math.min(...values)+Math.max(...values))/2
  }
  const aspect=size[0]/size[1],cam=new PerspectiveCamera(fov,aspect,.07,3000)
  const a=pitch*Math.PI/180,[x,z]=rotate([0,Math.cos(a)],host.rotation[1]+skew+(rear?180:0))
  const axis=new Vector3(x,Math.sin(a),z)
  let lo=.2,hi=12
  for(let i=0;i<28;i++){
    const d=(lo+hi)/2
    cam.position.copy(c).addScaledVector(axis,d);cam.lookAt(c);cam.updateMatrixWorld()
    const fits=corners.every(p=>{
      const v=p.clone().project(cam)
      return Math.abs(v.x)<.865&&Math.abs(v.y)<.79&&Math.abs(v.z)<1
    })
    if(fits)hi=d
    else lo=d
  }
  assert.ok(hi<12)
  return {eye:c.clone().addScaledVector(axis,hi).toArray(),target:c.toArray(),fov,aspect}
}

export async function fixtures(root){
  const result=[]
  for(const [index,set] of sets.entries()){
    const bytes=await readFile(join(root,set.source+'.zaojing'))
    const file=unzipSync(bytes,{filter:f=>f.name==='world.json'})
    const s=new Session(JSON.parse(strFromU8(file['world.json'])))
    assert.equal(s.world.assets.length,0)
    const original=s.world,prior=original.nodes.find(n=>n.body.asset===set.host)
    const base=prior??nodeSchema.parse({id:'counter',name:'陈列桌',body:{kind:'prop',asset:set.host}})
    const [x,z]=set.at??[base.position[0],base.position[2]]
    const host={...base,position:[x,base.position[1],z],rotation:[0,set.yaw,0],scale:set.stretch}
    const setup=[{op:'info',values:{title:set.title,story:'',cameras:[]}},{op:'sky',values:set.sky},
      ...original.boards.map(b=>({op:'removeBoard',id:b.id})),
      ...original.nodes.filter(n=>n.rest===host.id||n.body.asset==='lanternOil'||n.body.kind==='light'||
        (set.source.startsWith('table-legacy')&&n.body.asset==='bag')).map(n=>({op:'delete',id:n.id})),
      {op:prior?'replace':'insert',node:host}]
    if(set.light){
      const [dx,dy,dz,power,color]=set.light
      setup.push({op:'insert',node:{id:'fill',name:'室内照明',position:[x+dx,dy,z+dz],
        body:{kind:'light',power,color,distance:6}}})
    }
    const prep=s.propose(setup,'布置背景')
    assert.ok(compile(prep.world).byId.has(host.id))
    assert.equal(s.world,original)
    s.approve(prep.id)
    const empty=s.world,scene=compile(empty)
    const children=set.pieces.map(([asset,yaw,variant=0],i)=>{
      const entry=scene.library.get(asset)
      return nodeSchema.parse({id:'piece_'+i,name:entry.name,rotation:[0,yaw,0],body:{kind:'prop',asset,variant,solid:entry.solid}})
    })
    const placed=arrangeOn(scene,host.id,children,'row')
    const ops=placed.map(node=>({op:'insert',node}))
    const first=s.propose(ops,'预览摆件')
    const preview=compile(first.world)
    assert.deepEqual(first.diff.added,children.map(n=>n.id))
    assert.deepEqual(first.diff.modified,[])
    assert.equal(s.world,empty)
    s.discard(first.id)
    assert.equal(s.world,empty)
    const second=s.propose(ops,'重新预览摆件')
    assert.deepEqual(second.world,first.world)
    s.approve(second.id)
    const site=compile(new Session(JSON.parse(JSON.stringify(s.world))).world)
    for(const n of children){
      assert.deepEqual(site.byId.get(n.id),preview.byId.get(n.id))
      assert.equal(site.byId.get(n.id).rest,host.id)
    }
    const views=set.views.map((v,i)=>makeView(site,site.byId.get(host.id),children,v,!!i))
    const cameras=s.propose([{op:'info',values:{cameras:views.map((view,i)=>({name:i?'后方':'正面',view}))}}])
    assert.deepEqual(compile(cameras.world).objects,site.objects)
    s.approve(cameras.id)
    const shots=views.map((view,i)=>({key:String(index*2+i+1).padStart(2,'0'),time:2.25,view}))
    result.push({source:set.source,sha256:digest(bytes),empty,world:s.world,host:host.id,children,shots})
  }
  assert.equal(result.length,4)
  assert.ok(new Set(result.flatMap(r=>r.children.map(n=>n.body.asset))).size>=10)
  return result
}
