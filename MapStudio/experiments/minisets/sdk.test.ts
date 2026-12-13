import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import {Session,blank,nodeSchema,rotate,readWorld,type World,type XZ,type Node} from '../../sdk/index.js'
import {buildAssembly,AssemblyBook} from '../../sdk/assembly-query.js'
import {adjust,byWords,capture,groupHere,miniSite,placeCard,putProp,readCard,splitHere,stage,type Plan} from './sdk.js'
const site=(s:Session)=>miniSite(s.world)
const commit=(s:Session,p:Plan)=>s.approve(stage(s,p).id)
const ids=(s:Session)=>s.world.nodes.map(n=>n.id)
const add=(s:Session,a:string,p:XZ=[0,0],parent?:string)=>commit(s,putProp(site(s),a,p,0,parent)).nodes.at(-1)!
function setup(){
  const s=new Session(blank())
  const table=add(s,'teatable')
  add(s,'jar',[0,0],table.id)
  add(s,'bowl',[0,0],table.id)
  add(s,'stool',[1.38,0])
  return s
}
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b)
const captureAll=(s:Session)=>capture(site(s),ids(s),'桌边')
test('原地组装与拆分只改归属，保存卡无写操作，换序、过期、放弃和撤销重做',()=>{
  const s=setup(),before=s.world, keys=ids(s)
  const samePose=(w:World)=>assert.deepEqual(w.nodes.map(n=>({...n,group:''})),before.nodes)
  const p=groupHere(site(s),keys,'甲')
  const draft=stage(s,p)
  assert.equal(s.world,before)
  assert.throws(()=>stage(s,p),/当前预览/)
  assert.equal(s.preview,draft)
  s.discard(draft.id)
  assert.throws(()=>s.approve(draft.id),/过期/)
  const grouped=commit(s,p)
  samePose(grouped)
  assert.throws(()=>stage(s,p),/变化/)
  assert.throws(()=>adjust(site(s),keys[0],[1,0]),/拆开/)
  const card=capture(site(s),keys.slice().reverse(),'乙')
  assert.equal(s.world,grouped)
  assert.throws(()=>capture(site(s),keys.slice(0,3),'乙'),/完整/)
  assert.deepEqual(readCard(JSON.parse(JSON.stringify(card))),card)
  samePose(commit(s,splitHere(site(s),keys[2])))
  const u=s.undo()
  assert.equal(s.world.nodes[0].group,'')
  assert.equal(s.approve(u.id),grouped)
  samePose(s.approve(s.redo().id))
  assert.throws(()=>stage(s,byWords(site(s),keys[1],'左转 15 度')),/间距/)
  commit(s,byWords(site(s),keys[1],'向南 8 厘米'))
  commit(s,byWords(site(s),keys[1],'左转 15 度'))
  assert.equal(s.world.nodes[1].rotation[1],15)
  assert.deepEqual(s.world.nodes[0],before.nodes[0])
  assert.throws(()=>byWords(site(s),keys[1],'向东 3 米 再向西 1 米'))
})
test('非均匀缩放底座、反向旋转和换位，保留内高与局部坐标，组之间不串联',()=>{
  const s=new Session(blank())
  const first=add(s,'desk'),table={...first,scale:[1.25,1.8,.95],rotation:[0,34,0]}
  s.approve(s.propose([{op:'replace',node:nodeSchema.parse(table)}]).id)
  add(s,'lanternOil',[0,0],first.id)
  add(s,'crate',[3,0])
  s.approve(s.propose([{op:'insert',node:{id:'lit',name:'灯',body:{kind:'light'},snap:'absolute',position:[.2,2.3,0]}}]).id)
  const src=site(s),card=captureAll(s),raw=JSON.stringify(card)
  const d=new Session({...blank(),terrain:{form:'hills',relief:.13,span:96}})
  for(const [x,yaw] of [[-10,90],[0,-90],[10,177.5]]){
    const p=placeCard(site(d),card,[x,3],yaw)
    const prev=d.world
    commit(d,p)
    assert.deepEqual(d.world.nodes.slice(0,prev.nodes.length),prev.nodes)
    const view=site(d),a=src.byId.get(first.id)!,b=view.byId.get(p.ids[0])!
    for(const [i,n] of s.world.nodes.entries()){
      const from=src.byId.get(n.id)!,to=view.byId.get(p.ids[i])!
      const [dx,dz]=rotate([from.position[0]-a.position[0],from.position[2]-a.position[2]],yaw)
      near(to.position[0]-b.position[0],dx);near(to.position[2]-b.position[2],dz)
      near(to.position[1]-b.position[1],from.position[1]-a.position[1])
      near(to.rotation[1],from.rotation[1]+yaw)
      if(n.rest)assert.equal(to.rest,b.id)
    }
  }
  assert.equal(new Set(d.world.nodes.map(n=>n.group)).size,3)
  assert.equal(JSON.stringify(card),raw)
  const prev=d.world
  commit(d,splitHere(site(d),ids(d)[4]))
  commit(d,byWords(site(d),ids(d)[5],'向东 2 厘米'))
  assert.deepEqual(d.world.nodes.filter((_,i)=>i<4||i>=8),prev.nodes.filter((_,i)=>i<4||i>=8))
  const a=miniSite(prev).byId.get(ids(d)[5])!,b=site(d).byId.get(ids(d)[5])!
  near(b.position[0]-a.position[0],.02);near(b.position[2],a.position[2])
  assert.throws(()=>stage(d,adjust(site(d),b.id,[10,0])))
  assert.ok(!d.preview)
})
test('缺失底座、漏选子件、路径、残组、锁定、散布与缺素材拒绝，原地不改',()=>{
  const s=setup(),base=s.world
  for(const list of [[1,2],[0,3]])assert.throws(()=>capture(site(s),list.map(i=>ids(s)[i]),'卡'),/承托/)
  const alter=(delta:Partial<Node>)=>new Session({...base,nodes:base.nodes.map((n,i)=>i===3?{...n,...delta}:n)})
  assert.throws(()=>captureAll(alter({locked:true})),/锁定/)
  assert.throws(()=>captureAll(alter({group:'他人组'})),/不同组/)
  assert.throws(()=>capture(site(s),['unknown',ids(s)[0]],'卡'),/提取/)
  const k=ids(s)[3]
  const anchor=new Session({...base,nodes:[{id:'road',name:'路',body:{kind:'path',points:[[0,3],[5,3]]}},
    ...base.nodes.map(n=>n.id===k?{...n,anchor:{path:'road',side:2,t:.4}}:n)]})
  assert.throws(()=>capture(site(anchor),ids(s),'卡'),/路径/)
  const bad=structuredClone(captureAll(s))
  bad.nodes[1].rest='lost'
  assert.throws(()=>readCard(bad),/支撑/)
  assert.equal(s.world,base)
  const guard=alter({locked:true})
  assert.throws(()=>groupHere(site(guard),ids(guard),'甲'))
  assert.ok(!guard.preview)
})
test('自有模型只随已核验文件迁移，拒绝冲突和缺失，保留显式与程序变体',()=>{
  const asset={id:'own',name:'自有',hash:'a'.repeat(64),height:1,radius:.3,source:'个人',license:'自有'}
  const s=new Session({...blank(),assets:[asset]})
  add(s,'own');add(s,'pine',[3,0])
  const card=captureAll(s),target=new Session(blank()),verified=new Set([asset.hash])
  assert.throws(()=>placeCard(site(target),card,[0,0]),/核验/)
  const occupied=new Session({...blank(),assets:[{...asset,height:3}]})
  assert.throws(()=>placeCard(site(occupied),card,[0,0],0,verified),/不同/)
  commit(target,placeCard(site(target),card,[0,0],120,verified))
  assert.deepEqual(target.world.assets,s.world.assets)
  assert.deepEqual(target.world.nodes[1].body,card.nodes[1].body)
  const bad=structuredClone(card);bad.assets=[]
  assert.throws(()=>readCard(bad),/找不到/)
})
test('拒绝出界、重叠、陡坡、水下，失败没有残留提案和历史',()=>{
  const c=captureAll(setup()),s=new Session(blank())
  commit(s,placeCard(site(s),c,[0,0]))
  const old=s.world
  for(const at of [[0,0],[59.7,0]] as XZ[])assert.throws(()=>stage(s,placeCard(site(s),c,at)),/一起|边缘/)
  assert.ok(!s.preview);assert.equal(s.world,old);assert.equal(s.history.length,1)
  for(const terrain of [{water:1},{form:'hills',relief:40,span:24}]){
    const d=new Session({...blank(),terrain})
    assert.throws(()=>stage(d,placeCard(site(d),c,[0,0])),/地面|悬空|水/)
    assert.ok(!d.preview);assert.equal(d.revision,0)
  }
})
test('拼造型配方、独立碰撞不能被当成散件复制，外侧放卡保留原配方',()=>{
  const book=new AssemblyBook(blank())
  const part=buildAssembly(book.walking(),{points:[[-3,0],[3,0]]})
  book.session.approve(book.stage(part,'墙').id)
  const {world,manifest}=book.save(),source=miniSite(world,manifest)
  assert.throws(()=>capture(source,part.nodes.slice(0,2).map(n=>n.id),'片段'),/拼造型/)
  const card=captureAll(setup())
  const s=new Session(world),view=miniSite(s.world,manifest)
  assert.throws(()=>stage(s,placeCard(view,card,[.7,0]),manifest),/拼装|结构/)
  s.approve(stage(s,placeCard(view,card,[0,6]),manifest).id)
  assert.deepEqual(new AssemblyBook(s.world,manifest).save().manifest,manifest)
})
const out=process.env.MAP_DIST
for(const file of ['pattern-ui03/garden','workshop/mountain']){
  const path=out&&join(out,'../../'+file+'.zaojing')
  test('只读交叉测试 '+file,{skip:!path||!existsSync(path)},()=>{
    const files=unzipSync(readFileSync(path!))
    const s=new Session(readWorld(JSON.parse(strFromU8(files['world.json']))))
    const before=s.world
    const source=new Session(blank())
    const desk=add(source,'desk')
    add(source,'lanternOil',[0,0],desk.id)
    add(source,'books',[0,0],desk.id)
    const card=captureAll(source),rows=[]
    const from=site(s)
    for(const yaw of [90,-90]){
      const failures=new Set<string>()
      for(const x of [-3,3,-1,1,-5,5,0,-7,7]){
        let ok=false
        for(const z of [0,3,6,9,12,-3,-6,15]){
          try{
            const p=placeCard(from,card,[x,z],yaw)
            const d=stage(s,p)
            assert.deepEqual(d.world.nodes.slice(0,before.nodes.length),before.nodes)
            const view=miniSite(d.world)
            const poses=p.ids.map(id=>view.byId.get(id)!.position)
            s.discard(d.id)
            rows.push({x,z,yaw,poses,original:before.nodes.length,notes:p.notes})
            ok=true;break
          }catch(e){failures.add((e as Error).message);if(s.preview)throw e}
        }
        if(ok)break
      }
      if(rows.length!==(yaw===90?1:2))throw Error([...failures].join(' / '))
    }
    assert.equal(s.world,before)
    writeFileSync(join(out!,'../'+file.split('/')[1]+'.json'),JSON.stringify(rows,null,2))
    console.log(file,rows)
  })
}

test('多层承托倒序保存、重开、移动根件，所有下级跟随且不丢归属',()=>{
  const asset={id:'tier',name:'承托块',hash:'c'.repeat(64),height:1,radius:.75,source:'test',license:'test',
    bounds:{width:1,depth:1,low:0},tops:[{center:[0,1,0],width:1,depth:1}]}
  const s=new Session({...blank(),assets:[asset],nodes:[
    {id:'base',name:'基座',body:{kind:'prop',asset:'tier',height:1.5}},
    {id:'mid',name:'中层',rest:'base',position:[0,1,0],snap:'absolute',body:{kind:'prop',asset:'tier',height:.8}},
    {id:'top',name:'上层',rest:'mid',position:[0,1,0],snap:'absolute',body:{kind:'prop',asset:'tier',height:.35}},
  ]})
  const card=capture(site(s),['top','mid','base'],'三层')
  const d=new Session(blank())
  commit(d,placeCard(site(d),JSON.parse(JSON.stringify(card)),[5,3],-122,new Set([asset.hash])))
  const [top,mid,base]=ids(d)
  const check=(x:number)=>{
    const view=site(d)
    near(view.byId.get(top)!.position[1],2.3)
    near(view.byId.get(top)!.position[0],x)
    assert.equal(view.byId.get(top)!.rest,mid)
    assert.equal(view.byId.get(mid)!.rest,base)
  }
  check(5)
  commit(d,splitHere(site(d),mid))
  commit(d,adjust(site(d),base,[1.25,0],30))
  check(6.25)
  d.approve(d.propose([{op:'lock',id:top,value:true}]).id)
  assert.throws(()=>adjust(site(d),base,[1,0]),/锁定/)
})
test('保存卡冻结程序模型的可见变体，反序输入不改变物件的世界朝向',()=>{
  const s=new Session({...blank(),nodes:[
    {id:'sprout',name:'树',body:{kind:'prop',asset:'birch'},rotation:[0,-27,0]},
    {id:'leaf',name:'树',body:{kind:'prop',asset:'birch',variant:1},position:[5,0,0]},
  ]})
  const c=capture(site(s),['leaf','sprout'],'林木')
  const variants=c.nodes.map(n=>n.body.kind==='prop'?n.body.variant:undefined)
  assert.equal(variants[0],1)
  assert.equal(typeof variants[1],'number')
  const d=new Session(blank())
  commit(d,placeCard(site(d),c,[4,9],180))
  assert.deepEqual(d.world.nodes.map(n=>n.body),c.nodes.map(n=>n.body))
  assert.deepEqual(d.world.nodes[1].rotation,[0,153,0])
})
