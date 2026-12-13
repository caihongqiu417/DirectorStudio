import assert from 'node:assert/strict'
import test from 'node:test'
import {blank,compile,Session,suggest,task,type IntentContext,type Provider,type Task} from '../sdk/index.js'
import {bindCrossing,checkRelations,surveyCrossing} from '../sdk/limited-planning.js'
import {quotedFloors,readBuildingBrief} from '../sdk/building-brief.js'
const brief={different:'',storeys:'',finish:'',wall:'未指定',occupancy:'未知',only:''}

const scope:IntentContext={scope:'add',selection:{ids:[]}}
const signal=new AbortController().signal
const room='留一扇高门，让运输平台开进去。'
const programme={evidence:'留一扇高门',scope:'只建一栋',extra:'',space:'大跨高门',
  frame:'未指定',wall:'未指定',dimensions:'',load:'运输平台',length:8}
const survey={route:'其他',quote:'',side:'未知',travel:'未知',objects:'其他',count:0,building:programme}
const house={action:'build',name:'任意名称',frame:'portal',width:6,depth:14,floors:1,
  floorHeight:4,wall:'brick',trim:'metal',roof:'flat',entry:'front',tiles:'metal',at:'北'}
const response=(...actions:unknown[])=>({summary:'提交预览',actions})
const actions=(q:Task)=>(q.schema.properties as any).actions
const provider=(...responses:unknown[]):Provider=>async()=>({model:'test',plan:responses.shift()})
const site=compile(blank())

test('space for a quoted load uses the full scale, both walls and two-way foot traffic',async()=>{
  const good=response(house)
  for(const invalid of [{depth:9},{depth:12,scale:.8},{entry:'closed'}]){
    const out=await suggest(provider(survey,response({...house,...invalid}),good),site,scope,room,[],signal)
    assert.deepEqual(out.instructions,good)
  }
  const request=room+'进深九米。'
  const size={...survey,building:{...programme,dimensions:'进深九米'}}
  const exact=response({...house,depth:9})
  const authored=await suggest(provider(size,exact),site,scope,request,[],signal)
  assert.deepEqual(authored.instructions,exact)
})

test('authoring size guidance does not reject valid smaller portals',async()=>{
  const result=await suggest(provider(survey,response(house)),site,scope,room,[],signal)
  assert.equal(result.ops.length,1)
  assert.match(result.notes.join(''),/运输平台.*8 米/)
  const session=new Session(site.world)
  const preview=session.propose(result.ops)
  const type=preview.world.nodes[0].body
  assert.ok(type.kind==='building'&&type.width===6&&type.floorHeight===4&&type.frame==='portal')
  session.discard(preview.id)
  assert.equal(session.world.nodes.length,0)
  assert.equal(session.revision,0)
})

test('independent plan checking retries one contradictory response, preserving explicit frame and finish',async()=>{
  const authored={...survey,building:{...programme,frame:'timber',wall:'brick'}}
  const good=response({...house,frame:'timber',trim:'wood'})
  for(const bad of [response(house),response({...house,frame:'timber',wall:'metal'}),
    response({...house,frame:'timber',count:2}),response({...house,frame:'timber'},{action:'place',asset:'pine',name:'树',at:'北'})]){
    const request='木构红砖墙。'+room
    const out=await suggest(provider(authored,bad,good),site,scope,request,[],signal)
    assert.deepEqual(out.instructions,good)
    await assert.rejects(suggest(provider(authored,bad,bad),site,scope,request,[],signal))
  }
})

test('absent evidence, multiple building classes and extra objects are not forced into a single build',()=>{
  for(const building of [{...programme,evidence:'另一条指令'},{...programme,space:'不适用'}]){
    const input=task(site,scope,room),before=structuredClone(input)
    assert.equal(bindCrossing(input,{...survey,building},room),undefined)
    assert.deepEqual(input,before)
  }
  const input=task(site,scope,room+'另放长椅')
  bindCrossing(input,{...survey,building:{...programme,extra:'长椅'}},room+'另放长椅')
  assert.ok(actions(input).items.oneOf.some((v:any)=>v.properties.action.const==='place'))
})

test('a single-building instruction survives an unquoted guess about a road bearing',()=>{
  const input=task(site,scope,room)
  bindCrossing(input,{...survey,route:'直路',side:'东',travel:'东到西'},room)
  assert.equal(actions(input).maxItems,1)
  assert.deepEqual(actions(input).items.oneOf.map((v:any)=>v.properties.action.const),['build'])
})

test('a quoted route and building row agree on direction, location, group count and structural requirements',async()=>{
  const request=room+'在南边自东向西修路，沿路建两座。'
  const info={...survey,route:'直路',quote:'自东向西',side:'南',travel:'东到西',count:2,
    building:{...programme,scope:'其他'}}
  const road={action:'straight',name:'路',from:'东',side:'南',surface:'paving',width:4}
  const {at,...rest}=house
  const row={...rest,count:2,along:'路'}
  const good=response(road,row)
  const repeated=await suggest(provider(info,good),site,scope,request,[],signal)
  const preview=new Session(site.world).propose(repeated.ops)
  const created=preview.world.nodes.filter(n=>n.body.kind==='building')
  assert.deepEqual(created.map(n=>n.scale),[[1,1,1],[1,1,1]])
  const input=task(site,scope,request)
  bindCrossing(input,info,request)
  const b=actions(input).items.oneOf.find((v:any)=>v.properties.action.const==='build')
  assert.ok(b.required.includes('floorHeight')&&!b.required.includes('at'))
  assert.equal(actions(input).maxItems,2)
  for(const bad of [response({...road,side:'北'},row),response(road,{...row,frame:'timber'}),
    response(road,{...row,count:1}),response(road,{...row,trim:undefined})]){
    const out=await suggest(provider(info,bad,good),site,scope,request,[],signal)
    assert.deepEqual(out.instructions,good)
  }
})

test('selected edit grammar retains only applicable new building properties',()=>{
  const s=new Session({...blank(),nodes:[
    {id:'b',name:'建筑',position:[-10,0,0],body:{kind:'building'}},
    {id:'p',name:'物件',position:[10,0,0],body:{kind:'prop',asset:'pine'}},
  ]})
  const local=compile(s.world)
  for(const id of ['b','p']){
    const input=task(local,{scope:'selected',selection:{ids:[id]}},'调整属性')
    const fields=actions(input).items.oneOf.find((v:any)=>v.properties.action.const==='edit').properties
    for(const key of ['depth','frame','trim','tiles','floorHeight'])assert.equal(key in fields,id==='b')
  }
  assert.ok((surveyCrossing(room).schema.properties as any).building.properties.frame.enum.includes('portal'))
})

test('a quoted passage cannot be locked to an unframed wall by the first observation',async()=>{
  const request='石墙小屋，能从前门走到后门。'
  const evidence={...survey,building:{...programme,evidence:'石墙小屋',load:'',length:0,space:'普通开间',frame:'ruin',wall:'stone'},
    links:{doorway:'从前门走到后门',entry:'前后相通',bend:''}}
  const valid=response({...house,frame:'beam',wall:'stone',entry:'through'})
  const wrong=response({...house,frame:'ruin',wall:'stone',entry:'closed'})
  const result=await suggest(provider(evidence,brief,wrong,valid),site,scope,request,[],signal)
  assert.deepEqual(result.instructions,valid)
  const input=task(site,scope,request)
  bindCrossing(input,evidence,request)
  const build=actions(input).items.oneOf.find((v:any)=>v.properties.action.const==='build')
  assert.ok(!build.properties.frame.enum.includes('colonnade'))
  assert.deepEqual(build.properties.entry.enum,['through'])
})

test('a wall without a lintel cannot be asked for a through door, including on retry',()=>{
  for(const frame of ['colonnade','ruin']){
    const input=task(site,scope,room)
    const binding=bindCrossing(input,{...survey,building:{...programme,load:'',length:0,frame}},room)
    const build=actions(input).items.oneOf.find((v:any)=>v.properties.action.const==='build')
    assert.deepEqual(build.properties.entry.enum,['closed'])
    assert.throws(()=>binding!.verify(response({...house,frame,entry:'front'}) as any))
  }
})

test('an actual bend needs a quote and noncollinear controls after reversing or rotating',()=>{
  const request='修条曲折的小路。'
  const base={...survey,route:'弯路',building:undefined,links:{doorway:'',entry:'未指定',bend:'曲折'}}
  const bind=bindCrossing(task(site,scope,request),base,request)!
  const path=(...points:unknown[])=>response({action:'path',name:'小路',use:'road',width:2,points}) as any
  assert.throws(()=>bind.verify(path('东','中心','西')))
  assert.throws(()=>bind.verify(path([8,92],[40,60],[70,30])))
  bind.verify(path('西','北','东'))
  bind.verify(path([92,8],[68,61],[21,79]))
  assert.equal(bindCrossing(task(site,scope,request),base,'笔直的小路'),undefined)
})

test('a row still has one road when the provider mistakes its endpoint for a side',()=>{
  const request='东西向，从东向西布置，一栋沿街房。'
  const input=task(site,scope,request)
  bindCrossing(input,{route:'直路',quote:'从东向西',side:'西',travel:'东到西',objects:'同类路旁建筑',count:1},request)
  const list=actions(input).items.oneOf
  assert.deepEqual(list.map((v:any)=>v.properties.action.const).sort(),['build','straight'])
  const road=list.find((v:any)=>v.properties.action.const==='straight')
  assert.deepEqual(road.properties.side.enum,['中心'])
})

test('one extra observation resolves an uncertain entry without losing the original scope',async()=>{
  const request='盖一座高门店铺，可以从另一侧离开。'
  const source={...survey,building:{...programme,frame:'ruin',evidence:'高门店铺',load:'',length:0},
    links:{doorway:'可以从另一侧离开',entry:'未指定',bend:''}}
  const review={door:'前后相通',curve:'',use:'其他',extra:''}
  const valid=response({...house,entry:'through'})
  const result=await suggest(provider(source,review,brief,valid),site,scope,request,[],signal)
  assert.deepEqual(result.instructions,valid)
  const noCalls:Provider=async()=>{throw Error('unexpected request')}
  await checkRelations(source,'其他布局',noCalls,signal)
  const aborted=new AbortController()
  await assert.rejects(checkRelations(source,request,async()=>{
    aborted.abort()
    return {model:'test',plan:review}
  },aborted.signal),{name:'AbortError'})
})

test('a confirmed curved roadside lot cannot silently add an unrelated prop',async()=>{
  const request='修条曲折的小路，路边一座残墙。'
  const raw={...survey,route:'弯路',building:{...programme,frame:'ruin',evidence:'残墙',load:'',length:0,scope:'其他'},
    links:{doorway:'',entry:'未指定',bend:''}}
  const relation={door:'未指定',curve:'曲折',use:'路旁一栋',extra:''}
  const info=await checkRelations(raw,request,provider(relation),signal)
  const input=task(site,scope,request)
  const binding=bindCrossing(input,info,request)!
  const path={action:'path',name:'路',use:'road',width:2,points:['南','西','北']}
  const b={...house,entry:'closed',along:'路',at:undefined,frame:'ruin'}
  assert.deepEqual(actions(input).items.oneOf.map((v:any)=>v.properties.action.const).sort(),['build','path'])
  binding.verify(response(path,b) as any)
  assert.throws(()=>binding.verify(response(path,b,{action:'place',asset:'pine'}) as any))
})

test('curved road material and horizontal axis need traceable evidence',async()=>{
  const request='曲折的砂砾路，自北向南。'
  const raw={route:'弯路',quote:'自北向南',objects:'无',count:0,side:'未知',travel:'未知',
    links:{bend:'',entry:'未指定',doorway:''}}
  const read=async(bearing:string,paving:string)=>{
    const details={curve:'曲折',door:'未指定',use:'其他',extra:'',
      road:{direction:'北到南',bearing,surface:'gravel',paving}}
    const evidence=await checkRelations(raw,request,provider(details),signal)
    return bindCrossing(task(site,scope,request),evidence,request)!
  }
  const plan=(points:string[],surface='gravel')=>response({action:'path',name:'通道',points,width:4,use:'road',surface}) as any
  const rule=await read('自北向南','砂砾')
  rule.verify(plan(['北','东','南']))
  assert.throws(()=>rule.verify(plan(['南','东','北'])))
  assert.throws(()=>rule.verify(plan(['西','南','东'])))
  assert.throws(()=>rule.verify(plan(['北','东','南'],'dirt')))
  const doubtful=await read('纵向','砂石')
  doubtful.verify(plan(['西','南','东'],'dirt'))
})

test('verbatim quantities distinguish the floor count from an ordinal, a partial number or a row count',()=>{
  for(const [value,n] of [['十二层',12],['两层',2],['71 层',71],['八十层',80]] as const)
    assert.equal(quotedFloors('每栋'+value+'住宅',value),n)
  for(const [source,fragment] of [['十二层','二层'],['第 2 层','2 层'],['五栋','五层'],['3.5层','5层'],['81层','81层'],['十层','一层']])
    assert.equal(quotedFloors(source,fragment),undefined)
})

test('a single brief cannot transfer a finish or storey count across different buildings',async()=>{
  const request='二层木屋和三层灰楼'
  assert.equal(await readBuildingBrief(request,provider({...brief,storeys:'二层',different:'三层灰楼'}),signal),undefined)
  const result=await readBuildingBrief('做个门房',provider({...brief,finish:'砌石',wall:'stone',storeys:'两层'}),signal)
  assert.equal(result?.wall,undefined)
  assert.equal(result?.floors,undefined)
})

test('a source-backed storey count and finish constrain the retry, preserving the authoring session',async()=>{
  const request='只放一座三层玻璃房。'
  const raw={...survey,building:{...programme,space:'普通开间',load:'',length:0,evidence:'玻璃房'},
    links:{doorway:'',entry:'未指定',bend:''}}
  const schedule={...brief,storeys:'三层',finish:'玻璃',wall:'glass',only:'一座三层玻璃房'}
  const valid={...house,frame:'beam',floors:3,wall:'glass'}
  for(const invalid of [{floors:2},{wall:'wood'}]){
    const result=await suggest(provider(raw,schedule,response({...valid,...invalid}),response(valid)),site,scope,request,[],signal)
    assert.deepEqual(result.instructions,response(valid))
    assert.equal(site.world.nodes.length,0)
  }
})

test('the same material noun keeps its catalogue ID when road and wall finishes disagree with a model label',async()=>{
  const {clarifyCrossing}=await import('../sdk/limited-planning.js')
  const {quotedMaterial}=await import('../sdk/material-terms.js')
  for(const [word,id] of [['砾石路面','gravel'],['砂砾','gravel'],['石板路','paving'],['柏油路','asphalt'],
    ['工业地坪','concrete'],['水泥墙','cement'],['红砖房','brick'],['金属屋面','metal'],['石砌','stone']])
    assert.equal(quotedMaterial(word),id)
  assert.equal(quotedMaterial('不认识的石板纹'),undefined)
  const request='从东到西铺一条碎石路，旁边一座砖房。'
  const raw={...survey,route:'直路',objects:'同类路旁建筑',count:1,quote:'从东到西',travel:'西到东',
    building:{...programme,load:'',length:0,space:'普通开间',evidence:'砖房',wall:'metal'},
    links:{doorway:'',entry:'未指定',bend:''}}
  const evidence=await clarifyCrossing(raw,request,provider({quote:'碎石路',material:'石板'},
    {...brief,finish:'砖',wall:'wood'}),signal)
  assert.equal(evidence.travel,'东到西')
  assert.equal(evidence.road?.surface,'gravel')
  assert.equal(evidence.building?.wall,'brick')
  const rule=bindCrossing(task(site,scope,request),evidence,request)!
  const path={action:'straight',name:'街',from:'东',side:'中心',width:3,surface:'gravel'}
  const b={...house,frame:'timber',count:1,at:undefined,along:'街'}
  rule.verify(response(path,b) as any)
  assert.throws(()=>rule.verify(response({...path,surface:'paving'},b) as any))
  await assert.rejects(clarifyCrossing(raw,request,provider({quote:'伪造',material:'石板'}),signal))
})

test('conflicting quantities are not shared even when both groups occur inside the first quote',async()=>{
  const text='十层办公楼和二层购物楼'
  const plan={...brief,different:'二层购物楼',storeys:'十层'}
  assert.equal(await readBuildingBrief(text,provider(plan),signal,text),undefined)
})

test('a direction in an entrance quote overrides the reverse enum when reviewing a bend',async()=>{
  const text='从西入口向东修条弯路'
  const info=await checkRelations({route:'弯路',quote:'从西入口向东',side:'未知',travel:'东到西',objects:'无',count:0,
    links:{entry:'未指定',bend:'',doorway:''}},text,provider({curve:'弯路',door:'未指定',use:'其他',extra:'',
    road:{bearing:'从西入口向东',direction:'东到西',paving:'',surface:'未指定'}}),signal)
  assert.equal(info.road?.direction,'西到东')
})
