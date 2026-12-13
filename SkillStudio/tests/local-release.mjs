import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {join,resolve} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {strict as assert} from 'node:assert'
import {chromium} from 'playwright-core'
const app=resolve(process.argv[2]||join(homedir(),'Documents','SkillStudioDev','星织'))
const dir=join(app,'resources')
const port=process.env.REVIEW_PORT||'48968'
const base='http://127.0.0.1:'+port
const env={...process.env,SKILL_PORT:port}
for(const k of ['SKILL_AI_URL','SKILL_AI_MODEL','SKILL_AI_KEY'])delete env[k]
const proc=spawn(join(dir,'node.exe'),['boot.mjs'],{stdio:['pipe','pipe','inherit'],cwd:dir,env,windowsHide:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--ignore-gpu-blocklist']})
try{
  const hello=await Promise.race([once(proc.stdout,'data'),once(proc,'exit')])
  assert.ok(String(hello[0]).includes(base))
  const status=await fetch(base+'/api/status').then(r=>r.json())
  assert.ok(status.vision&&status.model&&!status.remote)
  const context=await browser.newContext({viewport:{width:1440,height:936}})
  const page=await context.newPage()
  await context.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort())
  await page.goto(base+'/?review')
  await page.waitForFunction(()=>window.review?.state().ready)
  const prompt='构思一个表现群星坠落的法术，给它起一个四字的名字，主色用深蓝，尾迹用金色，抬手后依次飞出五枚棱晶，飞向地面，纯特效'
  await page.getByLabel('技能描述').fill(prompt)
  const response=page.waitForResponse(r=>r.url()===base+'/api/design',{timeout:220000})
  const start=performance.now()
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  await click('生成')
  const res=await response
  const proposal=await res.json()
  const ms=Math.round(performance.now()-start)
  console.log(ms,proposal)
  assert.ok(res.ok())
  assert.equal(proposal.provider,status.model)
  if(Object.keys(proposal.values).length){
    await click('预览建议')
    await click('采用')
    const state=await page.evaluate(()=>window.review.state())
    const s=state.data.skill
    assert.equal(s.count,5)
    assert.equal(s.body,true)
    assert.equal(s.impact,true)
    assert.ok(!s.mark)
    assert.equal(Array.from(s.name).length,4)
    assert.equal(s.color,'#3e50ed')
    assert.equal(s.look.trail,'#ffc25c')
    assert.equal(s.effect,'none')
    await writeFile(join(app,'本机生成测试.skillproject'),JSON.stringify(state.data.project,null,2))
  }
  await writeFile(join(app,'本机模型验证.json'),JSON.stringify({status,prompt,ms,proposal},null,2))
}finally{proc.stdin.end();await browser.close()}
