import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {sha} from '../../project/pack.mjs'
import {measureSkin} from '../../../cloth/skin/distance.mjs'
import assert from 'node:assert/strict'

export async function mesh(dir){
  const meta=JSON.parse(await readFile(join(dir,'actor.json')))
  const bytes=await readFile(join(dir,'actor.bin'))
  assert.equal(await sha(bytes),meta.binary)
  const xyz=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
  const {frames,actor,fps,names,joints,triangles}=meta
  assert.equal(xyz.length,frames*joints.length*3)
  const materials=triangles.map(([i])=>names[joints[i]])
  const cache=new Map()
  function vertices(t){
    if(!cache.has(t))cache.set(t,joints.map((_,i)=>{
      const j=(joints.length*t+i)*3
      return [xyz[j],xyz[j+1],xyz[j+2]]
    }))
    return cache.get(t)
  }
  function part(name){
    const indices=joints.flatMap((k,i)=>names[k]===name?[i]:[])
    assert(indices.length)
    return t=>indices.map(i=>vertices(t)[i])
  }
  function measure(item,t,filter=null){
    const id=filter?materials.flatMap((s,i)=>filter.has(s)?[i]:[]):null
    const mesh={vertices:vertices(t),materials:id?id.map(i=>materials[i]):materials,triangles:id?id.map(i=>triangles[i]):triangles}
    const m=measureSkin(mesh,item)
    return {pairs:m.intersectingPairs,mm:1000*m.minDistance,bone:m.nearest.material}
  }
  return {meta,actor,fps,part,vertices,measure,triangles,materials}
}
