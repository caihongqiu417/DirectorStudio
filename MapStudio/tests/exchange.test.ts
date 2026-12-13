import test from 'node:test'
import assert from 'node:assert/strict'
import { blank } from '../sdk/model.js'
import { meshPath, readExchange, type Exchange } from '../sdk/exchange.js'

function fixture():Exchange {
  const {id,title,terrain,sky,cameras}=blank()
  const hash='a'.repeat(64)
  return {
    format:'zaojing/exchange@1',coordinates:'RH_Y_UP_METRES_XYZW',id,title,terrain,sky,cameras,
    worldSHA256:'0'.repeat(64), creditsSHA256:'1'.repeat(64),
    sun:{toward:[0,1,0],color:[1,1,1],intensity:1}, notes:[],obstacles:[],
    meshes:[{hash,bytes:512,min:[-1,0,-1],max:[1,2,1],triangles:12,materials:1}],
    nodes:[{id:'crate',sourceId:'crate',name:'箱子',group:'',note:'',kind:'shape',locked:false,
      translation:[1,0,0],rotation:[0,0,0,1],scale:[1,1,1],mesh:hash,collision:'solid'}],
  }
}

test('exchange requires valid placement references, hash names and world-space quaternions',()=>{
  const doc=fixture(),n=doc.nodes[0]
  assert.deepEqual(readExchange(JSON.parse(JSON.stringify(doc))),doc)
  assert.equal(meshPath(n.mesh!), 'Models/'+n.mesh+'.glb')
  assert.throws(()=>meshPath('../other'))
  assert.throws(()=>readExchange({...doc,format:'zaojing/exchange@2'}))
  assert.throws(()=>readExchange({...doc,coordinates:'LH'}))
  assert.throws(()=>readExchange({...doc,meshes:[]}))
  assert.throws(()=>readExchange({...doc,nodes:[n,n]}))
  assert.throws(()=>readExchange({...doc,nodes:[{...n,rotation:[0,0,0,0]}]}))
  assert.throws(()=>readExchange({...doc,nodes:[{...n,scale:[1,0,1]}]}))
  assert.throws(()=>readExchange({...doc,nodes:[{...n,kind:'light'}]}))
  const box={id:n.id,center:[0,0],yaw:0,half:[.1,1],round:false,low:0,high:2}
  assert.equal(readExchange({...doc,obstacles:[box,{...box,center:[4,0]}]}).obstacles.length,2)
  assert.throws(()=>readExchange({...doc,obstacles:[{...box,id:'unknown'}]}))
})
