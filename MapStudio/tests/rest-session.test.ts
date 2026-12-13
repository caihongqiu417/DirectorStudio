import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Session,blank,compile,detach,interpret,rotate,type Action,type NewNode,type Node,type World,type XYZ} from '../sdk/index.js'

// Start with no objects. Coordinates are deliberately not all at the origin,
// and two opposite yaws separate the local frame from world drag directions.
const desk:NewNode={id:'table',name:'桌',body:{kind:'prop',asset:'desk',height:1.17},
  rotation:[0,90,0],position:[6,0,-3],scale:[1.6,1.2,1.25]}
const seat:NewNode={id:'stand',name:'座',body:{kind:'prop',asset:'stool'},rest:'table',
  snap:'absolute',position:[.18,.78,.08],rotation:[0,-90,0],scale:[1.8,1.1,1.4]}
const book:NewNode={id:'book',name:'书',body:{kind:'prop',asset:'books',variant:2},rest:'stand',
  snap:'absolute',position:[.08,.51,-.04],rotation:[0,25,0]}
const reverse=[book,seat,desk]
const edit={action:'edit' as const,target:'selection'}
const duplicate={action:'duplicate' as const,target:'selection'}
const raise:Action={action:'brush',mode:'raise',name:'高台',at:[55,47.5],radius:4,amount:2,fade:0}
function stage(s:Session,actions:Action[],ids:string[]=[]){
  const ops=interpret(compile(s.world),{summary:'台面试摆',actions},{selection:{ids}})
  return s.propose(ops)
}
function start(nodes:NewNode[]=reverse){
  const s=new Session(blank('台面会话',2,'scene'))
  const initial=s.propose(nodes.map(node=>({op:'insert',node})))
  assert.equal(s.world.nodes.length,0)
  s.approve(initial.id)
  return s
}
function stored(w:World,id:string):Node{
  const n=w.nodes.find(n=>n.id===id)
  assert.ok(n,'缺少 '+id)
  return n
}
function actual(w:World,id:string){
  const n=compile(w).byId.get(id)
  assert.ok(n,'不可见 '+id)
  return n
}
function near(a:XYZ,b:XYZ){
  for(let i=0;i<3;i++)assert.ok(Math.abs(a[i]-b[i])<1e-8,a.join(',')+' ≠ '+b.join(','))
}
function delta(before:World,after:World,id:string,d:XYZ){
  const a=actual(before,id),b=actual(after,id)
  near(b.position,a.position.map((v,i)=>v+d[i]) as XYZ)
}
function lock(s:Session,id:string){
  s.approve(stage(s,[{action:'lock',target:'selection'}],[id]).id)
}

test('空工程三轮提案逐级选取，每次只加入目标物件，最后一轮可以重新预览',()=>{
  const s=new Session(blank())
  const base=stage(s,[{action:'place',asset:'desk',name:'工作台',at:[50,50]}])
  s.approve(base.id)
  const support=stage(s,[{action:'arrange',target:'selection',assets:['stool']}],base.diff.added)
  assert.deepEqual(support.diff.modified,[])
  assert.equal(stored(support.world,support.diff.added[0]).rest,base.diff.added[0])
  s.approve(support.id)
  const finish=()=>stage(s,[{action:'arrange',target:'selection',assets:['books']}],support.diff.added)
  const draft=finish()
  assert.equal(s.world.nodes.length,2)
  assert.equal(stored(draft.world,draft.diff.added[0]).rest,support.diff.added[0])
  near(actual(draft.world,draft.diff.added[0]).position,[0,1.29,0])
  s.discard(draft.id)
  const retry=finish()
  assert.deepEqual(retry.world,draft.world)
  assert.throws(()=>s.approve(draft.id),/过期/)
  s.approve(retry.id)
  assert.equal(s.world.nodes.length,3)
})

test('同一提案可在刚摆好的物件上继续叠放，内层放不稳时整批放弃',()=>{
  const s=new Session(blank())
  const base=stage(s,[{action:'place',asset:'desk',name:'工作台',at:[50,50]}])
  s.approve(base.id)
  const first:Action={action:'arrange',target:'工作台',assets:['stool']}
  const second:Action={action:'arrange',target:'木凳',assets:['books']}
  assert.throws(()=>stage(s,[first,{...second,assets:['desk']}]),/放不稳|空间/)
  assert.equal(s.world.nodes.length,1)
  assert.equal(s.preview,undefined)
  const p=stage(s,[first,second])
  assert.equal(p.diff.added.length,2)
  const middle=p.world.nodes.find(n=>n.rest===base.diff.added[0])!
  const leaf=p.world.nodes.find(n=>n.rest===middle.id)!
  near(actual(p.world,leaf.id).position,[0,1.29,0])
  s.approve(p.id)
  s.approve(s.undo().id)
  assert.deepEqual(s.world,base.world)
})

test('先声明孙件和先声明根物得到相同世界坐标，父级实际高度、缩放及朝向逐层生效',()=>{
  for(const nodes of [reverse,[desk,seat,book],[seat,desk,book]]){
    const s=start(nodes)
    near(actual(s.world,'stand').position,[6.15,1.404,-3.432])
    near(actual(s.world,'book').position,[6.294,1.965,-3.488])
    near(actual(s.world,'book').rotation,[0,25,0])
    near(actual(s.world,'book').scale,[1,1,1])
    const p=stage(s,[raise])
    for(const n of nodes)delta(s.world,p.world,n.id,[0,2,0])
    assert.deepEqual(p.diff.modified,[])
    s.discard(p.id)
    near(actual(s.world,'table').position,[6,0,-3])
  }
})

test('锁定最上层阻止改地形、抬地笔刷、隐藏及移动下方物件，同批解锁不能绕过',()=>{
  const s=start()
  lock(s,'book')
  const prior=s.world
  const bad:Action[][]=[[raise],[{action:'land',form:'hills',relief:6}],
    [{...edit,target:'桌',visible:false}],[{...edit,target:'桌',dx:.1}],[{...edit,target:'座',yaw:35}],
    [{action:'unlock',target:'书'},{...edit,target:'桌',dx:1}]]
  for(const plan of bad){
    assert.throws(()=>stage(s,plan),/书.*锁定/)
    assert.equal(s.world,prior)
    assert.equal(s.preview,undefined)
  }
  assert.throws(()=>s.propose([{op:'terrain',values:{form:'hills',relief:3}}]),/书.*锁定/)
  const cover=stage(s,[{action:'land',cover:.45}])
  delta(s.world,cover.world,'book',[0,0,0])
  s.discard(cover.id)
  s.approve(stage(s,[{action:'unlock',target:'selection'}],['book']).id)
  const lifted=stage(s,[raise])
  s.approve(lifted.id)
  delta(prior,s.world,'book',[0,2,0])
  const undo=s.undo()
  delta(prior,undo.world,'book',[0,0,0])
  delta(prior,s.world,'book',[0,2,0])
  s.approve(undo.id)
  s.approve(s.redo().id)
  delta(prior,s.world,'book',[0,2,0])
})

test('桌子沿路摆放时，改路也不能间接推动锁住的孙件',()=>{
  const path:NewNode={id:'path',name:'路',body:{kind:'path',points:[[-15,0],[15,0]],width:4}}
  const s=start([book,seat,{...desk,position:[0,0,0],anchor:{path:path.id,t:.5,side:0,face:false}},path])
  const action:Action={...edit,target:'路',dz:2}
  const preview=stage(s,[action])
  delta(s.world,preview.world,'book',[0,0,2])
  s.discard(preview.id)
  lock(s,'book')
  assert.throws(()=>stage(s,[action]),/书.*锁定/)
})

test('单独或连选多级位移均按世界轴执行一次，省略父级的中间选中项也不能重复移动',()=>{
  for(const ids of [['stand'],['stand','book'],['table','book'],['book','stand','table'],['book']]){
    const s=start(),p=stage(s,[{...edit,dx:.03,dz:-.07}],ids)
    delta(s.world,p.world,'book',[.03,0,-.07])
    delta(s.world,p.world,'stand',ids.length===1&&ids[0]==='book'?[0,0,0]:[.03,0,-.07])
    if(ids.includes('table'))assert.deepEqual(p.diff.modified,['table'])
    if(ids[0]==='stand')near(stored(p.world,'stand').position,[.18+.07/2.4,.78,.08+.03/1.875])
  }
})

test('同一个方案中先转父级再按世界轴移动子件，结果等同分两次确认',()=>{
  for(const [first,second] of [
    [{...edit,target:'桌',yaw:90},{...edit,target:'座',dx:.03}],
    [{...edit,target:'座',size:1.15},{...edit,target:'书',dx:.025,dz:.014}],
  ] as [Action,Action][]){
    const s=start(),one=stage(s,[first,second])
    const t=start()
    t.approve(stage(t,[first]).id)
    const two=stage(t,[second])
    for(const n of reverse){
      near(actual(one.world,n.id).position,actual(two.world,n.id).position)
      near(actual(one.world,n.id).rotation,actual(two.world,n.id).rotation)
    }
  }
})

test('只复制顶件会另找空位，复制中层会带上子物，并保留原来各层的局部关系',()=>{
  for(const selected of ['book','stand']){
    const s=start()
    lock(s,'book')
    const p=stage(s,[duplicate],[selected])
    assert.equal(p.diff.added.length,selected==='book'?1:2)
    assert.deepEqual(p.diff.modified,[])
    const copied=p.diff.added.map(id=>stored(p.world,id))
    assert.ok(copied.every(n=>!n.locked))
    const primary=copied.find(n=>n.rest===stored(s.world,selected).rest)!
    assert.notDeepEqual(primary.position,stored(s.world,selected).position)
    if(selected==='stand'){
      const top=copied.find(n=>n.rest===primary.id)!
      assert.deepEqual(top.position,stored(s.world,'book').position)
      near(actual(p.world,top.id).rotation,actual(s.world,'book').rotation)
    }
    s.approve(p.id)
    s.approve(s.undo().id)
    assert.equal(s.world.nodes.length,3)
    assert.ok(stored(s.world,'book').locked)
  }
})

test('同一提案内的两次独立复制会避开前一个副本和之前移过的原件',()=>{
  const s=start()
  const copy:Action={action:'duplicate',target:'书'}
  for(const actions of [[copy,copy],[{...edit,target:'书',dx:-.14,dz:.055},copy]]){
    const p=stage(s,actions)
    assert.equal(p.diff.added.length,actions.filter(a=>a.action==='duplicate').length)
    const books=p.world.nodes.filter(n=>n.rest==='stand')
    assert.equal(books.length,p.diff.added.length+1)
    assert.equal(new Set(books.map(n=>n.position.join(','))).size,books.length)
    s.discard(p.id)
  }
})

test('复制整组只复制一份后代，桌面转向后也要与原桌分开且四角都在地图内',()=>{
  for(const [position,yaw] of [[[6,0,-3],90],[[59,0,57.4],90],[[-55,0,-55],37]] as [XYZ,number][]){
    const s=start([book,seat,{...desk,position,rotation:[0,yaw,0]}])
    const p=stage(s,[duplicate],['book','table','stand'])
    const copied=p.diff.added.map(id=>stored(p.world,id))
    assert.equal(copied.length,3)
    const root=copied.find(n=>!n.rest)!,middle=copied.find(n=>n.rest===root.id)!,leaf=copied.find(n=>n.rest===middle.id)!
    assert.deepEqual(middle.position,stored(s.world,'stand').position)
    assert.deepEqual(leaf.position,stored(s.world,'book').position)
    const site=compile(p.world),box=site.obstacles.find(n=>n.id===root.id)!
    const [dx,dz]=rotate([box.center[0]-position[0],box.center[1]-position[2]],-yaw)
    assert.ok(Math.abs(dx)>=2*box.half[0]-1e-8||Math.abs(dz)>=2*box.half[1]-1e-8,'与原桌重叠')
    for(const x of [-1,1])for(const z of [-1,1]){
      const d=rotate([x*box.half[0],z*box.half[1]],box.yaw)
      assert.ok(d.every((v,i)=>Math.abs(v+box.center[i])<=site.world.terrain.span/2+1e-8),'超出地图')
    }
  }
})

test('原桌已占满小地图时整组复制必须明确拒绝',()=>{
  const s=start([book,seat,{...desk,position:[0,0,0],scale:[3,1,7],rotation:[0,0,0]}])
  s.approve(s.propose([{op:'terrain',values:{span:12}}]).id)
  assert.throws(()=>stage(s,[duplicate],['table']),/空间|空位/)
  assert.equal(s.preview,undefined)
  assert.equal(s.world.nodes.length,3)
})

test('隐藏祖先使整组退出编译和碰撞，重新显示不抹掉单件的隐藏状态',()=>{
  const s=start()
  s.approve(stage(s,[{...edit,visible:false}],['book']).id)
  const hidden=stage(s,[{...edit,visible:false}],['table'])
  assert.deepEqual(compile(hidden.world).objects,[])
  assert.deepEqual(compile(hidden.world).obstacles,[])
  assert.equal(stored(hidden.world,'stand').visible,true)
  s.approve(hidden.id)
  assert.throws(()=>stage(s,[{...edit,dx:.01}],['stand']),/先显示/)
  const show=stage(s,[{...edit,target:'桌',visible:true},{...edit,target:'座',dx:.01}])
  assert.ok(!compile(show.world).byId.has('book'))
  near(actual(show.world,'stand').position,[6.16,1.404,-3.432])
  s.discard(show.id)
  assert.equal(compile(s.world).objects.length,0)
  s.approve(s.undo().id)
  assert.equal(compile(s.world).objects.length,2)
  s.approve(s.undo().id)
  assert.equal(compile(s.world).objects.length,3)
})

test('先拆开中层再删除根物可保留世界姿态，撤销恢复原指向与局部坐标',()=>{
  const s=start()
  lock(s,'book')
  const before=s.world
  const fixed=detach(compile(before),stored(before,'stand'))
  const p=s.propose([{op:'delete',id:'table'},{op:'replace',node:fixed}])
  assert.equal(stored(p.world,'stand').rest,undefined)
  assert.equal(stored(p.world,'stand').snap,'absolute')
  assert.equal(stored(p.world,'book').rest,'stand')
  for(const id of ['stand','book']){
    delta(before,p.world,id,[0,0,0])
    near(actual(p.world,id).rotation,actual(before,id).rotation)
  }
  s.approve(p.id)
  const raised=stage(s,[raise])
  delta(before,raised.world,'book',[0,0,0])
  s.discard(raised.id)
  s.approve(s.undo().id)
  assert.deepEqual(s.world,before)
})

test('断链、环、自引用、悬空及不兼容父级均拒绝，旧提案仍可放弃',()=>{
  const s=start(),before=s.world
  const pending=stage(s,[{...edit,tint:'#bb0022'}],['book'])
  const replace=(node:NewNode)=>s.propose([{op:'replace',node}])
  assert.throws(()=>stage(s,[{action:'remove',target:'桌'}]),/失去支撑/)
  assert.throws(()=>s.propose([{op:'delete',id:'stand'}]),/失去支撑/)
  assert.throws(()=>replace({...book,rest:'gone'}),/失去支撑/)
  assert.throws(()=>replace({...desk,snap:'absolute',rest:'book'}),/自己/)
  assert.throws(()=>replace({...seat,rest:'stand'}),/自己/)
  assert.throws(()=>replace({...book,snap:'surface'}),/贴地/)
  assert.throws(()=>replace({...book,position:[0,.61,0]}),/贴合/)
  assert.throws(()=>replace({...seat,rotation:[9,0,0]}),/直立/)
  assert.throws(()=>replace({...desk,body:{kind:'shape'}}),/独立模型/)
  assert.equal(s.world,before)
  assert.equal(s.preview,pending)
  s.discard(pending.id)
  assert.equal(s.preview,undefined)
})
