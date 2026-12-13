import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {designMusic} from './design.js'
import {phraseEmotion} from './inflection.js'
import {compose} from './scores.js'
import {arrange} from './arrange.js'
import {musicSchema,type MusicRecipe} from './types.js'
import {renderMusic} from './render.js'

const pairs=(JSON.parse(readFileSync(new URL('./baseline.json',import.meta.url),'utf8')).pairs as
  {axis:string,promptA:string,promptB:string}[]).filter(p=>p.axis==='情绪')
const variants=['warm','soft','bright','taut','uneasy','lone','rise'] as const
const styles=['swing','shuffle','picked','chamber','backbeat','pulse'] as const
function melody(r:MusicRecipe){
  return r.sections.flatMap((s,index)=>s.notes.lead.map(([t,m])=>({start:index+'/'+t,m})))
}
function isolateLead(r:MusicRecipe){
  const copy=structuredClone(r)
  for(const s of copy.sections)for(const p of ['bow','answer','pluck','drum','bass'] as const)s.mix[p]=0
  const {left,right}=renderMusic(copy,[],3,16000)
  return left.map((x,i)=>(x+right[i])*.5)
}

test('从原提示词编曲，换情绪后前句与全曲的音级、停顿和独奏轨均有区别',()=>{
  assert.equal(pairs.length,6)
  for(const {promptA,promptB} of pairs){
    const a=designMusic(promptA),b=designMusic(promptB)
    a.seed=b.seed=10207
    assert.equal(a.bpm,b.bpm)
    assert.equal(a.layers.lead.instrument,b.layers.lead.instrument)
    const A=melody(a),B=melody(b)
    assert.notDeepEqual(A.map(n=>n.start),B.map(n=>n.start),promptA)
    assert.notDeepEqual(A.slice(0,3).map(n=>n.m%12),B.slice(0,3).map(n=>n.m%12),promptA)
    assert.notDeepEqual(A.map(n=>n.m%12),B.map(n=>n.m%12),promptA)
    const first=isolateLead(a),second=isolateLead(b)
    assert.ok(first.some(x=>Math.abs(x)>.001)&&second.some(x=>Math.abs(x)>.001),promptA)
    let xx=0,yy=0,xy=0
    for(let i=0;i<first.length;i++){xx+=first[i]**2;yy+=second[i]**2;xy+=first[i]*second[i]}
    const delta=Math.sqrt(Math.max(0,2-2*xy/Math.sqrt(xx*yy)))
    const same=A.filter(n=>B.some(x=>n.start===x.start&&n.m===x.m)).length
    assert.ok(delta>.001,promptA)
    console.info('主旋律音数、同拍同高数、前三秒等 RMS 差波',A.length,B.length,same,delta.toFixed(3))
  }
})

test('三拍和四拍、六种曲风、七种情绪均保留原有拍点，选段之外及伴奏不改写',()=>{
  for(const heavy of [false,true])for(const style of styles){
    const original=compose(heavy)
    arrange(original,{style,use:undefined,feel:undefined})
    const easy=structuredClone(original)
    phraseEmotion(easy,'easy')
    assert.deepEqual(easy,original)
    const curves=new Set<string>()
    for(const feel of variants){
      const r=structuredClone(original),initial=original.sections[1].notes.lead
      phraseEmotion(r,feel,r.sections[1])
      musicSchema.parse(r)
      const lead=r.sections[1].notes.lead
      assert.ok(lead.length>0&&lead.every(n=>initial.some(x=>x[0]===n[0])))
      assert.ok(lead.every((n,i)=>!i||n[0]>lead[i-1][0]))
      curves.add(lead.map(n=>n[1]%12).join('/'))
      r.sections[1].notes.lead=initial
      assert.deepEqual(r,original)
    }
    assert.equal(curves.size,variants.length,style)
  }
})

test('不填回留白，短倚音连同正音保留或休止，保留原有的半音上滑',()=>{
  for(const feel of variants){
    const r=compose(true)
    arrange(r,{style:'shuffle',feel:undefined,use:undefined})
    r.sections[1].notes.lead=[]
    phraseEmotion(r,feel)
    assert.equal(r.sections[1].notes.lead.length,0)
    const grace=r.sections[0].notes.lead.find(n=>n[0]===2.66)
    const landing=r.sections[0].notes.lead.find(n=>n[0]===2.79)
    assert.equal(Boolean(grace),Boolean(landing))
    if(grace&&landing)assert.equal(landing[1]-grace[1],1)
  }
})

test('保留三度性质，单音选段和移调后的无风格曲谱仍可重编',()=>{
  for(const heavy of [false,true])for(const feel of variants)for(const shift of [-4,0,5]){
    const r=compose(heavy)
    for(const s of r.sections)for(const p of ['lead','bow','pluck','bass','answer'] as const)
      for(const n of s.notes[p])n[1]+=shift
    const s=r.sections[0]
    s.notes.lead=s.notes.lead.slice(0,1)
    phraseEmotion(r,feel)
    musicSchema.parse(r)
    assert.equal(s.notes.lead.length,1)
    if(feel==='warm')assert.equal((s.notes.lead[0][1]-shift)%12,heavy?5:6)
  }
})
