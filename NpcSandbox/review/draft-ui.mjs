// Calls the real configured writer, edits its draft, then uses system voices.
// Run after starting server.mjs. Never in the package/offline smoke test.
import {browser} from './check.mjs'
import {validate} from '../sdk/stage.mjs'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const out=join(process.env.NPC_OUT||'review/tmp','draft')
mkdirSync(out,{recursive:true})
const url='http://127.0.0.1:'+(process.env.NPC_PORT||47972)
const {b,p}=await browser(['--disable-gpu','--use-angle=swiftshader'])
try{
 const calls=[]
 p.on('request',r=>{if(r.method()==='POST')calls.push(new URL(r.url()).pathname)})
 await p.goto(url)
 await p.waitForSelector('#sample:enabled')
 await p.selectOption('#preset','ferry')
 await p.click('#fill')
 await p.waitForSelector('#pins .line',{state:'attached'})
 await p.selectOption('#voice','system')
 await p.uncheck('#cache')
 const ready=p.waitForResponse(r=>r.url()===url+'/api/plan',{timeout:3000000})
 await p.click('#draft')
 const r=await ready
 if(!r.ok())throw Error((await r.json()).error)
 const first=await r.json()
 assert.equal(first.beats.length,12)
 writeFileSync(join(out,'writer.json'),JSON.stringify(first,null,2))
 console.log(first.model,first.beats.map(c=>c.text))
 await p.waitForSelector('#record:visible')
 const fields=p.locator('#lines input')
 assert.equal(await fields.count(),12)
 for(let i=0;i<12;i++)assert.equal(await fields.nth(i).inputValue(),first.beats[i].text)
 await fields.nth(1).fill('停下！桥让水冲断了！')
 await p.screenshot({path:join(out,'edit.jpg')})
 await p.click('#record')
 await p.waitForSelector('#save:enabled',{timeout:270000})
 const saved=p.waitForEvent('download')
 await p.click('#save')
 const data=await saved
 const path=join(out,'draft-edited.npc.json')
 await data.saveAs(path)
 const {readFileSync}=await import('node:fs')
 const take=validate(JSON.parse(readFileSync(path)))
 assert.deepEqual(calls,['/api/plan','/api/prepare'])
 assert.equal(take.cues[1].text,'停下！桥让水冲断了！')
 assert.deepEqual(take.pickups,[2])
 for(const [i,c] of take.cues.entries()){
   if(i!==1)assert.equal(c.text,first.beats[i].text)
   for(const k of ['actor','target','action'])assert.equal(c[k],first.beats[i][k])
   assert.equal(!!c.text,!!c.pcm)
 }
 console.log(calls,take.frames,take.pickups)
}finally{await b.close()}
