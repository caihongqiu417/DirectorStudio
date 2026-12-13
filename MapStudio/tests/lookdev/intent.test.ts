import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, Session, skySchema } from '../../sdk/index.js'
import { mood } from '../../app/lookdev/intent.js'

const base=blank().sky
const rgba=(samples:number[][])=>new Uint8ClampedArray(samples.flat())
const swatch=[[16,30,70,255],[190,164,97,255],[255,80,30,180],[17,66,18,90]]

test('wind and shaded readability are one discardable sky edit',()=>{
  const s=new Session(blank()),before=s.world
  const values=mood(before.sky,'风大点，树下还能看清')
  const p=s.propose([{op:'sky',values}],'明暗和风')
  assert.equal(s.world,before)
  assert.deepEqual(p.diff.fields,['sky'])
  const {sky}=p.world
  assert.ok(sky.wind>before.sky.wind)
  assert.ok(sky.exposure>before.sky.exposure)
  assert.ok(sky.sun<before.sky.sun)
  s.discard(p.id)
  assert.equal(s.world,before)
  s.approve(s.propose([{op:'sky',values}]).id)
  assert.deepEqual(s.world.sky,sky)
  assert.deepEqual(s.approve(s.undo().id),before)
})

test('hold the sunset time, colour and exposed direct-light multiplier',()=>{
  const sky={...base,hour:17.6,warmth:.8,exposure:.4,sun:1.35}
  const patch=mood(sky,'亮一点但别把夕阳洗白')
  assert.deepEqual(Object.keys(patch).sort(),['exposure','sun'])
  const next={...sky,...patch}
  assert.ok(next.exposure>sky.exposure)
  assert.ok(Math.abs(next.sun*2**next.exposure-sky.sun*2**sky.exposure)<.0001)
  assert.deepEqual(mood(sky,'高光别过曝，亮一些'),patch)
  assert.deepEqual(mood(sky,'保留主光，曝光 +0.5 EV'),{exposure:.9})
})

test('colour grouping ignores mirror order and wholly transparent pixels',()=>{
  const values=mood(base,'',rgba(swatch))
  assert.deepEqual(values,mood(base,'',rgba([...swatch].reverse())))
  assert.deepEqual(values,mood(base,'',rgba([...swatch,[0,0,255,0]])))
  const cool=mood(base,'',rgba([[20,45,140,255]]))
  const warm=mood(base,'',rgba([[220,171,90,255]]))
  assert.ok(cool.warmth!<0&&warm.warmth!>0&&warm.exposure!>cool.exposure!)
  assert.equal(warm.haze,undefined)
  assert.equal(warm.sun,undefined)
  assert.equal(values.hour,undefined)
  assert.equal(values.wind,undefined)
})

test('text refines an image without changing explicitly held fields',()=>{
  const pic=rgba(swatch)
  const values=mood(base,'风力再大一点，别改曝光，雾不变，保留夕阳',pic)
  assert.equal(values.wind,.55)
  assert.equal(values.warmth,undefined)
  assert.equal(values.hour,undefined)
  assert.equal(values.haze,undefined)
  assert.equal(values.exposure,undefined)
  assert.deepEqual(mood(base,'雾薄一点，风小点，别加云'),{haze:.08,wind:.05})
  assert.deepEqual(mood(base,'风大一点\n曝光设为 -0.3 EV'),{wind:.55,exposure:-.3})
})

test('amount qualifiers, negated lifts and shadow protection are distinct',()=>{
  assert.deepEqual(mood(base,'风更大，树荫不要提亮'),{wind:.55})
  assert.deepEqual(mood(base,'特别暖，雾气更薄'),{warmth:.512,haze:.08})
  assert.deepEqual(mood(base,'暗部别太黑'),mood(base,'树荫更亮一点'))
  assert.throws(()=>mood(base,'暗部保持不变'),/没有可预览/)
})

test('relative edits respect SDK ranges and do not smuggle in no-ops',()=>{
  const sky={...base,wind:.92,exposure:3.97,sun:.02,warmth:-.9}
  const values=mood(sky,'风强些、阴面看得清，冷一点，湿润的清晨有薄雾')
  skySchema.parse({...sky,...values})
  assert.deepEqual(values,{hour:6.7,wind:1,exposure:4,sun:.0196,warmth:-1,wet:.78,haze:.32})
  for(const input of ['','古朴的建筑风格','风不变','不要提亮','微风别动，保持时间'])
    assert.throws(()=>mood(base,input),/没有可预览/)
  assert.throws(()=>mood({...base,wind:1},'风再大点'),/没有可预览/)
  assert.throws(()=>mood(base,'',rgba([[20,20,20,0]])),/没有可见像素/)
  assert.throws(()=>mood(base,'',rgba([[20,20,20]])),/RGBA/)
})
