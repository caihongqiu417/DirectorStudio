import {homedir as reviewHome} from 'node:os'
import {audibleEnd} from './decay.js'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {localSound,localMusic} from './assist.js'
import {referenceDoc} from './reference-catalog.js'
import {playerSfx} from './players.js'
import {sibling} from './neighbors.js'
const dir=reviewHome() + '/Documents/SkillStudioDev/contrib/avcheck/quality'
await mkdir(dir,{recursive:true})
const sfx=await sibling('soundfx'), music=await sibling('music'), mix=await sibling('mixlab')
const hash=(p:Float32Array)=>createHash('sha256').update(new Uint8Array(p.buffer,p.byteOffset,p.byteLength)).digest('hex')
function power(p:Float32Array,from=0,to=p.length){let sum=0;for(let i=from;i<to;i++)sum+=p[i]**2;return sum/Math.max(1,to-from)}
const extra=[
  {kind:'step',want:'quiet',text:'他们快睡了，经过门口时脚下放轻点。'},
  {kind:'release',want:'short',text:'东西脱手那下够清楚了，结束得再利索些。'},
  {kind:'contact',want:'keep',text:'别让碰到时那一下更响，我就喜欢原样。'},
  {kind:'charge',want:'keep',text:'先别动这一声，等我挑好了再改。'},
  {kind:'flight',want:'short',text:'我不是嫌它响，是上一声都还没完，下一声就来了。'},
  {kind:'shield',want:'quiet',text:'收尾照旧，只想让挡住那声柔声一点。'},
  {kind:'shatter',want:'long',text:'碎开以后我还想听它慢慢散掉。'},
  {kind:'step',want:'keep',text:'这步刚刚好，别再调了。'}
] as const
const effects=[]
for(const [i,item] of [...playerSfx,...extra].entries()){
  const base=sfx.designSfx(i%2?'整体用木头':'整体用水晶')
  const model=await localSound(base,item.kind,undefined,item.text)
  const render=(r:unknown,k:string,duration=1.2)=>sfx.renderSfx(r,{kind:k,time:.41,duration,seed:609},24000) as Float32Array
  const a=render(base,item.kind),b=render(model.recipe,item.kind,model.duration)
  const value=(p:Float32Array)=>item.want==='short'||item.want==='long'?power(p,4800)/Math.max(power(p,0,2880),1e-16):power(p)
  const db=10*Math.log10(Math.max(value(b),1e-16)/Math.max(value(a),1e-16))
  const otherKinds=sfx.kinds.every((k:string)=>k===item.kind||hash(render(base,k))===hash(render(model.recipe,k)))
  const endDelta=audibleEnd(b,24000)-audibleEnd(a,24000)
  const keepAttack=hash(a.subarray(0,2880))===hash(b.subarray(0,2880))
  const acoustic=item.want==='short'?endDelta<=-.02:item.want==='long'?endDelta>=.02:item.want==='keep'?hash(a)===hash(b):item.want==='quiet'?db< -1:db>1
  effects.push({text:item.text,kind:item.kind,want:item.want,decision:model.decision,otherKinds,db,endDelta,duration:model.duration,keepAttack,acoustic,pass:otherKinds&&acoustic&&(!('preserveAttack' in item)||keepAttack)&&model.decision.answer===item.want,additional:i>=playerSfx.length,newThisRound:i>=playerSfx.length+6})
  await writeFile(join(dir,'model-sfx.json'),JSON.stringify(effects,null,2))
}
const baseline=music.designMusic('轻盈')
const scoreInputs=[
  ['两个人聊天，来点悠闲的爵士，别盖住对白。','swing','ease','back'],
  ['两个人聊天，来点悠闲的蓝调，别盖住对白。','blues','ease','back'],
  ['不想要爵士了，这场交手用蓝调，紧张一点。','blues','build','keep'],
  ['还是现在这首，角色开口以后帮我把音乐往后退一退。','keep','keep','back'],
  ['两个人还是在聊天，放波萨诺瓦吧。','bossa','keep','back'],
  ['保留原来的速度和感觉，这次只要蓝草的伴奏。','bluegrass','keep','keep'],
  ['用重金属来衬这一段。','unknown','keep','keep'],
  ['节奏就照原来的，想改听蓝调。','blues','keep','keep']
] as const
const tracks=[]
for(const [i,[text,style,feel,balance]] of scoreInputs.entries()){
  const longer=i===7?await referenceDoc('swing-road'):undefined
  const input=i<2?undefined:longer?.recipe??baseline
  const proposed=await localMusic(input,text,longer?.study)
  const parsed=music.musicSchema.parse(JSON.parse(JSON.stringify(proposed.recipe)))
  const seconds=music.musicDuration(parsed),pcm=music.renderMusic(parsed,[],seconds,24000)
  const rerender=music.renderMusic(proposed.recipe,[],seconds,24000)
  assert.equal(hash(pcm.left),hash(rerender.left));assert.equal(hash(pcm.right),hash(rerender.right))
  const expected=[style,feel,balance].join('|'), response=proposed.decision.answer
  const preserveNotes=(style==='keep'||style==='unknown')?JSON.stringify(parsed.sections.map((s:{notes:unknown})=>s.notes))===JSON.stringify(baseline.sections.map((s:{notes:unknown})=>s.notes)):true
  const preservedForm=!longer||parsed.loop.endBar===input.loop.endBar&&proposed.study===longer.study
  const preserve=preservedForm&&preserveNotes&&(!input||feel!=='keep'||parsed.bpm===input.bpm)&&(!input||balance!=='keep'||parsed.master===input.master)
  tracks.push({text,expected,decision:proposed.decision,unresolved:proposed.unresolved,pass:expected===response&&preserve,preservedForm,protectedNotes:preserveNotes,protectedTempoAndLevel:preserve,seconds,pcm:[hash(pcm.left),hash(pcm.right)]})
  await writeFile(join(dir,'model-music.json'),JSON.stringify(tracks,null,2))
  if(i<2){
    const stem=i===0?'model-jazz':'model-blues'
    await writeFile(join(dir,stem+'.wav'),mix.wav(pcm,24000))
    await writeFile(join(dir,stem+'.listen.json'),JSON.stringify({format:'avcheck/listen@1',lane:'music',kind:'contact',study:proposed.study,recipe:parsed},null,2))
  }
}
console.log(JSON.stringify({soundDirections:effects.filter(r=>r.decision.answer===r.want).length,soundPass:effects.filter(r=>r.pass).length,soundTotal:effects.length,scorePass:tracks.filter(r=>r.pass).length,scoreTotal:tracks.length}))
