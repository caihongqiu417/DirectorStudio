// 在相邻星织源码可用时验证编辑器的实际导出格式。工作台本身不需要相邻工程。
import {browser} from './check.mjs'
import {writeFileSync,mkdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
mkdirSync('review/tmp',{recursive:true})
const doc=execFileSync(process.execPath,['--import','tsx','--input-type=module','-e',
  "import {emptyProject,createSkill,projectSchema} from './sdk/document.ts';console.log(JSON.stringify(projectSchema.parse({...emptyProject(),skills:[createSkill('明月','moon-iris')]})))"],{cwd:'../SkillStudio',windowsHide:true})
writeFileSync('review/tmp/real.skillproject',doc)
const {b,p}=await browser()
try{
  await p.goto('http://127.0.0.1:47972/')
  await p.waitForSelector('#make:enabled')
  await p.locator('#skillsFile').setInputFiles('review/tmp/real.skillproject')
  await p.waitForSelector('#skillInfo:not([hidden])')
  await p.locator('#add').click()
  await p.locator('#pin').click()
  const action=p.locator('#pins select').nth(2)
  assert.equal(await action.inputValue(),'moon-iris')
  assert.equal(await action.locator('option:checked').textContent(),'明月')
  console.log('实际技能工程导入并指定动作成功')
}finally{await b.close()}
