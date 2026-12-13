import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,compile,nodeSchema,propBox,readWorld,rect,rng,rotate,Session,
  type Asset,type Node,type NewNode,type RestSurface,type XYZ} from '../sdk/index.js'
import {arrange,checkGroup,checkRest} from '../sdk/arrange.js'

function prop(id:string,asset:string,options:Partial<Node>={},variant=0,height?:number){
  return nodeSchema.parse({id,name:id,body:{kind:'prop',asset,variant,height},...options})
}
function top(width:number,depth:number,y=1,x=0,z=0):RestSurface{
  return {width,depth,center:[x,y,z]}
}
function custom(tops:RestSurface[]):Asset{
  return {id:'surface',name:'导入模型',hash:'a'.repeat(64),height:1,radius:1.2,
    bounds:{width:2.4,depth:2.4,low:0},source:'fixture',license:'test',tags:[],tops}
}
function scene(nodes:NewNode[],assets:Asset[]=[]){
  return compile(readWorld({...blank('台面测试',218,'project'),assets,nodes}))
}
const pair=(asset:string)=>[prop('first',asset),prop('second',asset)]
const near=(x:number,y:number)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y)

test('实测桌面支持批量布置、预览与放弃，样本顺序和用户物件属性保留',()=>{
  const parent=prop('desk','desk')
  const s=scene([parent]),session=new Session(s.world)
  const children=['bowl','jar','vase','books','lantern'].map((asset,i)=>prop('small'+i,asset,
    {group:'摆件',note:'保留说明',rotation:[0,i*4-10,0],position:[8,0,9],tint:'#fef9cc'}))
  const snapshot=structuredClone(children)
  const placed=arrange(s,parent.id,children)
  assert.deepEqual(placed,arrange(s,parent.id,children))
  assert.deepEqual(children,snapshot)
  assert.ok(placed[2].position[2]<placed[0].position[2])
  checkGroup(parent,placed,s.library)
  for(const [i,n] of placed.entries()){
    assert.deepEqual(n,{...children[i],snap:'absolute',rest:parent.id,position:n.position})
    near(n.position[1],s.library.get('desk')!.height)
    checkRest(parent,n,s.library,placed)
  }
  const p=session.propose(placed.map(node=>({op:'insert',node})))
  assert.equal(compile(p.world).objects.length,6)
  assert.equal(session.world.nodes.length,1)
  session.discard(p.id)
  assert.equal(session.world.nodes.length,1)
})

test('父物旋转、非均匀缩放及改高共同变换相对位置，子物的尺寸与局部角不被拉伸',()=>{
  const parent=prop('base','surface',{position:[12,3,-9],rotation:[0,57,0],scale:[1.6,.8,.61],snap:'absolute'},0,1.5)
  const s=scene([parent],[custom([top(1.8,1.6,.75)])])
  const small=prop('object','vase',{rotation:[0,33,0],scale:[.9,.53,1.22]},0,.36)
  const direction={left:[-1,0],right:[1,0],front:[0,1],back:[0,-1],center:[0,0]} as const
  for(const side of Object.keys(direction) as (keyof typeof direction)[]){
    const [n]=arrange(s,parent.id,[small],side),[x,y,z]=n.position
    assert.deepEqual([Math.sign(x),Math.sign(z)],direction[side])
    near(y,.75)
    const world=scene([parent,n],s.world.assets),at=world.byId.get(n.id)!
    const [dx,dz]=rotate([x*1.6*1.5,z*.61*1.5],57)
    near(at.position[0],12+dx);near(at.position[1],3+.75*1.5*.8);near(at.position[2],-9+dz)
    near(at.rotation[1],90)
    assert.deepEqual(at.scale,small.scale)
    const bounds=propBox(at,s.library.get('vase')!)!
    near(bounds.high-bounds.low,.36*.53)
    for(const u of [-1,1])for(const v of [-1,1]){
      const offset=rotate([u*bounds.half[0],v*bounds.half[1]],at.rotation[1])
      const [cx,cz]=rotate([dx+offset[0],dz+offset[1]],-57)
      assert.ok(Math.abs(cx)<=1.8*1.6*1.5/2-.002+1e-8)
      assert.ok(Math.abs(cz)<=1.6*.61*1.5/2-.002+1e-8)
    }
  }
})

test('真实变体与旋转决定能否落在窄条上，普通物件不能冒充台面',()=>{
  const base=prop('base','surface'),s=scene([base],[custom([top(.04,.22)])])
  const thin=prop('thin','books',{},5)
  assert.throws(()=>arrange(s,base.id,[prop('wide','books',{},0)]),/放不稳/)
  assert.throws(()=>arrange(s,base.id,[{...thin,rotation:[0,90,0]}]),/放不稳/)
  const [placed]=arrange(s,base.id,[thin])
  checkRest(base,placed,s.library)
  const book=prop('base','books',{},0),bare=prop('base','books',{},2)
  const miniature=prop('book','books',{},4,.06)
  assert.equal(arrange(scene([book]),book.id,[miniature]).length,1)
  assert.throws(()=>arrange(scene([bare]),bare.id,[miniature]),/没有量测/)
  assert.throws(()=>arrange(scene([prop('base','vase')]),'base',[miniature]),/没有量测/)
})

test('手动编辑核验贴面、边缘、相邻间隙和上层净空，同一平面内的间断区不能当连续面',()=>{
  const base=prop('base','surface')
  const s=scene([base],[custom([top(.4,.4,1,-.4),top(.4,.4,1,.4)])])
  const [a,b]=arrange(s,base.id,pair('bowl'))
  assert.ok(a.position[0]*b.position[0]<0)
  assert.throws(()=>checkRest(base,{...a,position:[0,1,0]},s.library),/边缘/)
  assert.throws(()=>checkRest(base,{...a,position:[a.position[0],1.004,0]},s.library),/贴合/)
  assert.throws(()=>checkRest(base,{...a,position:b.position},s.library,[b]),/间距/)
  assert.throws(()=>arrange(s,base.id,pair('bowl'),'right'),/空间/)
  const different=scene([base],[custom([top(.4,.4,1,-.4),top(.4,.4,.75,.4)])])
  assert.throws(()=>arrange(different,base.id,pair('bowl')),/同一台面/)
  const blocked=scene([base],[custom([top(.45,.45,.75),top(.15,.15,.79)])])
  const underneath=prop('cup','bowl',{position:[0,.75,0],rest:base.id,snap:'absolute'})
  assert.throws(()=>checkRest(base,underneath,blocked.library),/净空/)
  assert.throws(()=>arrange(blocked,base.id,[underneath]),/净空/)
})

test('已摆的小件即使不参与通行仍占地，外部障碍按世界高度与旋转检查',()=>{
  const base=prop('base','desk',{rotation:[0,-67,0],position:[12,1,4],snap:'absolute'})
  const first=prop('ornament','lantern',{body:{kind:'prop',asset:'lantern',solid:false}})
  const [a]=arrange(scene([base]),base.id,[first],'center')
  const b=prop('cup','bowl'),set=scene([base,a])
  assert.ok(!set.obstacles.some(o=>o.id===a.id))
  const [next]=arrange(set,base.id,[b],'center')
  assert.notDeepEqual(a.position,next.position)
  checkRest(base,next,set.library,[a])
  const ceiling:NewNode={id:'shade',name:'层板',snap:'absolute',position:[12,1.83,4],rotation:[0,25,0],
    body:{kind:'shape',width:3,depth:3,height:.05}}
  assert.throws(()=>arrange(scene([base,ceiling]),base.id,[b]),/净空/)
  const high=scene([base,{...ceiling,position:[12,2.1,4]}])
  assert.equal(arrange(high,base.id,[b]).length,1)
})

test('低于支点的零件按真实最低点贴面，父物二次缩放不得无声穿入',()=>{
  const parent=prop('p','desk',{scale:[1.5,.6,1.3]},0,1.1)
  const child=prop('c','condenser',{scale:[.8,.67,1.1]},1,.33)
  const s=scene([parent]),[local]=arrange(s,parent.id,[child])
  const resolved=scene([parent,local]).byId.get(child.id)!
  const measured=propBox(resolved,s.library.get('condenser')!)!
  near(measured.low,1.1*.6)
  assert.ok(local.position[1]>s.library.get('desk')!.height)
  assert.throws(()=>checkRest({...parent,scale:[1.5,.4,1.3]},local,s.library),/贴合/)
})

test('长形上传模型按实测尺寸，旧上传小件保留半径后备，排除程序树、散布实例和倾倒物件',()=>{
  const parent=prop('base','surface'),small=prop('small','long')
  const asset:Asset={...custom([]),id:'long',hash:'b'.repeat(64),radius:.02,height:.25,
    bounds:{width:3,depth:1,low:0}}
  const s=scene([parent],[custom([top(.4,.5)]),asset])
  assert.throws(()=>arrange(s,parent.id,[small]),/放不稳/)
  const old=scene([parent],[custom([top(.4,.5)]),{...asset,bounds:undefined}])
  assert.equal(arrange(old,parent.id,[small]).length,1)
  const broken=scene([parent],[custom([top(4,3)]),asset])
  assert.throws(()=>arrange(broken,parent.id,[small]),/超出模型/)
  const sheet=scene([parent],[custom([top(1,1)]),{...asset,bounds:{width:1,depth:0,low:0}}])
  assert.throws(()=>arrange(sheet,parent.id,[small]),/没有面积/)
  assert.throws(()=>arrange(s,parent.id,[prop('tree','oak')]),/底面/)
  assert.throws(()=>arrange(s,parent.id,[{...small,rotation:[3,0,0]}]),/直立/)
  assert.throws(()=>arrange(scene([{...parent,visible:false}],s.world.assets),parent.id,[small]),/可见/)
  const scattered=scene([{id:'row',name:'散布',body:{kind:'scatter',area:rect([0,0],25),assets:['desk'],density:10}}])
  assert.ok(scattered.objects.length>0)
  assert.throws(()=>arrange(scattered,scattered.objects[0].id,[small]),/独立/)
  assert.throws(()=>arrange(s,parent.id,[scattered.objects[0]]),/提取/)
})

const furniture=['desk','teatable','stool','bench','shelf','crate','rack']
test('七种实测承托模型与五组物品分别复测，放不下时整组拒绝',t=>{
  const sets=[['bowl'],['jar','vase','bowl'],['books','books','books','lantern','bowl'],
    Array<string>(8).fill('books'),['books','vase','bowl','jar','lantern']]
  const refused:string[]=[]
  for(const id of furniture){
    const parent=prop('base',id),s=scene([parent])
    for(const [i,set] of sets.entries()){
      const children=set.map((key,k)=>prop('item'+k,key))
      let result
      try{result=arrange(s,parent.id,children)}catch(e){
        assert.match(String(e),/空间|放不稳/)
        refused.push(id+'#'+(i+1))
        continue
      }
      assert.equal(result.length,set.length)
      for(const n of result)checkRest(parent,n,s.library,result)
      checkGroup(parent,result,s.library)
      assert.equal(scene([parent,...result]).objects.length,1+result.length)
    }
  }
  t.diagnostic('未找到可用位置的整组 '+refused.join('、'))
  assert.deepEqual(refused,['stool#2','stool#3','stool#5','bench#5'])
})

test('可复现的旋转和尺度压力测试，所有成功候选经手动及批量核验后重开',t=>{
  const random=rng('dose'),models=['lantern','books','bowl','vase','jar','lanternOil']
  const sides=['any','left','right','front','back','center'] as const
  let accepted=0,refused=0
  for(let i=0;i<700;i++){
    const parent=prop('base',furniture[i%furniture.length],{position:[random()*30-15,0,random()*30-15],
      rotation:[0,360*random(),0],scale:[random()*1.7+.5,random()+.5,random()*1.7+.5]})
    const s=scene([parent])
    const children=Array.from({length:1+Math.floor(random()*7)},(_,k)=>{
      const asset=models[Math.floor(random()*models.length)]
      return prop('child'+k,asset,{rotation:[0,180*random(),0],
        scale:[random()*.7+.5,random()+.5,random()*.7+.5]},Math.floor(random()*15))
    })
    let result
    try{result=arrange(s,parent.id,children,sides[i%sides.length])}
    catch(e){
      assert.match(String(e),/空间|放不稳/)
      refused++
      continue
    }
    for(const placed of result)checkRest(parent,placed,s.library,result)
    checkGroup(parent,[...result].reverse(),s.library)
    const reload=scene(JSON.parse(JSON.stringify([parent,...result])))
    assert.equal(reload.objects.length,1+children.length)
    accepted++
  }
  assert.ok(accepted>350&&refused>0)
  t.diagnostic('成功 '+accepted+' 组，空间或边界拒绝 '+refused+' 组')
})

test('批量验证按轴筛邻居，长队和网格的远端碰撞都能定位，隐藏的同层物件不挡位置',()=>{
  const stock=prop('base','desk',{scale:[100,1,100]})
  const {library}=scene([stock])
  const model=prop('sample','books',{rest:stock.id,snap:'absolute'},4)
  const y=library.get('desk')!.height
  const batch=Array.from({length:10000},(_,i):Node=>{
    const position:XYZ=[(i%100-50)*.003,y,(Math.floor(i/100)-50)*.003]
    return {...model,id:'item'+i,name:'摆件'+i,position,rotation:[0,i%79,0]}
  })
  checkGroup(stock,batch,library)
  const other={...batch[0],position:batch[9987].position}
  assert.throws(()=>checkGroup(stock,[...batch.slice(1),other],library),/间距/)
  checkGroup(stock,[...batch.slice(1),{...other,visible:false}],library)
  for(const k of [0,2]){
    const line=batch.slice(0,270).map((n,i)=>{
      const position:XYZ=[0,y,0]
      position[k]=(i-135)*.003
      return {...n,position}
    })
    checkGroup(stock,line,library)
    line[0].position=line[269].position
    assert.throws(()=>checkGroup(stock,line,library),/间距/)
  }
})

test('一排沿承托物局部 X 等分，转向与非均匀缩放后保留输入顺序、局部角度和各自尺寸',()=>{
  for(const yaw of [0,77,180,-135]){
    const parent=prop('table','desk',{position:[3,0,-7],rotation:[0,yaw,0],scale:[1.4,.9,.85]},0,1.1)
    const s=scene([parent]),model=s.library.get('desk')!,t=model.tops![0][0]
    const kids=['books','jar','vase','bowl'].map((id,i)=>prop(id,id,{rotation:[0,i*17,0]}))
    const ns=arrange(s,parent.id,kids,'row')
    const out=scene([parent,...ns])
    checkGroup(parent,ns,s.library)
    assert.deepEqual(ns.map(n=>n.id),kids.map(n=>n.id))
    for(const [i,n] of ns.entries()){
      const offset=(i+.5)/ns.length-.5
      near(n.position[0],model.height*(t.center[0]+offset*t.width))
      near(n.position[2],model.height*t.center[2])
      assert.deepEqual(n.rotation,kids[i].rotation)
      assert.deepEqual(n.scale,kids[i].scale)
      const at=out.byId.get(n.id)!
      const [x,z]=rotate([at.position[0]-3,at.position[2]+7],-yaw)
      near(x,1.1*1.4*(t.center[0]+offset*t.width))
      near(z,1.1*.85*t.center[2])
      near(at.rotation[1],yaw+i*17)
    }
  }
})

test('宽窄混排先让足空间，反向输入镜像放置，拥挤时禁止改成两排',()=>{
  const parent=prop('base','surface'),s=scene([parent],[custom([top(1.03,1)])])
  const kids=['books','jar','bowl','books'].map((a,i)=>prop('p'+i,a))
  const forward=arrange(s,parent.id,kids,'row')
  const reverse=arrange(s,parent.id,kids.slice().reverse(),'row')
  for(const ns of [forward,reverse]){
    checkGroup(parent,ns,s.library)
    for(const [i,n] of ns.entries()){
      assert.ok(!i||ns[i-1].position[0]<n.position[0])
      near(n.position[2],0)
      near(n.position[1],1)
    }
  }
  for(const n of forward)near(n.position[0],-reverse.find(r=>r.id===n.id)!.position[0])
  const bowls=Array.from({length:4},(_,i)=>prop('b'+i,'bowl'))
  const tight=arrange(s,parent.id,bowls.slice(0,3),'row')
  checkGroup(parent,tight,s.library)
  assert.equal(arrange(s,parent.id,bowls,'any').length,4)
  assert.throws(()=>arrange(s,parent.id,bowls,'row'),/一排/)
})

test('一排避开既有物件，连通两块同高台面时不得跨空、交换顺序或错开深度',()=>{
  const parent=prop('base','surface'),assets=[custom([top(2,.86)])]
  const [occupied]=arrange(scene([parent],assets),parent.id,[prop('old','bowl')],'center')
  const s=scene([parent,occupied],assets)
  const ns=arrange(s,parent.id,['books','jar','bowl'].map(a=>prop(a,a)),'row')
  checkGroup(parent,[occupied,...ns],s.library)
  assert.ok(ns[1].position[0]!==0||ns[1].position[2]!==0)
  assert.ok(ns.every(n=>n.position[2]===ns[0].position[2]))
  const left=top(.15,.4,1,-.5)
  const split=(right:RestSurface)=>scene([parent],[custom([left,right])])
  const flat=split(top(.36,.4,1,.5)),kids=[prop('small','books'),prop('big','bowl')]
  const [a,b]=arrange(flat,parent.id,kids,'row')
  assert.ok(a.position[0]<0&&b.position[0]>0)
  checkGroup(parent,[a,b],flat.library)
  assert.throws(()=>arrange(flat,parent.id,kids.slice().reverse(),'row'),/一排/)
  assert.throws(()=>arrange(split(top(.36,.4,.7,.5)),parent.id,kids,'row'),/一排/)
  assert.throws(()=>arrange(split(top(.36,.4,1,.5,.6)),parent.id,kids,'row'),/一排/)
})
