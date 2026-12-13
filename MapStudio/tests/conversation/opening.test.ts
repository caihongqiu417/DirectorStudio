import assert from 'node:assert/strict'
import test from 'node:test'
import {blank,compile,Session,type Provider} from '../../sdk/index.js'
import {proposeTurn} from '../../sdk/conversation/index.js'
import {chooseLot} from '../../sdk/conversation/lot.js'

const model='test',signal=new AbortController().signal
const building={action:'build',at:[50,50],name:'成品库',width:8,depth:6,entry:'front',floors:1,frame:'beam',roof:'hip',wall:'wood'} as const
const land={action:'land',span:120,relief:14,form:'hills',ground:'meadow',cover:.6} as const
const facts={architecture:'成品库',buildings:1,elevation:'高处',roads:0}
const mocked=(brief:object,plan:object):Provider=>async task=>({model,
  plan:'architecture' in (task.schema.properties as object)?brief:plan})
async function build(request:string,provider:Provider,world=blank()){
  const session=new Session(world)
  const result=await proposeTurn({world:session.world,request},provider,signal)
  assert.equal(result.kind,'candidates',JSON.stringify(result.ambiguities))
  const base=session.world,p=session.propose(result.candidates[0].ops)
  assert.equal(session.world,base)
  session.discard(p.id)
  assert.equal(session.world,base)
  return p.world
}
test('空地图里地貌与时段可以共同约束建筑，旧工程和已调光的场地不扩大权限',async()=>{
  const reply={summary:'试放',terrain:land,structures:[building],weather:{action:'sky',hour:8},items:[]}
  const words='想在山上盖座早晨开门的成品库'
  const world=await build(words,mocked(facts,reply))
  assert.equal(world.sky.hour,8)
  assert.equal(world.nodes.length,1)
  assert.equal(world.terrain.form,'hills')
  let calls=0
  const denied:Provider=async task=>{
    calls++
    assert(!('architecture' in (task.schema.properties as object)))
    return {model,plan:{summary:'试放',actions:[land,building]}}
  }
  for(const old of [world,{...blank(),sky:{...blank().sky,hour:6}}]){
    const result=await proposeTurn({world:old,request:words},denied,signal)
    assert.equal(result.kind,'question')
  }
  assert(calls>=2)
})
test('同一座建筑在大小地图上按实际地势选址，无指定高度时保留布局',()=>{
  for(const seed of [18,347,3902])for(const span of [90,250]){
    const world=blank('地势',seed)
    const site={...land,span,relief:span/8}
    const b={...building,at:[50,50] as [number,number]}
    const height=([x,z]:number[])=>compile({...world,terrain:{...world.terrain,...site}}).ground.height([(x/100-.5)*span,(z/100-.5)*span])
    const high=chooseLot(world,site,b,'高处')!,low=chooseLot(world,site,b,'低处')!
    assert(height(high)>height(low))
    assert(!chooseLot(world,site,b,'不限'))
  }
})
test('道路两侧按地块关系排布，转向后仍分居两边',async()=>{
  for(const points of [['北','南'],['西','东']]){
    const w=await build('两侧各有一栋，中间走一条小路',mocked({...facts,buildings:2,roads:1},{
      summary:'试放',structures:[building,{...building,name:'展示馆'}],items:[],
      routes:[{action:'path',name:'步道',points,use:'road',width:3}]}))
    const [a,b]=w.nodes.filter(n=>n.body.kind==='building')
    assert.equal(a.anchor?.path,b.anchor?.path)
    assert(a.anchor!.side*b.anchor!.side<0)
  }
})
test('单灯未指定位置才试放在建筑外，明确灯位保持原位',async()=>{
  for(const at of [undefined,[20,30]]){
    const w=await build('想在山谷里搭个有灯的仓库',mocked(facts,{
      summary:'试放',terrain:land,structures:[building],
      items:[{action:'light',name:'照明',lift:4,color:'#ffbb77',distance:16,power:90,at}]}))
    const [house,light]=w.nodes
    if(at)assert.deepEqual(light.position,[-36,4,-24])
    else assert(Math.hypot(light.position[0]-house.position[0],light.position[2]-house.position[2])>building.depth/2)
  }
})
test('分区校验不允许无关的天气、对象和额外建筑混入，错误可再次规划',async()=>{
  const correct={summary:'试放',structures:[building],weather:{action:'sky',haze:.6},items:[]}
  for(const invalid of [{weather:{action:'sky',haze:.4,hour:10}},{structures:[building,building]},
    {items:[land]},{other:[land]}]){
    let calls=0
    const w=await build('想建一栋雾里的成品库',async task=>{
      if('architecture' in (task.schema.properties as object))return {model,plan:facts}
      return {model,plan:++calls===1?{...correct,...invalid}:correct}
    })
    assert.equal(calls,2)
    assert.equal(w.nodes.length,1)
    assert.deepEqual(w.sky,{...blank().sky,haze:.6})
  }
})
test('只有天气描述时缺少建筑证据，不能授权放房子',async()=>{
  const result=await proposeTurn({world:blank(),request:'想要一点雾气'},async task=>({
    model,plan:'architecture' in (task.schema.properties as object)?facts:
      {summary:'雾',actions:[building,{action:'sky',haze:.55}]}
  }),signal)
  assert.equal(result.kind,'question')
})

test('精确边长和明确限制交由完整的原规划器，不能套用空场尺寸',async()=>{
  const log:string[]=[]
  const provider:Provider=async task=>{
    assert(!('architecture' in (task.schema.properties as object)))
    log.push('ordinary')
    return {model,plan:{summary:'临路',actions:[building]}}
  }
  await build('只在林边建个仓库',provider)
  await build('在边长三十米的空地上盖座小楼',provider)
  assert.equal(log.length,2)
})
