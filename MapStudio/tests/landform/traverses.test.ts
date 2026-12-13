import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, compile, Curve, dist, edgeDistance, inside, rect, rotate, Session, type XZ } from '../../sdk/index.js'
import { traverses } from '../../sdk/landform/traverses.js'
import { constraintsSchema, type Alignment } from '../../sdk/landform/types.js'
import { verifyPassage } from '../../sdk/landform/passages.js'
import { landReach } from '../../sdk/landform/corridor.js'

function hill(angle:number,rise=8.6,grade=.105,reverse=false,shift=4,depth=18,avoid:XZ[][]=[]){
  const local=(p:XZ):XZ=>{
    const [x,z]=rotate(p,angle)
    return [x-8,z+5]
  }
  const a=local([-32,0]),b=local([32,0])
  const ink=new Curve(reverse?[b,a]:[a,b],0,.25)
  const session=new Session(blank())
  const init=session.propose([
    {op:'terrain',values:{span:180}},
    {op:'insert',node:{id:'bench',name:'坡地',body:{
      kind:'patch',mode:'raise',amount:rise,fade:22,area:rect([38,0],56,64).map(local)
    }}}
  ])
  const site=compile(session.approve(init.id))
  const rules=constraintsSchema.parse({maxGrade:grade,avoid:avoid.map(zone=>zone.map(local))})
  const area=rect([0,shift],76,depth).map(local),width=2
  const margin=landReach(width,true),all=traverses(site,rules,ink,area,width)
  assert.ok(all.length<=12)
  const folds=all.filter(r=>r.kind==='switchback')
  for(const r of folds){
    assert.deepEqual(r.points[0],ink.points[0])
    assert.deepEqual(r.points.at(-1),ink.points.at(-1))
    const curve=new Curve(r.points,r.curve,.85)
    const start=ink.points[0],end=ink.points.at(-1)!
    const progress=curve.points.map(([x,z])=>((x-start[0])*(end[0]-start[0])+(z-start[1])*(end[1]-start[1]))/dist(start,end))
    let peak=0,backward=0
    for(const d of progress){peak=Math.max(peak,d);backward=Math.max(backward,peak-d)}
    assert.ok(backward>width,'a bend alone is not a switchback')
    for(const p of curve.points){
      assert.ok(inside(p,area)&&edgeDistance(p,area)>=margin-1e-6)
      for(const mask of rules.avoid)assert.ok(!inside(p,mask)&&edgeDistance(p,mask)>=margin-1e-6)
    }
  }
  function preview(r:Alignment){
    const proposal=session.propose([{op:'insert',node:{id:'route',name:'试走',body:{
      kind:'path',use:'road',border:false,width,points:r.points,curve:r.curve,gradeLimit:r.limit
    }}}])
    try{
      const proof=verifyPassage(compile(proposal.world),'route',rules)
      assert.ok(proof.maxGrade<=grade+1e-6)
      assert.ok(proof.lengthM>=rise/grade)
      assert.ok(proof.forwardErrorM<1e-5&&proof.reverseErrorM<1e-5)
    }finally{session.discard(proposal.id)}
    assert.equal(session.world,site.world)
  }
  return {all,folds,preview}
}

test('偏心窄选区的真实折返按反向笔迹原路返回，旋转后仍能双向试走',()=>{
  for(const angle of [0,37,-82]){
    const f=hill(angle),b=hill(angle,8.6,.105,true)
    assert.ok(f.folds.length)
    assert.deepEqual(f.folds.map(r=>r.points),b.folds.map(r=>r.points.slice().reverse()))
    const first=f.folds.find(r=>new Curve(r.points,r.curve,.85).length>=8.6/.105)!
    assert.ok(first)
    f.preview(first)
  }
})

test('降低坡限会增加所需路程和回头弯数量，台地变低会缩短折返',()=>{
  const mild=hill(21,4,.105,false,0,60)
  const steep=hill(21,8.6,.045,false,0,60)
  const lengths=(roads:Alignment[])=>roads.map(r=>new Curve(r.points,r.curve,.85).length)
  assert.ok(mild.folds.length&&steep.folds.length)
  assert.ok(Math.max(...lengths(mild.folds))<Math.max(...lengths(steep.folds)))
  const multiple=steep.folds.find(r=>new Curve(r.points,r.curve,.85).length>=8.6/.045)
  assert.ok(multiple)
  const axis=multiple.points.map(p=>rotate(p,-21)[0])
  const retreat=axis.map((x,i)=>i>0&&x<axis[i-1]-1e-5)
  assert.ok(retreat.filter((v,i)=>v&&!retreat[i-1]).length>=2)
  steep.preview(multiple)
})

test('避让带不能被跨过，掉头空间不足时不把普通弯道标成折返',()=>{
  const partial=hill(18,8.6,.105,false,0,28,[rect([0,-6],84,.01)])
  assert.ok(partial.folds.length)
  const narrow=hill(0,8.6,.105,false,0,12)
  assert.equal(narrow.folds.length,0)
  assert.ok(narrow.all.some(r=>r.kind==='follow'))
  assert.equal(hill(32,0).folds.length,0)
})

test('端点同高时依照沿线起伏调整回头弯位置',()=>{
  const centres:number[]=[]
  for(const x of [-18,18]){
    const session=new Session(blank())
    const base=session.propose([{op:'insert',node:{id:'ridge',name:'局部高地',body:{
      kind:'patch',mode:'raise',amount:3,fade:9,area:rect([x,0],20,50)
    }}}])
    const site=compile(session.approve(base.id))
    const ink=new Curve([[-40,0],[40,0]],0,.25)
    const lines=traverses(site,constraintsSchema.parse({maxGrade:.1}),ink,rect([0,0],96,46),2)
    const line=lines.find(r=>r.kind==='switchback')!
    assert.ok(line)
    const reverse=line.points.filter(([a],i)=>i&&a<line.points[i-1][0])
    centres.push(reverse.reduce((s,p)=>s+p[0],0)/reverse.length)
  }
  assert.ok(Math.abs(centres[0]-centres[1])>2)
})
