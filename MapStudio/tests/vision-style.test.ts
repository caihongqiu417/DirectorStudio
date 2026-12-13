import test from 'node:test'
import assert from 'node:assert/strict'
import {blank,compile,observe,perception,task,type Reference} from '../sdk/index.js'

const signal=new AbortController().signal
const reference=(role:Reference['board']['role']):Reference=>({
  board:{role,id:role,name:'资料 '+role,angle:''},image:'data:image/png;base64,'+role,
})
const style=reference('style')
const appearance={scene:'木构坡屋顶',palette:'外墙=棕色木板，屋顶=灰瓦',lighting:'柔和的光线'}
const picture={...appearance,scene:'前景被遮挡。'.repeat(17),
  buildings:['木屋','高楼'],paths:['一座桥'],foreground:'桥',middle:'木屋',background:'高楼'}

test('style asks for compact material descriptions without shortening view observations',async()=>{
  const t=perception(style)
  const schema=t.schema as {properties:Record<string,{maxLength:number}>}
  const bounds=Object.entries(schema.properties)
  assert.deepEqual(bounds.map(([k])=>k),['scene','palette','lighting'])
  assert.ok(bounds.reduce((n,[,p])=>n+p.maxLength,0)<=200)
  for(const [key,{maxLength}] of bounds){
    const value={...appearance,[key]:'岩'.repeat(maxLength)}
    const out=await observe(async()=>({model:'fake',plan:value}),style,signal)
    assert.deepEqual(JSON.parse(out.observation!),value)
    const long={...value,[key]:value[key as keyof typeof appearance]+'石'}
    await assert.rejects(observe(async()=>({model:'fake',plan:long}),style,signal),
      e=>e instanceof Error&&e.message.includes(key)&&e.message.includes(style.board.name)&&!!e.cause)
  }
  const view=await observe(async()=>({model:'fake',plan:picture}),reference('view'),signal)
  assert.deepEqual(JSON.parse(view.observation!),picture)
})

test('mixed observations retain the selected images, order and complete validated fields',async()=>{
  const refs=[reference('view'),style]
  const original=structuredClone(refs)
  const results:Reference[]=[]
  for(const ref of refs){
    results.push(await observe(async request=>{
      const content=request.messages[0].content
      assert.ok(Array.isArray(content))
      assert.deepEqual(content[0],{type:'image_url',image_url:{url:ref.image}})
      return {model:'fake',plan:ref===style?appearance:picture}
    },ref,signal))
  }
  assert.deepEqual(refs,original)
  const t=task(compile(blank()),{selection:{ids:[]}},'只参考外观',results)
  const prompt=t.messages.at(-1)?.content
  assert.ok(typeof prompt==='string')
  const a=prompt.indexOf(JSON.stringify(JSON.parse(results[0].observation!)))
  const b=prompt.indexOf(JSON.stringify(appearance))
  assert.ok(a>=0&&b>a)
  assert.deepEqual(results.map(r=>r.board),refs.map(r=>r.board))
})

test('an incomplete style board cannot silently become an unreferenced task',async()=>{
  for(const plan of [{scene:'木梁',palette:''},{...appearance,boxes:[[1,2]]}]){
    await assert.rejects(observe(async()=>({model:'fake',plan}),style,signal),/风格图/)
  }
  const failure=Error('方案超过模型的输出长度')
  await assert.rejects(observe(async()=>{throw failure},style,signal),e=>e===failure)
  const abort=new AbortController()
  await assert.rejects(observe(async()=>{
    abort.abort()
    return {model:'fake',plan:appearance}
  },style,abort.signal),{name:'AbortError'})
})
