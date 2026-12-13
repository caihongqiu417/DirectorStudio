// Keep the model's exact text. Render three optional director pickups separately
// in the same TTS batch. No changes to the comparison piece.
import fs from 'node:fs'
import {compile,validate} from '../sdk/index.mjs'
import {synthesize} from '../providers/qwen-voice.mjs'
const base=validate(JSON.parse(fs.readFileSync('examples/dialogue.take.json')))
const pickups=new Map([[2,'那你……一回浇一小勺。'],[4,'所以，你礼拜几来？'],[5,'周五。饭多煮一碗，我带排骨。']])
const revised=base.cues.map((c,i)=>({...c,text:pickups.get(i)??c.text}))
const begin=performance.now()
const recordings=new Map()
function key(line){return JSON.stringify([line.voice,line.text])}
const original=await compile(base,base.cues,{workshop:true,synthesize:async lines=>{
  const batch=[...lines,...Array.from(pickups,([i,text])=>({...lines[i],text}))]
  const audio=await synthesize(batch,{onMetrics:m=>console.log('voice',m)})
  batch.forEach((line,i)=>recordings.set(key(line),audio[i]))
  return audio.slice(0,lines.length)
}})
const timing={...base.timing,voiceMs:Math.round(performance.now()-begin)}
const directed=await compile(base,revised,{workshop:true,synthesize:async lines=>lines.map(line=>recordings.get(key(line)))})
for(const [name,take] of [['dinner',original],['friday',directed]]){
  const output=validate({...base,...take,voice:'qwen',timing})
  if(name==='friday'){
    output.pickups=Array.from(pickups.keys(),k=>k+1)
    output.cues[2].attitude='avoid';output.cues[5].attitude='soft'
  }
  console.log(name,output.frames,output.cues.map(c=>[c.text,c.frames]))
  fs.writeFileSync('examples/'+name+'.take.json',JSON.stringify(output))
}
