import {Session,createSkill,emptyProject,modify,pt,type Project} from '../../sdk/document.js'
import type {Score,Input} from './schema.js'

/** 用真实 Session 从空工程做一次创作、可取消的调整和换位。 */
export function edit(){
  const session=new Session(emptyProject(['astral','ember']))
  const shot=createSkill('拾星回响','seed')
  const [a,b]=session.current.actors
  const pos=pt(1.85,.1)
  session.propose({...session.current,actors:[{...a,pos:pt(-1.85,0)},{...b,pos}],aim:pos,skills:[shot],
    graph:{edges:[],positions:{seed:{x:50,y:120}}}})
  session.accept()
  session.propose(modify(session.current,shot.id,{path:'line',color:'#ffaa66'}))
  session.cancel()
  const change=modify(session.current,shot.id,{
    action:'cast',shape:'crystal',color:'#61e8ff',accent:'#ffcb73',release:.7,recovery:.9,
    count:1,speed:6,lift:.45,bend:.3,area:0,radius:.19,trail:.22,effect:'none',
    impact:false,status:false,sound:'glass',volume:.4
  })
  session.propose(change)
  session.accept()
  session.undo()
  session.redo()
  const project=session.accepted
  const moved:Project={...project,actors:project.actors.map((a,i)=>({...a,pos:i?pt(-2.12,.32):pt(2.08,-.3)})),aim:pt(-2.12,.32)}
  session.propose(moved)
  session.accept()
  return {project,moved:session.accepted}
}
export const keys:Input[]=[{frame:56,kind:'key',name:'Q'}]

/** 在已展开工程上追加一个独立分支。所有内容名都只存在于此样例或复拍宿主。 */
export function extend(base:Score,window=34):Score{
  const g=structuredClone(base)
  g.nodes.push(
    {id:'listen',op:'wait',kind:'collision',name:'seed',frames:75},
    {id:'onTouch',op:'interrupt',kind:'key',name:'X'},
    {id:'together',op:'parallel'},
    {id:'field',op:'zone',name:'涟漪',center:'aim',radius:.87,include:'opponents',frames:41,every:10},
    {id:'stamp',op:'mark',name:'星痕',frames:36},
    {id:'raise',op:'message',name:'就绪',value:'charged'},
    {id:'echo',op:'cue',channel:'trajectory',name:'余星',frames:45},
    {id:'gate',op:'wait',kind:'key',name:'Q',frames:window},
    {id:'check',op:'if',name:'星痕',min:2},
    {id:'consume',op:'detonate',name:'星痕',min:2},
    {id:'answer',op:'parallel'},
    {id:'pull',op:'recall',name:'余星',frames:15},
    {id:'catch',op:'cue',channel:'vfx',name:'归掌',frames:14,subject:'caster'},
    {id:'three',op:'repeat',count:3,interval:4},
    {id:'call',op:'subgraph',entry:'ripple'},
    {id:'ripple',op:'cue',channel:'vfx',name:'星潮',frames:16,
      params:{radius:1.02,color:'#ffca76'},pins:[{key:'radius',type:'number',label:'涟漪半径',min:.1,max:4,unit:'m'}]},
    {id:'sound',op:'cue',channel:'audio',name:'pulse',frames:0,params:{volume:.3}},
    {id:'expired',op:'cue',channel:'vfx',name:'淡去',frames:14},
    {id:'close',op:'cue',channel:'vfx',name:'收束',frames:8},
    {id:'reply',op:'wait',kind:'message',name:'就绪',frames:75,
      routes:[{port:'shine',label:'点亮印记',value:'charged'}]},
    {id:'spark',op:'cue',channel:'vfx',name:'初芒',frames:16}
  )
  function to(from:string,port:string,...ids:string[]){for(const id of ids)g.edges.push({from,port,to:id})}
  to(g.entry,'branch','listen','reply')
  to('listen','hit','onTouch')
  to('onTouch','body','together')
  to('onTouch','interrupted','close')
  to('together','branch','field','echo','gate')
  to('field','enter','raise')
  to('field','tick','stamp')
  to('reply','shine','spark')
  to('gate','hit','check')
  to('gate','timeout','expired')
  to('check','yes','consume')
  to('consume','yes','answer')
  to('answer','branch','pull','three','sound')
  to('pull','found','catch')
  to('three','each','call')
  return g
}
