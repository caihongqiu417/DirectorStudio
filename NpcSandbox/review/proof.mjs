import {browser} from './check.mjs'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {directTake} from '../sdk/director.mjs'
const out=process.env.NPC_OUT||'review/tmp'
mkdirSync(out,{recursive:true})
const take=directTake(JSON.parse(readFileSync(process.argv[2]||'examples/moonlight.take.json')))
const {b,p}=await browser()
try{
  await p.goto('http://127.0.0.1:47972/app/check.html')
  await p.waitForFunction(()=>window.render,null,{timeout:190000})
  await p.evaluate(take=>{window.test=(f,v)=>window.render(take,f,v,1)},take)
  let m=0
  for(const [i,c] of take.cues.entries()){
    const times=[c.frame+Math.floor(.48*c.frames)]
    if(c.action==='skill')times.push(c.frame+Math.floor(c.director.release*30),c.frame+Math.floor(c.director.arrival*30)+1)
    for(const f of times){
      const data=await p.evaluate(f=>window.test(f,'auto'),Math.min(take.frames-1,f))
      writeFileSync(join(out,'frame-'+m+'.jpg'),Buffer.from(data,'base64'))
      console.log(m++,i,f)
    }
  }
}finally{await b.close()}
