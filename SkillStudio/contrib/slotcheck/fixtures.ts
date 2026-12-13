import {actorAt, createSkill, emptyProject, pt, Session, type Project} from '../../sdk/document.js'
import {graphOf} from '../../sdk/board.js'
import {buildSequence} from '../../sdk/kit.js'
import type {Runtime} from '../../sdk/runtime.js'
import type {Skill} from '../../sdk/model.js'

export const warrior = {name:'战士', rig:'astral', opener:'arc', title:'横身挑起'}
export const assassin = {name:'刺客', rig:'rogue', opener:'step', title:'侧步突入'}
export type Repertoire = typeof warrior

function authored(id:string,name:string,patch:Partial<Skill>={}):Skill {
  return {...createSkill(name,id),count:1,interval:0,release:.5,recovery:.5,
    cooldown:0,area:0,effect:'none',sound:'off',...patch}
}

export function makeProject(content:Repertoire):Project{
  const session=new Session(emptyProject())
  const seed=session.accepted
  const nodes=[
    authored('arc',content.title,{prop:'blade',action:'sweep',pattern:'sweep',target:'self',area:1.4}),
    authored('rise','接住这一下'),
    authored('glint','挥空后的护罩'),
    authored('dart','隔空一束光',{pattern:'flight',path:'line',target:'enemy',speed:9,radius:.15,range:12}),
    authored('step','向前一步'),
  ]
  session.propose({...seed,skills:nodes,actors:[actorAt(41,content.rig,0,0,0),actorAt(9,'ranger',1,0,1)],aim:pt(0,8),
    graph:{edges:[
      {from:'step',to:'arc',when:'finish',wait:.1,passive:false},
      {from:'arc',to:'rise',when:'contact',wait:0,passive:true},
      {from:'arc',to:'glint',when:'miss',wait:.1,passive:true}],
      positions:{step:{x:0,y:0},arc:{x:200,y:0},rise:{x:400,y:-60},glint:{x:400,y:60},dart:{x:0,y:170}},
      behaviors:{rise:{kind:'launch',height:.6,distance:0,duration:.5},glint:{kind:'shield',duration:.6},
        step:{kind:'dash',distance:.6,height:0,duration:.35}}},
    ink:[{skillId:'dart',part:'path',time:.5,strokes:[{points:[{x:.2,y:.6},{x:.5,y:.45},{x:.65,y:.42}]}]}]})
  session.accept()
  return session.accepted
}

export function place(p:Project,z:number):Project{
  return {...p,actors:p.actors.map((a,i)=>i===1?{...a,pos:pt(0,z)}:a)}
}

export function play(runtime:Runtime,p:Project,entry:string){
  const graph=graphOf(p)
  return buildSequence(runtime,p.skills,entry,p.actors,(_s,_at,actors)=>({
    origins:[{...actors[0].pos,y:actors[0].height*.55}],aim:p.aim
  }),graph.edges,graph.behaviors)
}
