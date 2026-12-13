import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {plan} from '../intent/index.ts'
import {previewContour} from '../brush/contours.ts'
import {inkHit} from './ink-select.ts'
import {frameAdapters} from './cross-input.mjs'

const packet=JSON.parse(await readFile(process.argv[2]??new URL('./frame12.ink.json',import.meta.url),'utf8'))
assert.equal(packet.format,'gesture/frame-ink@1')
const saved=structuredClone(packet)
const {brush,intent,pixel}=frameAdapters(packet),{work,selection,strokes}=packet
const {nodeId}=selection,layer=work.contours.layers.find(l=>l.id===nodeId)
assert.equal(work.project.fps,packet.fps)
assert.ok(inkHit(strokes.lassoCss,layer.outline.map(p=>{const q=pixel(p);return [q.x,q.y]}),true))
const revised=previewContour(work.contours,brush)
assert.equal(revised.id,nodeId);assert.equal(revised.frame,packet.frame)
const next=revised.document.layers.find(l=>l.id===nodeId)
assert.equal(next.outline.length,packet.expectedBrushOutline.length)
const error=Math.max(...next.outline.map(([x,z],i)=>Math.hypot(x-packet.expectedBrushOutline[i][0],z-packet.expectedBrushOutline[i][1])))
assert.ok(error<1e-8,'重新投影后未能还原浏览器保存的轮廓')
assert.ok(Math.max(...next.outline.map(p=>p[0]))>Math.max(...layer.outline.map(p=>p[0])))
const allowed=structuredClone(work.contours)
allowed.layers.find(l=>l.id===nodeId).outline=next.outline
assert.deepEqual(revised.document,allowed)
const result=await plan(intent)
assert.deepEqual(result.unresolved,[]);assert.equal(result.selectedId,nodeId)
const before=intent.project.skills.find(s=>s.id===nodeId),after=result.project.skills.find(s=>s.id===nodeId)
const {grip,tip}=intent.drawing.blades[0],dx=tip.x-grip.x,dy=tip.y-grip.y
const projectedScale=before.propScale*Math.max(...strokes.outlineCss.map(([x,y])=>((x-grip.x)*dx+(y-grip.y)*dy)/(dx*dx+dy*dy)))
assert.equal(after.propScale,Math.round(projectedScale*100)/100);assert.ok(after.propScale>before.propScale)
const expectedProject=structuredClone(intent.project);expectedProject.skills.find(s=>s.id===nodeId).propScale=after.propScale
assert.deepEqual(result.project,expectedProject);assert.deepEqual(packet,saved)
console.log(JSON.stringify({frame:packet.frame,fps:packet.fps,time:intent.time,selectedId:nodeId,
 cssExtent:packet.camera.cssExtent,lassoPoints:strokes.lassoCss.length,outlinePoints:strokes.outlineCss.length,
 maxContourErrorMeters:error,brushChanged:['outline'],intentChanged:['propScale'],scale:[before.propScale,after.propScale],
 unchanged:{spinRadians:next.spin,spinTurns:after.spin,area:after.area,release:after.release,duration:after.duration,recovery:after.recovery},
 baselineUnmodified:true},null,2))
