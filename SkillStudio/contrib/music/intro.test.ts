import test from 'node:test'
import assert from 'node:assert/strict'
import {compose} from './scores.js'
import {arrange} from './arrange.js'
import {voiceOpening} from './intro.js'
import {musicSchema,parts,type Section,type Note,type MusicRecipe} from './types.js'
import {renderMusic} from './render.js'

const styles=['swing','shuffle','picked','chamber','backbeat','pulse'] as const
type Style = typeof styles[number]
function voice(r:MusicRecipe,style:Style,s?:Section) {
  arrange(r,{style,feel:undefined,use:undefined},s)
  musicSchema.parse(r)
}
const line=(ns:Note[])=>ns.map(([t,m,d])=>[t,m-ns[0][1],d])
function metric(a:Float32Array,b:Float32Array){
  let xx=0,yy=0,xy=0
  for(let i=0;i<a.length;i++){xx+=a[i]*a[i];yy+=b[i]*b[i];xy+=a[i]*b[i]}
  return Math.sqrt(Math.max(0,2-2*xy/Math.sqrt(xx*yy)))
}

test('六种曲风的起句、内声和应答各有独立轮廓，重复编配一致且选段外不重写',()=>{
  for(const heavy of [false,true]){
    const start=new Set<string>(),curves=new Set<string>()
    const scores=styles.map(style=>{
      const r=compose(heavy),b=r.beatsPerBar
      const local=structuredClone(r)
      voice(local,style,local.sections[1])
      assert.deepEqual(local.sections[0],r.sections[0])
      assert.deepEqual(local.sections[2],r.sections[2])
      assert.deepEqual(local.layers,r.layers)
      voice(r,style)
      const opening=r.sections[0].notes
      start.add(JSON.stringify(parts.map(p=>opening[p][0]?.[0])))
      curves.add(JSON.stringify(line(opening.lead.filter(n=>n[0]<b))))
      // 首次与再次调用不应重新叠花或把低音根音错认成五度。
      const snapshot=structuredClone(r)
      voiceOpening(r,style)
      assert.deepEqual(r,snapshot)
      voice(r,style)
      assert.deepEqual(r,snapshot)
      const next=r.sections[1].notes.lead
      assert.notDeepEqual(line(opening.lead),line(next))
      return r
    })
    assert.equal(start.size,styles.length)
    assert.equal(curves.size,styles.length)
    for(const p of ['lead','bow','answer'] as const){
      for(let section=0;section<3;section++){
        const shapes=scores.map(r=>JSON.stringify(line(r.sections[section].notes[p])))
        assert.equal(new Set(shapes).size,styles.length)
      }
    }
  }
})

test('三拍、四拍，1 至 16 小节，修改后能重新打开和继续编辑',()=>{
  for(const heavy of [false,true])for(let bars=1;bars<=16;bars++)for(const style of styles){
    const r=compose(heavy)
    r.loop.endBar=bars
    r.sections=r.sections.slice(0,1)
    const s=r.sections[0];s.bars=bars
    for(const p of parts)s.notes[p]=s.notes[p].filter(n=>n[0]<bars*r.beatsPerBar)
    voice(r,style)
    const reopened=musicSchema.parse(JSON.parse(JSON.stringify(r)))
    for(const p of parts)assert.ok(s.notes[p].every((n,i,a)=>i===0||n[0]>=a[i-1][0]))
    voice(reopened,'picked')
    assert.equal(reopened.sections[0].bars,bars)
  }
})

test('固定演奏种子和速度，前三秒两两归一比较，排除仅改变初始电平',()=>{
  const sounds=styles.map(style=>{
    const r=compose(true)
    r.seed=10207
    voice(r,style)
    assert.equal(r.bpm,96)
    assert.equal(r.seed,10207)
    const {left,right}=renderMusic(r,[],3,16000)
    assert.equal(left.length,48000)
    assert.ok(left.every(Number.isFinite)&&right.every(Number.isFinite))
    return left.map((x,i)=>(x+right[i])/2)
  })
  const metrics=sounds.flatMap((a,i)=>sounds.slice(i+1).map(b=>metric(a,b)))
  assert.equal(metrics.length,15)
  for(const diff of metrics)assert.ok(diff>0)
  console.log('起句相同 RMS 下的差波范围',Math.min(...metrics),Math.max(...metrics))
})
