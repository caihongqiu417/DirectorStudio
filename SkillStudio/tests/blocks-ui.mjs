// npm run build, start the editor, then: node tests/blocks-ui.mjs [first|chain|refine|text]
// Fresh, sequential Chrome contexts. All edits use the real controls; review is read only.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const origin='http://127.0.0.1:'+(process.env.SKILL_PORT||48937)
const status=await fetch(origin+'/api/status',{redirect:'error'}).then(r=>r.json())
assert.equal(status.app,'skillstudio')
const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--enable-webgl','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-background-timer-throttling'
]})

let page,phase=''
const button=name=>page.getByRole('button',{name,exact:true})
const slot=k=>page.locator('[data-slot="'+k+'"]')
const piece=k=>page.locator('[data-piece="'+k+'"]')
const step=n=>page.locator('[data-step="'+n+'"]')
const state=()=>page.evaluate(()=>window.review.state().data)
const project=async()=> (await state()).project
const skill=async()=> (await state()).skill
const click=name=>button(name).click()
const choose=async(s,k)=>{await slot(s).click();await piece(k).click()}
const ready=()=>page.waitForFunction(()=>window.review?.state().ready)
const mark=label=>{phase=label;console.log('  '+label)}

async function same(expected){
  assert.deepEqual(await project(),expected)
}
async function pending(want){
  await button('采用').waitFor({state:want?'visible':'hidden'})
  assert.equal(await button('保存').isDisabled(),want,'预览期间的保存权限')
}
async function order(ids,triggers,selected){
  const {skills}=await project()
  assert.deepEqual(skills.map(s=>s.id),ids,'工程中的技能顺序')
  assert.deepEqual(skills.map(s=>s.link?.next),[...ids.slice(1),undefined],'联动关系')
  assert.deepEqual(skills.slice(0,-1).map(s=>s.link.when),triggers,'触发条件应保留在接招位置')
  assert.equal(await page.locator('.stepChip').count(),ids.length)
  assert.equal((await skill()).id,selected,'当前试放的技能')
  for(const [i,s] of skills.entries()){
    assert.equal(await step(i).locator('span').innerText(),s.name)
    assert.equal(await step(i).getAttribute('aria-current'),s.id===selected?'step':null)
    if(i)assert.equal(await page.getByLabel('第'+(i+1)+'招触发时机').inputValue(),triggers[i-1])
  }
}
async function freshHistory(){
  assert.ok(await button('退一步').isDisabled(),'本次预览已结束，退一步仍可点击')
  assert.ok(await button('重做一步').isDisabled(),'本次预览已结束，重做一步仍可点击')
}

const cases={
  async first(){
    mark('状态先行，原生拖放，退至空工程再重做')
    const blank=await project()
    await slot('status').click()
    await piece('freeze').dragTo(slot('status'))
    await pending(true)
    const first=await project()
    assert.equal(first.skills.length,1)
    assert.equal(first.skills[0].effect,'freeze')
    assert.equal(await slot('action').getAttribute('aria-pressed'),'true')
    await click('退一步')
    await pending(false)
    await same(blank)
    await click('重做一步')
    await pending(true)
    await same(first)
    mark('自动前进到未填的类别，查看五个位置和选项')
    for(const [s,k] of [['action','gather'],['shape','crystal'],['path','home'],['impact','shards']]){
      assert.equal(await slot(s).getAttribute('aria-pressed'),'true')
      await piece(k).click()
    }
    assert.equal(await page.locator('.socket.blank').count(),0)
    await click('3 枚')
    await click('暖金')
    const a=await skill()
    assert.deepEqual([a.action,a.shape,a.path,a.look?.burst,a.effect,a.count,a.color],
      ['gather','crystal','home','shards','freeze',3,'#ffe375'])
    mark('仅替换造型，核对撤销和重做都保留其他字段')
    await choose('shape','ring')
    assert.deepEqual(await skill(),{...a,shape:'ring'})
    await click('退一步')
    assert.deepEqual(await skill(),a)
    await click('重做一步')
    assert.deepEqual(await skill(),{...a,shape:'ring'})
    const accepted=await project()
    mark('采用，再对比原版和放弃修改')
    await click('采用')
    await pending(false)
    await same(accepted)
    const acceptedClean=await button('退一步').isDisabled()
    await choose('status','root')
    await click('3 秒')
    const preview=await project()
    assert.equal(preview.skills[0].effect,'root')
    assert.equal(preview.skills[0].duration,3)
    await click('对比原版')
    await same(accepted)
    await click('回到预览')
    await same(preview)
    await click('放弃')
    await pending(false)
    await same(accepted)
    const cancelledClean=await button('退一步').isDisabled()
    mark('整次采用的撤销和重做')
    await click('撤销')
    await same(blank)
    await click('重做')
    await same(accepted)
    assert.ok(acceptedClean&&cancelledClean,'预览历史未重置 '+JSON.stringify({acceptedClean,cancelledClean}))
    await freshHistory()
  },

  async chain(){
    mark('复制第一招，改副本，再接独立第三招')
    await piece('cast').click()
    const a=await skill()
    await click('复制这招')
    const b=await skill()
    assert.notEqual(a.id,b.id)
    assert.deepEqual({...b,id:a.id,name:a.name},a)
    await choose('action','sweep')
    await click('接一招')
    await piece('leap').click()
    const c=await skill()
    await order([a.id,b.id,c.id],['finish','finish'],c.id)
    assert.deepEqual((await project()).skills.map(s=>s.action),['cast','sweep','leap'])
    mark('改触发条件，验证按钮移位及首尾边界')
    await page.getByLabel('第2招触发时机').selectOption('contact')
    await page.getByLabel('第3招触发时机').selectOption('release')
    await step(2).click()
    assert.ok(await button('后移').isDisabled())
    await click('前移')
    await order([a.id,c.id,b.id],['contact','release'],c.id)
    await click('后移')
    await order([a.id,b.id,c.id],['contact','release'],c.id)
    mark('原生拖动末招到开头，移除中间招，再撤销和重做')
    await step(2).dragTo(step(0))
    await order([c.id,a.id,b.id],['contact','release'],c.id)
    assert.ok(await button('前移').isDisabled())
    await step(1).click()
    await click('移除这招')
    await order([c.id,b.id],['release'],b.id)
    await click('退一步')
    await order([c.id,a.id,b.id],['contact','release'],a.id)
    await click('重做一步')
    await order([c.id,b.id],['release'],b.id)
    mark('整套试放从首招开始，采用后重新打开')
    await click('整套试放')
    await page.waitForFunction(id=>window.review.state().data.skill?.id===id&&window.review.state().data.time>.1,c.id)
    const accepted=await project()
    await click('采用')
    await pending(false)
    await page.getByText('已自动保存在这台电脑',{exact:true}).first().waitFor()
    await page.reload()
    await ready()
    await same(accepted)
    await order([c.id,b.id],['release'],c.id)
    await freshHistory()
  },

  async refine(){
    mark('先选造型，切到精修调整半径，再回积木')
    await choose('shape','form1')
    const before=await skill()
    assert.equal(before.shape,'custom')
    assert.ok(before.form)
    await slot('shape').click()
    await click('精修造型')
    const radius=page.getByRole('slider',{name:'主体半径',exact:true})
    if(!await radius.count())await page.getByRole('button',{name:/更多参数/}).click()
    await radius.press('ArrowRight')
    const precise=await skill()
    assert.ok(precise.size>before.size)
    assert.deepEqual({...precise,size:before.size},before)
    await click('拼积木')
    await pending(true)
    assert.deepEqual(await skill(),precise)
    await slot('shape').click()
    assert.equal(await piece('form1').getAttribute('aria-pressed'),'true')
    await choose('action','leap')
    assert.deepEqual(await skill(),{...precise,action:'leap'})
    await click('放弃')
    await pending(false)
    assert.equal((await project()).skills.length,0)
    await freshHistory()
  },

  async text(){
    mark('标准文字生成即时草案，切回积木替换路线')
    assert.equal(status.remote,false,'此回归只允许本机文本生成')
    await click('AI 与精修')
    await page.locator('.prompt textarea').fill('横扫放出三枚金色棱晶，追踪对手并冻结两秒')
    await click('生成')
    await pending(true)
    if(await button('停止生成').isVisible())await click('停止生成')
    const generated=await skill()
    assert.deepEqual([generated.action,generated.count,generated.shape,generated.path,generated.effect,generated.duration],
      ['sweep',3,'crystal','home','freeze',2])
    await click('拼积木')
    await slot('path').click()
    assert.equal(await piece('home').getAttribute('aria-pressed'),'true')
    await piece('return').click()
    const changed=await skill()
    assert.deepEqual(changed,{...generated,path:'return'})
    await click('采用')
    await pending(false)
    await click('AI 与精修')
    assert.deepEqual(await skill(),changed)
    await click('拼积木')
    assert.deepEqual(await skill(),changed)
  }
}

try{
  const tests=process.argv.length>2?process.argv.slice(2):Object.keys(cases)
  for(const key of tests){
    assert.ok(Object.hasOwn(cases,key),'未知用例 '+key)
    console.log('START',key)
    const errors=[]
    page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1})
    page.setDefaultTimeout(15000)
    page.on('pageerror',e=>errors.push(e.message))
    page.on('response',r=>{if(r.status()>=400&&r.url().includes('/blocks/'))errors.push(r.status()+' '+r.url())})
    try{
      phase='空工程启动'
      await page.goto(origin+'/?blocks&review')
      await ready()
      await slot('action').waitFor()
      assert.equal((await project()).skills.length,0)
      await cases[key]()
      assert.deepEqual(errors,[])
      console.log('PASS',key)
    }catch(e){
      process.exitCode=1
      console.error('FAIL',key,phase,e.stack?.slice(0,1500),errors)
      console.error('alerts',await page.getByRole('alert').allTextContents().catch(()=>[]))
    }finally{await page.close()}
  }
}finally{await browser.close()}
