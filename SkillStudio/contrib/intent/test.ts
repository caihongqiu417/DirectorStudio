import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {readFileSync,writeFileSync} from 'node:fs'
import {createSkill,emptyProject,Session,projectSchema,type Changes} from '../../sdk/document.js'
import {plan,type PlanInput} from './index.js'

const base=emptyProject()
base.scene='dusk' // 已交付样例的拍摄场地
base.skills=[createSkill('起势','opening'),{...createSkill('回响','echo'),effect:'freeze'}]
base.graph={edges:[{from:'opening',to:'echo',when:'finish',wait:0,passive:false}],positions:{opening:{x:20,y:20},echo:{x:280,y:20}}}
const input:PlanInput={project:base,activeId:'opening',selectedIds:['echo'],text:'',time:0.4,revision:0}
const cases:[string,Changes|null][]=[
 ['它换成金色',{color:'#ffc25c'}],['改成粉色',{color:'#ff8dcd'}],['用紫色',{color:'#b285ff'}],['边缘换成白色',{accent:'#edffff'}],
 ['拖尾用红色',{look:{trail:'#ff404b'}}],['命中改为绿色',{look:{impact:'#81f792'}}],['蓄力设为青色',{look:{charge:'#4dfae1'}}],
 ['把它改成左手',{hand:'left'}],['这段用双手',{hand:'center'}],['换成聚气',{action:'gather'}],['改为跃起',{action:'leap'}],
 ['同时横扫',{action:'sweep'}],['改为直线',{path:'line'}],['换成追踪',{path:'home'}],['用折返',{path:'return'}],
 ['换成灵珠',{shape:'orb'}],['设为星环',{shape:'ring'}],['换成棱晶',{shape:'crystal'}],['用风声',{sound:'wind'}],
 ['改为无声',{sound:'off'}],['设为脉冲',{sound:'pulse'}],['镜头往上十米',null],['用推近',{camera:'push'}],
 ['不要拖尾',{tail:false}],['不要冰冻',{effect:'none'}],['改为定身',{effect:'root'}],['释放五枚',{count:5}],
 ['冷却四秒',{cooldown:4}],['间隔半秒',{interval:.5}],['每秒九米',{speed:9}],['射程十八米',{range:18}],
 ['范围三米',{area:3}],['持续七秒',{duration:7}],['用羽扇',{prop:'fan'}],['换成法杖',{prop:'staff'}],
 ['横扫，同时左手',{action:'sweep',hand:'left'}],['保留动作，改成红色',{color:'#ff404b'}],
 ['定身，如果下雨就取消',null],['用脚本生成粒子',null],['第二十段改为直线',null]
]
let success=0, missed=0,extra=0,unsupported=0
const start=performance.now()
for(const [text,delta] of cases){
  const result=await plan({...input,text})
  const expected=structuredClone(base)
  Object.assign(expected.skills[1],delta??{})
  if(result.unresolved.length)unsupported++
  const valid=isDeepStrictEqual(result.project,expected)
  if(valid&&!!delta===!result.unresolved.length)success++
  if(delta&&(result.unresolved.length||Object.entries(delta).some(([k,v])=>!isDeepStrictEqual(Reflect.get(result.project.skills[1],k),v))))missed++
  const untouched=structuredClone(result.project)
  for(const k of Object.keys(delta??{})){
    if(Object.hasOwn(base.skills[1],k))Reflect.set(untouched.skills[1],k,Reflect.get(base.skills[1],k))
    else Reflect.deleteProperty(untouched.skills[1],k)
  }
  if(!isDeepStrictEqual(untouched,base))extra++
}
console.log({cases:cases.length,success,missed,extra,unsupported,ms:performance.now()-start})
const critical=await plan({...input,text:'第二段不要冰，换成花，第一段的动作颜色都别动'})
assert.deepEqual(critical.unresolved,[])
assert.deepEqual(critical.project.skills[0],base.skills[0])
assert.equal(critical.project.skills[1].form?.blade,'petal')
assert.equal(critical.project.skills[1].effect,'none')
const sample=new URL('./flower.skillproject',import.meta.url)
if(process.argv.includes('--sample'))writeFileSync(sample,JSON.stringify(critical.project,null,2))
assert.deepEqual(projectSchema.parse(JSON.parse(readFileSync(sample,'utf8'))),critical.project)
for(const [connector,when] of [['然后','finish'],['命中后','contact'],['落空后','miss'],['生效后','active'],['出手时','release']]){
 const candidate=await plan({...input,project:emptyProject(),activeId:null,selectedIds:[],text:'先腾空'+connector+'星环'})
 assert.deepEqual(candidate.unresolved,[])
 assert.equal(candidate.project.graph?.edges[0].when,when)
 assert.equal(candidate.project.skills.length,2)
}
const session=new Session(base)
let resume!:(value:readonly string[])=>void
const old=plan({...input,text:'红色'},()=>new Promise(resolve=>{resume=resolve}))
session.propose(critical.project,critical.revision)
resume(['红色'])
const late=await old
assert.throws(()=>session.propose(late.project,late.revision),/旧/)
assert.deepEqual(session.current,critical.project)
assert.deepEqual(session.accepted,base)
assert.equal(success,40)
const parallel=await plan({...input,text:'命中后同时放出星环和灵珠'})
assert.deepEqual(parallel.unresolved,[])
assert.deepEqual(parallel.project.graph?.edges.slice(-2).map(e=>[e.from,e.when,e.passive]),[['echo','contact',true],['echo','contact',true]])
const segmented=await plan({...input,text:'左手横扫'},async()=>['左手','横扫'])
assert.equal(segmented.project.skills[1].hand,'left')
assert.equal(segmented.project.skills[1].action,'sweep')
