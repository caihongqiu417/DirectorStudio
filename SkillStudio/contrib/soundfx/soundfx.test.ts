import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {createHash} from 'node:crypto'
import {designSfx,planSfx,editSfx,validateSfx,renderSfx,kinds,materials,sfxKind,sfxEditSchema,type SfxRecipe} from './index.js'

const base=designSfx('')
const event={kind:'contact',time:1.33,duration:.86,seed:782}
const rate=48000
const draw=(recipe:SfxRecipe,kind='contact')=>renderSfx(recipe,{...event,kind},rate)
function energy(x:Float32Array){return Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length)}
const hash=(x:Float32Array)=>createHash('sha256').update(x).digest('hex')

test('同一采样率、时长和种子下 10 种事件样本互异且非静音',()=>{
  const keys=new Set<string>()
  for(const kind of kinds){
    const x=draw(base,kind)
    assert.equal(x.length,41280)
    assert.ok(energy(x)>.003,kind)
    keys.add(hash(x))
  }
  assert.equal(keys.size,10)
  assert.ok(energy(draw(base))>energy(draw(base,'miss'))*1.35)
  assert.ok(energy(draw(base))>energy(draw(base,'flight'))*1.4)
})
test('每种材质的接触均不同，常见采样率和极端旋钮组合仍有余量',()=>{
  const keys=new Set<string>()
  for(const material of materials){
    const r=editSfx(base,{patch:{material}})
    keys.add(hash(draw(r)))
    for(const [i,sampleRate] of [8000,22050,44100,48000,96000,192000].entries()){
      const loud={...r,strength:1,transient:1,gainDb:6,pitch:i%2?24:-24,brightness:1,space:1,tailMs:2500}
      const x=renderSfx(loud,{...event,duration:.19},sampleRate)
      assert.equal(x.length,Math.round(.19*sampleRate))
      assert.ok(x.every(v=>Number.isFinite(v)&&Math.abs(v)<.721))
      assert.ok(Math.abs(x[0])===0&&Math.abs(x.at(-1)!)===0)
    }
  }
  assert.equal(keys.size,8)
})
test('零时长通知、极短事件和静音',()=>{
  for(const kind of kinds){
    const x=renderSfx(base,{...event,kind,duration:0},rate)
    assert.ok(x.length>0&&energy(x)>.003,kind)
    const y=renderSfx(base,{...event,kind,duration:1/24000},8000)
    assert.ok(y.length===1&&y[0]===0)
  }
  assert.equal(energy(draw(designSfx('off'))),0)
})
test('同种子复现，连续种子变化，变化量为 0 时锁定，时间平移没有补零',()=>{
  const x=draw(base)
  const copy=JSON.parse(JSON.stringify(base))
  assert.deepEqual(renderSfx(copy,{...event,time:19},rate),x)
  const other={...event,seed:event.seed+1}
  assert.notEqual(hash(renderSfx(base,other,rate)),hash(x))
  const stable=designSfx('随机度0')
  assert.deepEqual(renderSfx(stable,other,rate),draw(stable))
  assert.equal(sfxKind('impact'),'contact')
  assert.equal(sfxKind('footstep'),'step')
  assert.equal(sfxKind('法阵'),'field')
  assert.deepEqual(draw(base,'hit'),x)
})
test('模型、自然语言和本地旋钮结果一致，其他事件逐样不变',()=>{
  const original=JSON.stringify(base)
  const r=designSfx('命中换成青铜，起音20毫秒，尾音0.32秒，风声量60%，瞬态20%，力度0.8，距离4米，降3半音',base)
  const model=JSON.parse('{"kind":"contact","patch":{"material":"metal","attackMs":20,"tailMs":320,"air":0.6,"transient":0.2,"strength":0.8,"distanceM":4,"pitch":-3}}')
  assert.deepEqual(editSfx(base,model),r)
  assert.equal(JSON.stringify(base),original)
  assert.deepEqual(draw(r,'charge'),draw(base,'charge'))
  assert.notEqual(hash(draw(r)),hash(draw(base)))
  const multi=designSfx('蓄力和出手用风声，接触换成木头，落空和脚步不要改')
  assert.deepEqual(multi.events,{charge:{material:'wind'},release:{material:'wind'},contact:{material:'wood'}})
})
test('作品秒段与事件内秒段，其他时刻逐样不变，重复修改同一范围保留先前调整',()=>{
  const x=draw(base)
  const r=designSfx('只把1.33到1.46秒的命中换成木头，压低 5 分贝',base)
  assert.deepEqual(r.windows,[{kind:'contact',start:1.33,end:1.46,patch:{material:'wood',gainDb:-5}}])
  const y=draw(r)
  assert.notEqual(hash(x),hash(y))
  assert.deepEqual(x.slice(6240),y.slice(6240))
  assert.deepEqual(draw(r,'step'),draw(base,'step'))
  assert.deepEqual(renderSfx(r,{...event,time:2},rate),x)
  assert.deepEqual(draw(designSfx('只改命中开头130毫秒，木头，压低5分贝')),y)
  const partial=draw(designSfx('1.36秒至1.41秒静音'))
  assert.deepEqual(partial.slice(0,1440),x.slice(0,1440))
  assert.deepEqual(partial.slice(3840),x.slice(3840))
  assert.equal(energy(partial.slice(1680,3600)),0)
})
test('远近、软起与短尾的方向符合要求',()=>{
  const x=draw(base)
  assert.ok(energy(draw(designSfx('距离15米')))<energy(x)*.6)
  assert.ok(energy(draw(designSfx('起音50毫秒')).slice(0,600))<energy(x.slice(0,600))*.2)
  assert.ok(energy(draw(designSfx('短尾')).slice(9600))<energy(draw(designSfx('长尾')).slice(9600))*.4)
})
test('非法模型数据、越界参数和无法分配的事件被拒绝',()=>{
  for(const obj of [{...base,something:1},{...base,pitch:NaN},{...base,events:{other:{}}},
    {...base,events:{step:{unknown:3}}},{...base,material:'invalid'},{...base,windows:[{start:1,end:0,patch:{}}]}])
    assert.throws(()=>validateSfx(obj))
  assert.throws(()=>editSfx(base,{patch:{attackMs:-1}}))
  assert.throws(()=>editSfx(base,{patch:{}}))
  assert.deepEqual(Object.keys(sfxEditSchema.properties.patch.properties).sort(),
    Object.keys(base).filter(k=>!['events','windows'].includes(k)).sort())
  assert.throws(()=>renderSfx(base,event,0))
  assert.throws(()=>renderSfx(base,{...event,duration:121},rate))
  assert.throws(()=>renderSfx(base,{...event,time:NaN},rate))
})

test('收尾的目标与抱怨合并，比较语气不会反向执行，起音不动',()=>{
  const direct=designSfx('离手后尽早收掉')
  const both=designSfx('离手后尽早收掉，尾巴太长了')
  assert.deepEqual(both,direct)
  assert.ok(both.windows[0].patch.tailMs!<base.tailMs)
  assert.ok(designSfx('余音太短了').windows[0].patch.tailMs!>base.tailMs)
  assert.deepEqual(draw(direct,'release').slice(0,5760),draw(base,'release').slice(0,5760))
  assert.deepEqual(draw(direct,'step'),draw(base,'step'))
  assert.deepEqual(designSfx('脚步不要换成金属，别让碰撞声更响'),base)
})
test('选区能约束没有主语的句子，含混或越界要求留待确认',()=>{
  const selected={kind:'contact' as const,range:{start:.04,end:.09,relative:true}}
  const next=planSfx('小声些',base,selected)
  const a=draw(base),b=draw(next.recipe)
  assert.deepEqual(a.slice(0,1920),b.slice(0,1920))
  assert.deepEqual(a.slice(4320),b.slice(4320))
  assert.notEqual(hash(a),hash(b))
  for(const request of ['更响或者小声一些','像昨天那样','脚步响些','改前面那一声','触发后200到300毫秒响一点']){
    const p=planSfx(request,base,selected)
    assert.deepEqual(p.recipe,base)
    assert.ok(p.unresolved.length)
  }
})
