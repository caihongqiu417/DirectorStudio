import {Session,pt} from '../../sdk/document.ts'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {out} from './build.mjs'
const base=JSON.parse(await readFile('contrib/performance/study.skillproject'))
const session=new Session(base)
const sample={...base.skills[0],release:.9,recovery:1.05,area:2.65,path:'line',sound:'wind',
  cameraKeys:[{at:0,eye:{x:3.2,y:1.84,z:4.55},focus:{x:0,y:1,z:0}}]}
const skills=[.65,1.4].map((power,i)=>({...sample,power,id:'take'+i,name:i?'回岚 · 沉稳蓄势':'回岚 · 轻盈流动'}))
const layered=skills.map((s,i)=>({...s,id:'layers'+i,name:s.name+' · 双层',link:{next:'echo',when:'release',wait:0,passive:true}}))
const echo={...sample,id:'echo',prop:'none',name:'风纹回响',pattern:'field',area:1.45,shape:'ring',
  release:.25,recovery:.35,color:'#9ff1db',accent:'#fffcc9',density:.36,glow:.42,duration:.5}
for(const miss of [false,true]){
  const a=miss?pt(1.77,-.3):pt(-1.19,.25),b=miss?pt(-1.77,.3):pt(1.19,-.25)
  const actors=base.actors.map((actor,i)=>({...actor,pos:i?b:a}))
  const candidate={...base,actors,aim:b,skills:[...skills,...layered,echo]}
  session.propose(candidate)
  const file=miss?'miss.skillproject':'timing.skillproject'
  await writeFile(join(out,file),JSON.stringify(session.current,null,2))
  session.accept()
}
