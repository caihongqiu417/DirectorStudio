import assert from 'node:assert/strict'
import test from 'node:test'
import {blank, compile, Session, type NewNode, type Op, type XZ} from '../../sdk/index.js'
import {checkCandidate} from '../../sdk/conversation/checks.js'

const insert=(node:NewNode):Op=>({op:'insert',node})
const replace=(node:NewNode):Op=>({op:'replace',node})
function box(id:string,x=0,z=0,yaw=0,y=0):NewNode{
  return {id,name:id,position:[x,y,z],rotation:[0,yaw,0],body:{kind:'shape',width:4,depth:1}}
}
function road(id:string,points:XZ[],width=2):NewNode{
  return {id,name:id,body:{kind:'path',points,width}}
}
function setup(...nodes:NewNode[]){
  const session=new Session(blank())
  const p=session.propose([{op:'terrain',values:{span:32}},...nodes.map(insert)],'准备测试工程')
  session.approve(p.id)
  return session
}
function check(session:Session,...ops:Op[]){
  const start=session.world,revision=session.revision
  const p=session.propose(ops,'验证备选')
  try{
    return checkCandidate(compile(start),compile(p.world))
  }finally{
    session.discard(p.id)
    assert.equal(session.world,start)
    assert.equal(session.revision,revision)
  }
}

test('按旋转后的占地与高度检查，不把包围矩形相交或上下接触当成穿插',()=>{
  const s=setup(box('first',0,0,45))
  assert.ok(check(s,insert(box('second',1,1,45))).walks)
  assert.ok(check(s,insert(box('second',0,0,-45,2))).walks)
  assert.throws(()=>check(s,insert(box('second',0,0,-45))),/重叠/)
  assert.throws(()=>check(s,insert(box('second',15,0,45))),/伸出了地图/)
})

test('旧版重叠仍可调光或减轻，进一步靠近时拒绝',()=>{
  const s=setup(box('first'),box('second',3.5))
  assert.match(check(s,{op:'sky',values:{haze:.12}}).notes.join(''),/原先/)
  assert.ok(check(s,replace(box('second',3.8))).walks)
  assert.throws(()=>check(s,replace(box('second',3.1))),/重叠/)
})

test('单独摆的装饰检查占地，但不把它当作行走障碍',()=>{
  const s=setup(road('main',[[-12,0],[12,0]]))
  const decor:NewNode={id:'flower',name:'花',body:{kind:'prop',asset:'poppy',solid:false}}
  assert.equal(check(s,insert(decor)).walks,2)
  assert.throws(()=>check(s,insert(decor),insert({...decor,id:'copy'})),/重叠/)
  assert.throws(()=>check(s,insert({...decor,position:[15.99,0,8]})),/伸出了地图/)
})

test('底图缩小时重新核对散布轮廓和贴边路缘，不把平切端点当作圆帽',()=>{
  const s=setup(road('across',[[-15,0],[15,0]]))
  assert.equal(check(s,replace(road('across',[[-15,0],[15,0]],4))).walks,2)
  assert.throws(()=>check(s,replace(road('across',[[-15,15],[15,15]]))),/伸出了地图/)
  const area=setup({id:'field',name:'种植区',body:{kind:'scatter',area:[[12,3],[12,7],[15,7]],assets:['pine']}})
  assert.throws(()=>check(area,{op:'terrain',values:{span:28}}),/种植区.*伸出了地图/)
})

test('既有道路通行恶化或新增过窄道路时拒绝，既有堵点不妨碍其他编辑',()=>{
  const main=road('main',[[-12,0],[12,0]])
  const s=setup(main)
  assert.throws(()=>check(s,insert(box('barrier'))),/走不通/)
  assert.throws(()=>check(s,insert(road('narrow',[[0,-10],[0,10]],.4))),/走不通/)
  const blocked=setup(main,box('barrier'))
  assert.doesNotThrow(()=>check(blocked,insert(box('elsewhere',0,6))))
})

test('每条路本身可通行仍须核对跨路口连接，独立高架不强制落地',()=>{
  const main=road('main',[[-12,0],[12,0]])
  const end=road('end',[[0,0],[0,10]])
  const s=setup(main,end)
  assert.throws(()=>check(s,replace(road('end',[[0,4],[0,10]]))),/路口断开/)
  const over:NewNode={id:'over',name:'高架',position:[0,4,0],
    body:{kind:'path',use:'bridge',points:[[4,-12],[4,12]],width:3}}
  assert.equal(check(s,insert(over)).walks,6)
})

test('入口检查覆盖前后两侧，不以房间中央能站立替代门口通行',()=>{
  const s=setup({id:'hall',name:'大厅',body:{kind:'building',entry:'through'}})
  assert.equal(check(s,insert(box('inside'))).walks,8)
  assert.throws(()=>check(s,insert(box('outside',0,-4))),/后门走不通/)
  assert.throws(()=>check(s,insert(box('outside',0,4))),/前门走不通/)
})

test('无路地块允许绕行，新增从一端封到另一端的阻断会被发现',()=>{
  const s=setup()
  const wall=(reach:number):Op=>insert({name:'墙',id:'wall',
    body:{kind:'path',use:'wall',width:.4,points:[[0,-reach],[0,reach]]}})
  assert.equal(check(s,wall(8)).walks,4)
  assert.throws(()=>check(s,wall(15.8)),/没找到通道/)
})
