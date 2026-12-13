import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,nodeSchema,type Node,type XZ} from '../sdk/model.js'
import {compile} from '../sdk/compiler.js'
import {Session,readWorld} from '../sdk/session.js'
import {entrySlabs} from '../sdk/structure.js'
import {rect,worldXZ} from '../sdk/geometry.js'
import {fitProfile,type Station} from '../sdk/profile-fit.js'

function near(a:number,b:number,tolerance=1e-7){
  assert.ok(Math.abs(a-b)<tolerance,a+' ≠ '+b)
}
function road(id:string,points:XZ[],gradeLimit?:number,width=4,curve=0){
  return nodeSchema.parse({id,name:id,body:{kind:'path',points,width,curve,
    ...(gradeLimit===undefined?{}:{gradeLimit})}})
}
function scene(nodes:Node[],relief=3,span=96){
  return readWorld({...blank('坡面',82,'test'),terrain:{
    profile:'weathered',gradeEntries:true,form:'hills',span,relief,bearing:36},nodes})
}
function patch(mode:'level'|'water'|'protect'|'raise',center:XZ,size:number,amount=1,fade=0){
  return nodeSchema.parse({id:mode,name:mode,body:{kind:'patch',mode,area:rect(center,size),amount,fade}})
}

test('an opt-in edit, discard, save, undo and lock all query the same ground as traversal',()=>{
  const points:XZ[]=[[0,-36],[0,36]]
  const source=road('north',points),graded=road('north',points,.18)
  const s=new Session(scene([source],9))
  const before=s.world,old=compile(before).ground
  assert.equal(old.roadbeds,undefined)
  assert.ok(!('gradeLimit' in before.nodes[0].body))
  assert.equal(compile(scene([{...graded,visible:false}])).ground.roadbeds,undefined)
  const preview=()=>s.propose([{op:'replace',node:graded}])
  const first=preview()
  assert.equal(s.world,before)
  const g=compile(first.world).ground,r=g.decks[0],report=g.roadbeds!.reports.get('north')!
  assert.deepEqual(r.curve.points,old.decks[0].curve.points)
  assert.equal(r.width,old.decks[0].width)
  let last=0,cut=0,fill=0,grade=0
  for(let i=0;i<=576;i++){
    const p=r.curve.at(i/576).point
    const y=g.height(p),dy=y-old.height(p)
    cut=Math.max(cut,-dy)
    fill=Math.max(fill,dy)
    if(i)grade=Math.max(grade,Math.abs(y-last)*8)
    else near(dy,0)
    if(i===576)near(dy,0)
    near(g.streetHeight(r,p),y+.055)
    near(g.roadHeight(r,i/576),g.floor(p))
    near(g.deckAt(r,p,false)!.y,y+.055)
    for(const x of [-2.2,-2,2,2.2])near(g.height([x,p[1]]),y)
    near(g.height([20,p[1]]),old.height([20,p[1]]))
    last=y
  }
  assert.ok(cut+fill>.3&&grade<=.18+1e-7)
  near(cut,report.maxCut)
  near(fill,report.maxFill)
  near(grade,report.peakGrade)
  s.discard(first.id)
  assert.equal(s.world,before)
  const saved=s.approve(preview().id)
  assert.deepEqual(compile(readWorld(JSON.parse(JSON.stringify(saved)))).ground.roadbeds!.reports.get('north'),report)
  const locked=compile(scene([{...graded,locked:true}],9)).ground
  assert.deepEqual(locked.roadbeds!.reports.get('north'),report)
  assert.equal(s.approve(s.undo().id),before)
})

test('nonuniformly scaled portal pads and both sets of steps survive grading alongside a rotated road',()=>{
  for(const span of [48,96,192]){
    const width=span/24
    const route=(reverse:boolean,limit?:number):Node=>{
      const extent=span*.41*(reverse?-1:1)
      return {...road('r',[[0,-extent],[0,extent]],limit,width),rotation:[0,21,0]}
    }
    const hall=(reverse:boolean)=>nodeSchema.parse({id:'hall',name:'厅',scale:[1.22,.87,.85],
      anchor:{path:'r',t:reverse?.57:.43,side:(width/2+5.56)*(reverse?-1:1),face:true},
      body:{kind:'building',frame:'portal',width:7,depth:8,porch:.35,floorHeight:4.8,entry:'through'}})
    const site=(reverse:boolean,limit?:number)=>compile(scene([route(reverse,limit),hall(reverse)],span/16,span))
    const old=site(false),a=site(false,.18),b=site(true,.18)
    const n=a.byId.get('hall')!
    if(n.body.kind!=='building')throw Error()
    near(n.position[1],old.byId.get('hall')!.position[1])
    for(const slab of entrySlabs(n.body))for(const x of [-.5,0,.5])for(const z of [-.5,0,.5]){
      const p=worldXZ(n,[slab.width*x,slab.z+slab.depth*z])
      near(old.ground.height(p),a.ground.height(p))
      near(b.ground.height(p),a.ground.height(p))
    }
    const r=a.ground.decks[0]
    for(let i=0;i<=101;i++)for(const side of [-width,-width/2,0,width/2,width]){
      const q=r.curve.at(i/101,side).point
      near(a.ground.height(q),b.ground.height(q))
    }
    assert.ok(a.ground.roadbeds!.reports.get('r')!.peakGrade<=.18+1e-7)
  }
})

test('intersections keep their original height whether one road or both are graded',()=>{
  const baseline=compile(scene([])).ground
  for(const second of [undefined,.18]){
    const a=road('a',[[-40,0],[40,0]],.18),b=road('b',[[0,-40],[0,40]],second)
    const g=compile(scene([a,b])).ground,reordered=compile(scene([b,a])).ground
    assert.equal(g.roadbeds!.reports.size,second?2:1)
    near(g.height([0,0]),baseline.height([0,0]))
    for(const q of [[1,-1],[0,0],[-1,1],[-3,3],[0,11],[14,0]] as XZ[]){
      near(g.height(q),reordered.height(q))
    }
    if(!second)near(g.height([0,11]),baseline.height([0,11]))
  }
})

test('reversing a loop or a self crossing changes neither the road nor the inside bank',()=>{
  const shapes:XZ[][]=[
    [[-25,-25],[25,-25],[25,25],[-25,25],[-25,-25]],
    [[-28,-28],[28,28],[28,-28],[-28,28]]
  ]
  for(const points of shapes){
    const field=(path:XZ[])=>compile(scene([road('r',path,.18)],9)).ground
    const a=field(points),b=field([...points].reverse())
    const report=a.roadbeds!.reports.get('r')!
    assert.ok(report.peakGrade<=.18+1e-7&&report.peakCross<=1e-7)
    for(let x=-34;x<=34;x++)for(let z=-34;z<=34;z++)near(a.height([x,z]),b.height([x,z]))
    const r=a.decks[0]
    for(let i=0;i<=500;i++){
      const t=i/500
      near(a.roadHeight(r,t,-2),a.roadHeight(r,t,2))
    }
  }
})

test('mirroring a curved road and its raised terrain produces mirrored earthwork',()=>{
  const field=(sign:number)=>{
    const pts:XZ[]=[[-24*sign,-28],[-14*sign,-8],[12*sign,9],[24*sign,30]]
    return compile(scene([road('r',pts,.15,3,.8),patch('raise',[-13*sign,-8],13,4,5)],0)).ground
  }
  const a=field(1),b=field(-1)
  assert.ok(a.roadbeds!.reports.get('r')!.maxCut>1)
  for(let x=-30;x<=30;x++)for(let z=-30;z<=30;z++)near(a.height([x,z]),b.height([-x,z]))
})

test('water, protected ground and impossible fixed elevations fail before a preview can be approved',()=>{
  const pts:XZ[]=[[0,-10],[0,10]],r=road('North',pts,.18)
  for(const [obstacle,reason] of [
    [patch('protect',[0,0],6),/North.*保护区/],
    [patch('water',[0,0],6),/North.*水域/],
    [patch('level',[0,-10],4,12),/North.*端点.*18%/],
  ] as const){
    const s=new Session(scene([road('North',pts),obstacle],0)),before=s.world
    assert.throws(()=>s.propose([{op:'replace',node:r}]),reason)
    assert.equal(s.world,before)
    assert.equal(s.preview,undefined)
  }
  const mask=patch('protect',[4,0],2)
  const g=compile(scene([r,mask])).ground,old=compile(scene([mask])).ground
  for(let x=3.1;x<5;x+=.1)near(g.height([x,0]),old.height([x,0]))
})

test('profile solver shortens the transition if necessary, preserving hard pins, water and level intervals',()=>{
  const pin=(y:number):Station=>({target:y,low:y,high:y,reason:'端点'})
  const rows:Station[]=[pin(0),{target:20,low:.1,high:Infinity},{target:-30,low:-Infinity,high:Infinity},pin(.2)]
  const flat=new Uint8Array([0,1,0])
  const y=fitProfile('窄路',rows,.5,.2,flat)
  const reversed=fitProfile('窄路',[...rows].reverse(),.5,.2,flat)
  for(let i=0;i<4;i++){
    near(y[i],[0,.1,.1,.2][i])
    near(y[i],reversed[3-i])
  }
  assert.throws(()=>fitProfile('窄路',rows,.5,.19,flat),/窄路.*19%/)
})

test('a thin brush or channel between stations cannot be graded away',()=>{
  const r=road('lane',[[0,-20],[0,20]],.18)
  for(const mode of ['water','protect'] as const){
    const stroke=patch(mode,[1.95,.25],.03)
    assert.throws(()=>scene([r,stroke],0),mode==='protect'?/lane.*保护区/:/lane.*水域/)
    assert.doesNotThrow(()=>scene([r,{...stroke,visible:false}],0))
  }
  const channel=nodeSchema.parse({id:'river',name:'支流',body:{kind:'path',use:'river',width:.01,
    points:[[-40,.25],[40,.25]]}})
  assert.throws(()=>scene([r,channel],0),/lane.*河道/)
  assert.doesNotThrow(()=>scene([r,{...channel,visible:false}],0))
})

test('bridge and stair abutments retain their original ground when approached by a road',()=>{
  for(const use of ['bridge','stairs']){
    const crossing=nodeSchema.parse({id:'deck',name:use,body:{kind:'path',use,width:3,
      points:[[0,0],[27,0]],curve:0}})
    const r=road('way',[[0,-40],[0,40]],.18)
    const before=compile(scene([crossing])).ground,after=compile(scene([crossing,r])).ground
    for(const t of [0,.25,.5,.75,1]){
      near(before.roadHeight(before.decks[0],t),after.roadHeight(after.decks[0],t))
    }
    near(before.height([0,0]),after.height([0,0]))
    assert.equal(after.roadbeds!.reports.size,1)
    if(crossing.body.kind!=='path')throw Error()
    const lifted:Node={...crossing,body:{...crossing.body,gradeLimit:.18}}
    assert.throws(()=>scene([lifted]),/贴地道路/)
  }
})

test('a locked prop cannot be carried away by a cut and a constrained pad stays fixed',()=>{
  const pts:XZ[]=[[0,-40],[0,40]]
  const item=nodeSchema.parse({id:'crate',name:'物件',locked:true,position:[1.6,0,12],
    body:{kind:'prop',asset:'crate'}})
  const s=new Session(scene([road('r',pts),item],6))
  assert.throws(()=>s.propose([{op:'replace',node:road('r',pts,.18)}]),/锁定.*物件/)
  assert.equal(s.preview,undefined)
  const hall=nodeSchema.parse({id:'hall',name:'厅',position:[7.61,0,2],
    body:{kind:'building',frame:'portal',width:7,depth:8,porch:.35,floorHeight:4.8,entry:'through'},
    rotation:[0,-90,0]})
  const before=compile(scene([hall])).ground,after=compile(scene([hall,road('r',pts,.18)])).ground
  near(before.pads[0].y,after.pads[0].y)
  assert.ok(after.pads[0].gap([2,2])>0&&after.pads[0].gap([2,2])<.5)
  near(after.height([0,2]),before.pads[0].y)
  near(after.height([2,2]),before.pads[0].y)
})

test('a 10 km profile honours pins at regular intervals, local flats and a 2% cap in either direction',()=>{
  const n=20_000,pitch=.5,limit=.02,level=new Uint8Array(n)
  const rows:Station[]=Array.from({length:n+1},(_,i)=>{
    const target=5*Math.sin(i*.17)+Math.cos(i*.07)
    if(i%200===0){
      const y=.5*Math.sin(i*.001)
      return {target,low:y,high:y,reason:'地基'}
    }
    if(i%53===0)level[i]=1
    return {target,low:-Infinity,high:Infinity}
  })
  const forward=fitProfile('坡路',rows,pitch,limit,level)
  const reverse=fitProfile('坡路',[...rows].reverse(),pitch,limit,level.slice().reverse())
  for(let i=0;i<=n;i++){
    near(forward[i],reverse[n-i])
    if(rows[i].reason)near(forward[i],rows[i].low)
    if(i<n)assert.ok(Math.abs(forward[i+1]-forward[i])<=(level[i]?0:pitch*limit)+1e-8)
  }
  assert.throws(()=>scene([road('oversize',[[-20_000,0],[20_000,0]],.2,20)]),/oversize.*分段/)
})

test('the dry roadbed includes shoulder, curved join and round end in either direction',()=>{
  // The pavement itself is dry. Only the round-ended earthwork reaches
  // the water plane, in particular behind the cut at a fixed terminus.
  const line:XZ[]=[[-12,0],[0,0],[0,12]]
  for(const center of [[-14.6,0],[0,14.6],[1.8,-1.8],[-5,2.6]] as XZ[]){
    const pond=patch('level',center,.65,-2)
    for(const pts of [line,line.slice().reverse()]){
      const before={...scene([pond,road('r',pts)],0),terrain:{form:'plane',span:50,water:-1}}
      const s=new Session(before)
      assert.throws(()=>s.propose([{op:'replace',node:road('r',pts,.18)}]),/离水太近/)
      assert.equal(s.revision,0)
      assert.equal(s.preview,undefined)
      const safe=s.propose([{op:'replace',node:road('r',pts,.18,2)}])
      near(compile(safe.world).ground.height(center),-2)
      s.discard(safe.id)
    }
  }
})

test('sub-grid sculpted hollows use their own contours and final terrain, even when the centre falls between probes',()=>{
  for(const mode of ['level','raise'] as const)for(const width of [.05,.10,.20,.30]){
    const hole=patch(mode,[-7.125,3.625],width,-2)
    const pts:XZ[]=[[-10,0],[10,0]]
    const before={...scene([hole,road('r',pts,undefined,6)],0),terrain:{form:'plane',span:50,water:-1}}
    const s=new Session(before)
    const op={op:'replace' as const,node:road('r',pts,.18,6)}
    assert.throws(()=>s.propose([op]),/离水太近/)
    const fill={...patch('level',[-7.125,3.625],1,0),id:'repaired'}
    assert.doesNotThrow(()=>s.propose([{op:'insert',node:fill},op]))
    assert.equal(s.revision,0)
  }
})
