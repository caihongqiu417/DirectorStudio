import test from 'node:test'
import assert from 'node:assert/strict'
import {previewContour,redrawEdge,containsPoint,liftAt,affectedByContour,contourDocument,
  type PlanePoint,type ContourDocument} from './contours'

const empty:ContourDocument={format:'skillstudio/contours@1',layers:[]}
const square:PlanePoint[]=[[0,0],[2,0],[2,1],[0,1]]
const input={selectedId:'',frame:13,fps:30,text:''}
test('候选链保留上一步，取消能回到空作品',()=>{
  const first=previewContour(empty,{...input,text:'蓄力的时候就亮这块，蓄完让里面的人飞一点',edit:{type:'create',kind:'field',points:square}})
  const second=previewContour(first.document,{...input,selectedId:first.id,edit:{type:'reshape',id:first.id,points:[[0,0],[1,0],[1,1],[0,1]]}})
  const third=previewContour(second.document,{...input,selectedId:first.id,text:'蓄力太久了'})
  assert.deepEqual(empty.layers,[])
  assert.equal(first.time,13/30)
  const old=second.document.layers[0],l=third.document.layers[0]
  assert.deepEqual(l,{...old,wait:.78});assert.equal(first.document.layers[0].outline[1][0],2)
  assert(liftAt(l,[.5,.5],1.02)>.3);assert.equal(liftAt(l,[1.5,.5],1.02),0)
  assert.equal(liftAt(l,[.5,.5],l.wait),0)
  assert.equal(liftAt(l,[.5,.5],l.wait+.56),0)
})
test('整段中间下笔，原轮廓另一侧和两端都保留',()=>{
  const next=redrawEdge(square,[[.55,.01],[.91,-.4],[1.45,.01]])
  for(const vertex of square)assert(next.some(p=>p[0]===vertex[0]&&p[1]===vertex[1]))
  assert(next.some(p=>p[0]===.55&&p[1]===0))
  assert(next.some(p=>p[0]===1.45&&p[1]===0))
  assert(containsPoint(next,[.9,-.2]));assert(!containsPoint(square,[.9,-.2]))
  assert.throws(()=>redrawEdge(square,[[.5,-1],[.9,-1.4],[1.5,-1]]))
})
test('旋转道具可只用图生成，重画不改变可触达对象',()=>{
  const first=previewContour(empty,{...input,edit:{type:'create',kind:'prop',points:square}})
  const l=first.document.layers[0]
  const candidate=previewContour(first.document,{...input,selectedId:l.id,text:'这把再大点',
    edit:{type:'reshape',id:l.id,points:[[0,0],[3,0],[3,1],[0,1]]}})
  const fresh=candidate.document.layers[0]
  assert.equal(fresh.outline[1][0],3)
  for(const d of [1.39,1.40,1.41,2.2])for(const layer of [l,fresh])
    assert.equal(affectedByContour(layer,[d,0],[0,0]),d<=1.4)
  assert.deepEqual(contourDocument.parse(JSON.parse(JSON.stringify(candidate.document))),candidate.document)
  assert.throws(()=>previewContour(first.document,{...input,selectedId:'other',edit:{type:'edge',id:l.id,points:square}}))
  assert.throws(()=>previewContour(first.document,{...input,selectedId:l.id,text:'不在词表的句子'}))
  assert.throws(()=>previewContour(empty,{...input,edit:{type:'create',kind:'field',points:[[0,0],[1,1],[1,0],[0,1]]}}))
})
