import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {emptyProject,modify,pt,fields,Session} from '../../sdk/document.js'
import {inkCandidate,readWork,type InkWork} from '../gesture/ink-author.js'
import {proposeContour,containsPoint,type PlanePoint} from '../brush/contours.js'
import {plan} from './index.js'
import type {Doodle} from './prepare-references.js'

const out=join(homedir(),'Documents/SkillStudioDev/contrib/intent')
mkdirSync(out,{recursive:true})
const raw:Doodle=JSON.parse(readFileSync(new URL('./human-input.json',import.meta.url),'utf8')).circle
const [xs,ys]=raw.strokes[0]
// Uniform scale and translation from the paper to the player's ground plane.
const cx=(Math.max(...xs)+Math.min(...xs))/2,cy=(Math.max(...ys)+Math.min(...ys))/2
const points:PlanePoint[]=xs.map((x,i)=>[(x-cx)/60,(ys[i]-cy)/60])
const project=emptyProject();project.actors[0].pos=pt(0,0)
const blank:InkWork={format:'gesture/work@1',project,contours:{format:'skillstudio/contours@1',layers:[]}}
const frame=0,revision=0,text='蓄力的时候就亮这块，蓄完让里面的人飞一点'
const first=inkCandidate(blank,{source:'stroke',points,context:{project,frame,revision,text,nodeId:'',tool:'field'}})
const session=new Session(project);session.propose(first.work.project)
const input={project:session.current,activeId:first.id,selectedIds:[first.id],revision:session.revision,time:0,text:'蓄力太久了'}
const answer=await plan({...input,drawing:{frame,revision:input.revision,activeId:first.id,selectedIds:[first.id],center:{x:0,y:0},strokes:[],blades:[]}})
assert.deepEqual(answer.unresolved,[])
const field=first.work.contours.layers[0],skill=answer.project.skills.find(s=>s.id===first.id)!
const synced=proposeContour(first.work.contours,{id:first.id,type:'parameters',values:{wait:skill.release}}).document
assert.equal(answer.selectedId,field.id);assert.deepEqual(synced.layers[0].outline,field.outline)
assert.deepEqual(answer.project.graph,first.work.project.graph)
assert.deepEqual(answer.project,modify(first.work.project,first.id,{release:skill.release}))
session.propose(answer.project,answer.revision)
assert.equal(session.accepted.skills.length,0)
const work=readWork({format:blank.format,project:session.current,contours:synced})
const second=inkCandidate(work,{source:'stroke',points,context:{project:work.project,revision:session.revision,frame:12,nodeId:first.id,text:'我想这么转',tool:'field'}})
const prop=second.work.contours.layers.find(l=>l.id===second.id)!
const spins=prop.spin/(2*Math.PI)
const adapted=modify(second.work.project,second.id,{spin:spins,propScale:1})
const follow=await plan({project:adapted,activeId:second.id,selectedIds:[second.id],time:.4,revision:session.revision,text:'想要速度更快',
  drawing:{activeId:second.id,selectedIds:[second.id],frame:12,revision:session.revision,strokes:[],blades:[],center:{x:0,y:0}}})
assert.deepEqual(follow.unresolved,[])
assert.equal(follow.selectedId,prop.id)
const newSpin=follow.project.skills.find(s=>s.id===prop.id)!.spin!
const adaptedContours=proposeContour(second.work.contours,{type:'parameters',id:prop.id,values:{spin:newSpin*2*Math.PI}}).document
assert.deepEqual(adaptedContours.layers[0],synced.layers[0])
assert.equal(adaptedContours.layers[1].radius,prop.radius)
assert.deepEqual(adaptedContours.layers[1].outline,prop.outline)
const spinWork=readWork({format:work.format,project:follow.project,contours:adaptedContours})
assert.deepEqual(spinWork,readWork(JSON.parse(JSON.stringify(spinWork))))
assert.equal(fields.spin.limits?.[3],'圈/秒')
const probe:PlanePoint=[1.95,0]
const r=first.work.project.skills.find(s=>s.id===first.id)!.area
const result={sample:raw.id,points:field.outline.length,stableSelection:field.id===answer.selectedId,wait:[field.wait,skill.release],
  polygonAtProbe:containsPoint(field.outline,probe),nativeCircleAtProbe:Math.hypot(...probe)<=r+project.actors[1].radius,probe,
  nativeArea:r,brushRadPerSec:prop.spin,nativeTurnsPerSec:spins,newNativeTurnsPerSec:newSpin,newBrushRadPerSec:adaptedContours.layers[1].spin}
writeFileSync(join(out,'cross-output.json'),JSON.stringify(result,null,2))
writeFileSync(join(out,'cross.gesture.json'),JSON.stringify(spinWork,null,2))
console.log(result)
