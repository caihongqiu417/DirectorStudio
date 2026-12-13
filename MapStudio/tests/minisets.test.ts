import assert from 'node:assert/strict'
import test from 'node:test'
import {arrangeOn,blank,compile,interpret,nodeSchema,Session,type NewNode,type World} from '../sdk/index.js'
import {AssemblyBook,buildAssembly} from '../sdk/assembly-query.js'
import {capture,captureIds,groupHere,isMiniGroup,miniSite,placeCard,readCard,renameCard,
  splitHere,stage,type Plan} from '../sdk/minisets/index.js'

const table:NewNode={id:'table',name:'桌',group:'家具',body:{kind:'prop',asset:'teatable'}}
const jar:NewNode={id:'jar',name:'壶',group:'器具',body:{kind:'prop',asset:'jar'},rest:'table',
  position:[0,.8,0],snap:'absolute'}
const seat:NewNode={id:'seat',name:'凳',group:'家具',body:{kind:'prop',asset:'stool'},position:[3,0,0]}
const siteOf=(nodes:NewNode[])=>miniSite(new Session({...blank(),nodes}).world)
const deskCard=()=>capture(siteOf([jar,table]),['jar','table'],'桌边')
const commit=(session:Session,p:Plan)=>session.approve(stage(session,p).id)
const saved=(w:World)=>readCard(JSON.parse(JSON.stringify(w)))
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b)

test('点桌上任意一件都带齐承托链，同类家具不受影响，原地组装不能覆盖分类',()=>{
  const site=siteOf([jar,seat,table]),before=JSON.stringify(site.world)
  const ids=captureIds(site,['jar','jar'])
  assert.deepEqual(ids,['jar','table'])
  assert.deepEqual(captureIds(site,['table']),ids)
  assert.throws(()=>capture(site,['table'],'漏件'),/承托/)
  assert.throws(()=>groupHere(site,ids,'混合'),/不同组/)
  const c=capture(site,ids,'茶桌')
  assert.deepEqual(c.nodes.map(n=>n.id),ids)
  assert.equal(c.nodes[0].rest,'table')
  assert.equal(JSON.stringify(site.world),before)
  assert.throws(()=>captureIds(siteOf([table,{...jar,locked:true}]),['table']),/锁定/)
  assert.throws(()=>captureIds(siteOf([table,{...jar,visible:false}]),['table']),/可见/)
  assert.throws(()=>captureIds(siteOf([{id:'house',name:'店',body:{kind:'building'}}]),['house']),/建筑/)
  assert.throws(()=>captureIds(site,[]))
})

test('跨越两组的承托能完整追溯，后加的桌面物件不妨碍拆组',()=>{
  const a='小组 · 甲 #set_1000000000000000',b='小组 · 乙 #set_2000000000000000'
  const pair=siteOf([{...table,group:a},{...jar,group:b},{...seat,group:b},
    {...seat,id:'end',group:a,position:[-3,0,0]}, {...seat,id:'extra',position:[7,0,0]}])
  assert.deepEqual(captureIds(pair,['end']),['table','jar','seat','end'])
  assert.throws(()=>capture(pair,['table','jar','seat'],'漏选'),/完整/)
  const s=new Session(deskCard()),before=miniSite(s.world)
  const bowl=arrangeOn(before,'table',[nodeSchema.parse({id:'add',name:'碗',body:{kind:'prop',asset:'bowl'}})])[0]
  const withBowl=s.approve(s.propose([{op:'insert',node:bowl}]).id)
  const site=miniSite(withBowl)
  assert.deepEqual(captureIds(site,['jar']),['jar','table','add'])
  const split=splitHere(site,'jar')
  assert.deepEqual(split.ids,['jar','table'])
  const world=commit(s,split)
  assert.deepEqual(world.nodes,withBowl.nodes.map(n=>({...n,group:''})))
  assert.equal(world.nodes.at(-1)!.rest,'table')
})

test('单件卡改名、另存、重开均保留身份，放入新工程后是独立物件',()=>{
  const src=siteOf([seat]),card=capture(src,['seat'],'凳')
  const renamed=renameCard(saved(card),'  门前 #1  ')
  assert.equal(renamed.title,'门前 #1')
  assert.equal(renamed.id,card.id)
  assert.equal(renamed.nodes[0].id,card.nodes[0].id)
  assert.equal(renamed.nodes[0].group,'小组 · 门前 #1 '+card.nodes[0].group.split(' ').at(-1))
  assert.throws(()=>renameCard(card,' '),/名字/)
  assert.throws(()=>renameCard(card,'甲\u2028乙'),/名字/)
  assert.throws(()=>readCard(src.world))
  assert.throws(()=>readCard({...card,cameras:[{name:'另存机位',view:{eye:[0,1,1],target:[0,0,0],fov:60,aspect:1}}]}),/工程/)
  const s=new Session(blank())
  const p=placeCard(miniSite(s.world),saved(renamed),[1,-3],35)
  const placed=commit(s,p).nodes[0]
  assert.equal(placed.group,'')
  assert.deepEqual(placed.position,[1,0,-3])
  assert.deepEqual(placed.rotation,[0,35,0])
  assert.notEqual(placed.id,'seat')
})

test('调整试放保留新编号，重新放一份互相独立，违例时不干扰正在看的版本',()=>{
  const card=deskCard(),s=new Session(blank()),site=miniSite(s.world)
  const p=placeCard(site,card,[-5,0])
  const review=stage(s,p)
  assert.throws(()=>stage(s,p),/当前预览/)
  const copy=new Session(s.world)
  const next=placeCard(miniSite(copy.world),saved(card),[-4,1],-90,undefined,p)
  assert.deepEqual(next.ids,p.ids)
  const revised=stage(copy,next)
  assert.equal(revised.world.nodes[0].group,review.world.nodes[0].group)
  assert.equal(revised.world.nodes[0].rest,p.ids[1])
  assert.deepEqual(revised.world.nodes[1].position,[-4,0,1])
  assert.equal(s.preview,review)
  assert.equal(s.world.nodes.length,0)
  assert.throws(()=>placeCard(site,renameCard(card,'新名称'),[0,0],0,undefined,p),/变化/)
  assert.throws(()=>placeCard(site,card,[0,0],0,undefined,{...p}),/变化/)
  const old=s.approve(review.id),site2=miniSite(old)
  assert.throws(()=>placeCard(site2,card,[4,0],0,undefined,p),/变化/)
  assert.throws(()=>stage(s,placeCard(site2,card,[-5,0])),/一起/)
  assert.ok(!s.preview)
  assert.equal(s.world,old)
  const second=placeCard(site2,card,[4,0],155)
  const twice=commit(s,second)
  assert.equal(new Set(twice.nodes.map(n=>n.id)).size,4)
  assert.equal(new Set(twice.nodes.map(n=>n.group)).size,2)
  assert.deepEqual(captureIds(miniSite(twice),[second.ids[0]]),second.ids)
  assert.deepEqual(commit(s,splitHere(miniSite(twice),second.ids[0])).nodes.slice(0,2),old.nodes)
})

test('各自落地只改变底座高度，保留桌上相对尺寸，不猜悬挂物挂在哪',()=>{
  const step:NewNode={id:'step',name:'台',body:{kind:'shape',walkable:true,width:2,depth:2,height:.3}}
  const src=siteOf([step,{...table,position:[0,.3,0]},jar,seat])
  const card=capture(src,captureIds(src,['seat','jar']),'台阶')
  const s=new Session(blank()),flat=miniSite(s.world)
  assert.throws(()=>placeCard(flat,card,[0,0]),/各自落地/)
  const p=placeCard(flat,card,[0,0],-30,undefined,undefined,'surface')
  const result=miniSite(commit(s,p))
  close(result.byId.get(p.ids[0])!.position[1],0)
  close(result.byId.get(p.ids[1])!.position[1],.8)
  close(result.byId.get(p.ids[2])!.position[1],0)
  const uneven=new Session({...blank(),nodes:[{...step,position:[3,0,0]}]})
  const q=placeCard(miniSite(uneven.world),card,[1.5,0],0,undefined,undefined,'surface')
  const flipped=miniSite(commit(uneven,q))
  close(flipped.byId.get(q.ids[2])!.position[1],.3)
  close(flipped.byId.get(q.ids[1])!.position[1],.8)
  const hanging=siteOf([seat,{id:'bulb',name:'吊灯',body:{kind:'light'},position:[3,2,0],snap:'absolute'}])
  const overhead=capture(hanging,['seat','bulb'],'灯和凳子')
  assert.throws(()=>placeCard(flat,overhead,[0,0],0,undefined,undefined,'surface'),/悬挂/)
})

test('同编号模型按实际记录另分编号，重新摆放复用同一份，保留原模型和台面支撑',()=>{
  const asset={id:'piece',name:'托盘',height:1,radius:.75,hash:'a'.repeat(64),source:'作者',license:'自有',
    bounds:{width:1,depth:1,low:0},tops:[{center:[0,1,0],width:1,depth:1}]}
  const shape={id:'base',name:'盘子',body:{kind:'prop',asset:asset.id}}
  const upper={id:'upper',name:'小盘',snap:'absolute',rest:'base',position:[0,1,0],body:{...shape.body,height:.5}}
  const src=new Session({...blank(),assets:[asset],nodes:[upper,shape]})
  const card=saved(capture(miniSite(src.world),['upper','base'],'碟子'))
  for(const occupied of [{...asset,hash:'b'.repeat(64)},{...asset,height:2}]){
    const d=new Session({...blank(),assets:[occupied,{...asset,id:'model_'+asset.hash,hash:'c'.repeat(64)}],
      nodes:[{...shape,position:[7,0,0]}]})
    const old=d.world,site=miniSite(old),verified=new Set([asset.hash])
    assert.throws(()=>placeCard(site,card,[0,0]),/核验/)
    const p=placeCard(site,card,[0,0],-90,verified)
    const review=stage(d,p)
    assert.equal(d.world,old)
    d.discard(review.id)
    const moved=placeCard(site,card,[-4,0],40,verified,p)
    const placed=commit(d,moved)
    assert.deepEqual(placed.assets.slice(0,2),old.assets)
    assert.deepEqual(placed.nodes[0],old.nodes[0])
    const model=placed.assets[2]
    assert.notEqual(model.id,asset.id)
    assert.deepEqual({...model,id:asset.id},card.assets[0])
    assert.ok(placed.nodes.slice(1).every(n=>n.body.kind==='prop'&&n.body.asset===model.id))
    close(compile(placed).byId.get(p.ids[0])!.position[1],1)
    const again=placeCard(miniSite(placed),card,[3,0],45,verified)
    assert.ok(!again.ops.some(o=>o.op==='asset'))
    assert.deepEqual(commit(d,again).assets,placed.assets)
    assert.equal(card.assets[0].id,asset.id)
  }
})

test('普通复制保留分类，整桌另成独立组，单个器物不再混回原组',()=>{
  const card=deskCard(),s=new Session({...card,nodes:[...card.nodes,{...seat,position:[8,0,0]}]})
  const duplicate=(ids:string[])=>interpret(compile(s.world),
    {summary:'再来一份',actions:[{action:'duplicate',target:'selection'}]},{selection:{ids}})
  const ops=duplicate(['table','seat'])
  assert.deepEqual(ops,duplicate(['table','seat']))
  const copied=s.approve(s.propose(ops).id)
  assert.deepEqual(copied.nodes.slice(0,2),card.nodes)
  const fresh=copied.nodes.slice(3)
  assert.equal(fresh.find(n=>n.name.startsWith('凳'))!.group,'家具')
  const a=fresh.find(n=>n.name.startsWith('桌'))!,b=fresh.find(n=>n.rest)!
  assert.equal(a.group,b.group)
  assert.equal(a.id,b.rest)
  assert.ok(isMiniGroup(a.group))
  assert.notEqual(a.group,card.nodes[0].group)
  assert.deepEqual(captureIds(miniSite(copied),['jar']),['jar','table'])
  const single=s.approve(s.propose(duplicate(['jar'])).id).nodes.at(-1)!
  assert.equal(single.group,'')
  assert.equal(single.rest,'table')
  assert.deepEqual(splitHere(miniSite(s.world),'table').ids,['jar','table'])
  const lone=s.approve(s.propose(duplicate([a.id])).id)
  assert.ok(!lone.nodes.slice(-2).some(n=>n.group===a.group))
})

test('装配物不可拆作小景，跨工程试放保留或校验附加记录，不能跳过',()=>{
  const book=new AssemblyBook(blank())
  const wall=buildAssembly(book.walking(),{points:[[-3,0],[3,0]]})
  book.session.approve(book.stage(wall,'装配').id)
  const {world,manifest}=book.save()
  const s=new Session(world),site=miniSite(s.world,manifest),card=deskCard()
  assert.throws(()=>captureIds(site,[wall.nodes[0].id]),/拼造型/)
  const p=placeCard(site,card,[0,5])
  assert.throws(()=>stage(s,p),/拼装/)
  assert.throws(()=>stage(s,p,{...manifest,recipes:[]}),/拼装/)
  assert.throws(()=>stage(s,placeCard(miniSite(s.world),card,[0,5])),/拼装/)
  assert.throws(()=>stage(s,placeCard(site,card,[0,0]),manifest),/拼装|结构/)
  assert.ok(!s.preview)
  s.approve(stage(s,p,structuredClone(manifest)).id)
  assert.deepEqual(new AssemblyBook(s.world,manifest).save().manifest,manifest)
})
