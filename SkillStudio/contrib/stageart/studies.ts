import {readFileSync,writeFileSync} from 'node:fs'
import {Session,modify,pt,projectSchema,type Project,type Changes} from '../../sdk/document.js'

const read=(id:string)=>projectSchema.parse(JSON.parse(readFileSync(new URL(id+'.skillproject',import.meta.url),'utf8')))
function draft(base:Project,changes:Changes){
  return modify(base,base.skills[0].id,changes)
}
function save(name:string,base:Project,candidate:Project){
  const session=new Session(base)
  session.propose(candidate)
  session.accept()
  writeFileSync(new URL(name+'.skillproject',import.meta.url),JSON.stringify(session.accepted,null,2)+'\n')
}
const base=read('court'),swap=read('swap')
const light=draft(base,{name:'霞翅 · 乘风',action:'leap',hand:'right',power:.9,release:.6,recovery:.78,
  sound:'wind',interval:.12,volume:.34})
const heavy=draft(base,{name:'霞翅 · 沉息',action:'gather',hand:'center',power:1.2,release:1.28,recovery:.94,
  sound:'pulse',interval:.2,volume:.39})
save('light',base,light)
save('heavy',base,heavy)
const echo=draft(base,{name:'回风',target:'self',path:'orbit',size:.16,trail:.28,color:'#9aaccd',accent:'#d2b18a',
  charge:false,interval:.09,glow:.32,density:.45,effect:'none',duration:1.08,release:.32,recovery:.43,sound:'off',impact:false,status:false})
const linked=draft(heavy,{link:{next:'echo',when:'release',wait:0,passive:true}})
save('layers',heavy,{...linked,skills:[...linked.skills,{...echo.skills[0],id:'echo'}]})
// Same arc, with the opposing actor outside the cast range and a ground
// aim point in the open aisle. Check actual contacts in the replay.
const miss=draft(swap,{name:'霞翅 · 空谷',range:3.5})
save('miss',swap,{...miss,aim:pt(-.75,-2.6)})
