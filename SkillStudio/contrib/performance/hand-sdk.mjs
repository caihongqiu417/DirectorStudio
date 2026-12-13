// 把独立页真实采集的两笔交给公共 SDK，隔离比较使用胸口与掌心作量尺的差异。
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {drawChange} from '../../sdk/drawing.ts'
import {out} from './build.mjs'
const edits=JSON.parse(await readFile(join(out,'hand-session.json'),'utf8'))
const p=edits.at(-3).project
const {before,project,strokes}=edits.at(-1)
const saved=project.ink.at(-1).strokes
const a=strokes[0].pixels[0],b=saved[0].points[0]
const width=Math.round(a.x/b.x),height=Math.round(a.y/b.y)
const screen=v=>({x:v.x/width,y:v.y/height})
const {nodeId,tip,grip}=before.blades[0]
const chest=before.actors[0].pixel
const result=[]
for(const text of ['',edits.at(-1).text]){
  for(const origin of ['chest','grip']){
    const answer=drawChange(p,nodeId,saved,text,{
      caster:screen(origin==='grip'?grip:chest),tip:screen(tip),time:before.frame/p.fps,ground:()=>null
    })
    assert.equal(answer.question,undefined)
    assert.equal(answer.selectedId,nodeId)
    const propScale=answer.project.skills.find(s=>s.id===nodeId).propScale
    assert.ok(propScale>1)
    const expected=structuredClone(p)
    expected.skills.find(s=>s.id===nodeId).propScale=propScale
    expected.ink=answer.project.ink
    assert.deepEqual(answer.project,expected)
    result.push({text,origin,propScale})
  }
}
console.log({width,height,result})
await writeFile(join(out,'hand-sdk.json'),JSON.stringify(result))
