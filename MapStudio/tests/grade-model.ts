/** Exercise actual provider outputs. Check all unchanged fields, including road width and alignment. */
import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import {isDeepStrictEqual as same} from 'node:util'
import {unzipSync,strFromU8} from 'fflate'
import {readWorld,Session,compile,interpret,type World} from '../sdk/index.js'
import {trial,root} from './model-lab.js'
const inputs:[string,string,string,number|undefined,number|undefined][]=[
  ['port','hall-live-v2/port','帮我把这条路整平，别动路线。',undefined,18],
  ['gentle','hall-live-v2/port','整平这条路，坡度不要超过12%。',undefined,12],
  ['banks','hall-bends/dunes','这条路太颠了，帮我把坡放缓，别加别的东西。',undefined,18],
  ['garden','hall-siting/gardens','把选中的路整平，最大坡度改为15%。',undefined,15],
  ['restore','hall-live-v2/port','取消整平，恢复沿着地面起伏。',12,undefined],
  ['paint','hall-live-v2/port','只换成石板路面，其他保持不变。',18,18],
  ['width','hall-live-v2/port','把路宽改成四米，别动坡度。',12,12],
  ['ordinary','hall-live-v2/port','只要改宽到六米。',undefined,undefined],
]
for(const [id,path,request,from,to] of inputs){
  if(process.env.CASES&&!process.env.CASES.split(',').includes(id))continue
  const file=await readFile(join(root,'..',path,'reopened.zaojing'))
  const session=new Session(JSON.parse(strFromU8(unzipSync(file)['world.json'])))
  const road=compile(session.world).ground.decks[0].node.id
  const context={scope:'selected' as const,selection:{ids:[road]}}
  if(from){
    const p=session.propose(interpret(compile(session.world),{summary:'准备起点',actions:[{action:'edit',target:'selection',gradePercent:from}]},context))
    session.approve(p.id)
  }
  const expected:World=structuredClone(session.world)
  const b=expected.nodes.find(n=>n.id===road)!.body
  if(b.kind!=='path')throw Error()
  if(to===undefined)delete b.gradeLimit
  else b.gradeLimit=to/100
  if(id==='paint')b.surface='paving'
  if(id==='width')b.width=4
  if(id==='ordinary')b.width=6
  await trial({mode:'text7',id,request,source:session.world,context,refs:[],goal:{from,to,road},evaluate:after=>{
    const report=after.ground.roadbeds?.reports.get(road)
    const pass=same(readWorld(expected),after.world)
    return {pass,report}
  }})
}
