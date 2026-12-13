/** node tools/index-openings.mjs <audited pack directory> [--check]
 * Offline only. Use an author-reviewed tools/packs/audit.py report, never
 * a manifest supplied by an untrusted project at open time. The application
 * needs only the verified byte identity and two unit-height measurements. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

const [root,flag]=process.argv.slice(2)
if(!root||flag&&flag!=='--check')throw Error('node tools/index-openings.mjs <audited pack directory> [--check]')
const output=new URL('../app/openings.json',import.meta.url)
const json=async name=>JSON.parse(await readFile(join(root,name),'utf8'))
const manifest=await json('manifest.json'),audit=await json('audit.json')
assert.equal(manifest.format,'zaojing/parts@1')
assert.equal(manifest.axes,'RH +Y up +Z front')
assert.equal(manifest.units,'m')
assert.equal(audit.ok,true,'Use a passing pack audit')
assert.deepEqual(audit.errors,[])
assert.ok(Array.isArray(manifest.items)&&Array.isArray(audit.items)&&manifest.items.length)
const rows=new Map(audit.items.map(row=>[row.key,row]))
assert.equal(rows.size,audit.items.length,'Repeated audit key')
assert.equal(rows.size,manifest.items.length,'Stale audit')
const numbers=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(Number.isFinite)
const entries=[]
for(const part of manifest.items){
  const {key,sha256,file,portal,size}=part,row=rows.get(key)
  assert.ok(row,'Missing or repeated key '+key)
  rows.delete(key)
  assert.equal(row.pack,part.pack,key)
  assert.deepEqual(row.errors,[],key)
  assert.equal(row.sha256,sha256,key)
  assert.deepEqual(row.portalM,portal,key)
  if(portal===undefined)continue
  assert.equal(row.blockingTriangles,0,key)
  assert.match(sha256,/^[a-f0-9]{64}$/)
  assert.match(file,/^[a-z0-9-]+\.glb$/)
  assert.ok(numbers(portal,2)&&numbers(size,3)&&numbers(row.sizeM,3),key)
  assert.ok(size.every((n,i)=>n>0&&row.sizeM[i]>0&&Math.abs(n-row.sizeM[i])<=.001),key)
  assert.ok(portal.every((n,i)=>n>0&&n<Math.min(size[i],row.sizeM[i])),key)
  assert.equal(row.bytes,part.bytes,key)
  assert.equal(row.triangles,part.triangles,key)
  const bytes=await readFile(join(root,file))
  assert.equal(bytes.length,row.bytes,key)
  assert.equal(createHash('sha256').update(bytes).digest('hex'),sha256,key)
  const [width,height]=portal
  entries.push([sha256,{width:width/row.sizeM[1],height:height/row.sizeM[1]}])
}
assert.ok(entries.length,'No verified openings')
const result=Object.fromEntries(entries.sort(([a],[b])=>a<b?-1:a>b?1:0))
assert.equal(Object.keys(result).length,entries.length,'Repeated opening hash')
const text=JSON.stringify(result,null,2)+'\n'
if(flag==='--check')assert.equal((await readFile(output,'utf8')).replaceAll('\r\n','\n'),text,'Rebuild app/openings.json')
else await writeFile(output,text)
console.log('Verified',entries.length,'openings in',audit.items.length,'parts')
