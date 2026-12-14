import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {digest} from './index.mjs'
import {review} from './approve.mjs'

async function read(path,expected){
  const bytes=await readFile(path)
  if(expected!==undefined)assert.equal(createHash('sha256').update(bytes).digest('hex'),expected)
  return JSON.parse(bytes)
}
export async function loadStudy(home,study,audit){
  assert([study,audit].every(x=>/^[\w-]+$/.test(x)))
  const dir=join(home,'grade/drape',study)
  const manifest=await read(join(dir,'report.json'))
  const {file,request,input:stamp,binary,versions,folder}=manifest
  assert(/^[\w-]+\/[\w-]+\/[\w-]+\.take\.json$/.test(file)&&/^[\w-]+$/.test(folder))
  const source=await read(join(home,'grade',file),stamp)
  assert.equal(await digest(source),stamp)
  const meta=await read(join(home,'grade/drape',folder,'actor.json'))
  assert(meta.binary===binary&&meta.source===stamp&&source.frames.length===meta.frames&&source.fps===meta.fps)
  const checks=await read(join(dir,audit,'report.json'))
  const bound={}
  for(const name of ['original','moved','skin']){
    const v=versions[name]
    const raw=await read(join(dir,name+'.json'),v.proof)
    const e=await read(join(dir,audit,name+'.json'),checks[name].audit)
    assert.equal(raw.item,request.item)
    assert.equal(raw.rows.length,source.frames.length)
    assert.equal(raw.token,v.token)
    assert.equal(raw.file,stamp)
    assert.equal(e.proof,v.proof)
    assert.equal(e.token,v.token)
    assert.equal(e.input,stamp)
    assert.equal(e.binary,binary)
    assert.equal(e.flags,checks[name].flags)
    assert.deepEqual(e.closest,checks[name].closest)
    assert.deepEqual(v.hits,raw.rows.filter(r=>r.hits.length).map(r=>r.tick))
    assert.equal(v.limited,raw.rows.filter(r=>r.limited).length)
    assert.equal(v.pinError,Math.max(...raw.rows.map(r=>r.pinError)))
    bound[name]=e
  }
  assert.equal(versions.original.token,stamp)
  assert.equal(versions.moved.options.distance,versions.skin.options.distance)
  const bundle={stamp,binary,request,version:versions.skin,evidence:bound.skin}
  const session=await review(source,bundle)
  return {session,source,file:'grade/'+file,bundle,checks,study,audit}
}
