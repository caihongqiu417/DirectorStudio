import {build} from 'esbuild'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {loadStudy} from '../../grade/drape/load.mjs'

// Bind this local review to measured footage and a matching native round trip.
// This is a fixture list only. The browser and edit API contain no shot-specific logic.
const base=process.argv[2]
const path='project/drapehost/native-614bhbn3'
const reel='grade/drapeview/view-c4bxgzwt'
const hash=b=>createHash('sha256').update(b).digest('hex')
async function file(name,expected){
  const bytes=await readFile(join(base,name))
  assert.equal(hash(bytes),expected,name)
  return bytes
}
const read=async(name,expected)=>JSON.parse(await file(name,expected))
const shots=await read(path+'/check.json','c043c5b039c5d990bc6987ff84e70476fa6843fe46d382d9247a3e3a056aa017')
const run=await read(path+'/run.json','9d60248cec4378da9ad893917bcdfc57c0746d34f3332034be4b7142bcdf0388')
const records=await read('project/drapehost/'+run.build+'/report.json','9d63f5a5dc63abb0e35a560c814aa7ec950834d3dc1b65950b3a938890c1b9a7')
const nav=await read(reel+'/navigation.json','1691b70b34e227bd264b447d045840b8ac5bf15c8eef4ca8d57344cab114fc55')
assert.equal(nav.schema,'cine/drape-view@1')
assert.equal(nav.clips.length*2,shots.length)
const jobs=[]
for(const [i,clip] of nav.clips.entries()){
  assert.equal(clip.index,i)
  const {study,audit}=clip
  const {source,bundle,checks}=await loadStudy(base,study,audit)
  const man=await read('grade/drape/'+study+'/report.json',clip.report)
  assert.equal(clip.source,bundle.stamp)
  assert.equal(clip.actor,bundle.binary)
  assert.equal(clip.fps,source.fps)
  assert.equal(clip.frames,source.frames.length)
  assert.deepEqual(clip.variants.map(v=>v.key),['original','moved','skin'])
  for(const v of clip.variants){
    assert.equal(v.token,man.versions[v.key].token)
    assert.equal(v.proof,man.versions[v.key].proof)
    assert.equal(v.audit,checks[v.key].audit)
  }
  const data={}
  for(const key of ['front','close','back']){
    const v=clip.views[key]
    data[key]=(await file(reel+'/'+v.file,v.sha)).toString('base64')
  }
  for(const [j,key] of ['before','after'].entries()){
    const k=i*2+j,r=records[k],s=shots[k],p=run.reports[k],label=i+'-'+key
    assert([r,s,p].every(x=>x.label===label))
    assert.equal(r.digest,j?bundle.version.token:bundle.stamp)
    assert.equal(r.study,study)
    assert.equal(r.binary,bundle.binary)
    assert(p.reopened&&p.undo&&p.redo&&p.restored&&p.backwards===clip.frames)
    assert.equal(s.frames,clip.frames)
    if(j)assert.equal(s.measured.flags,0)
    data[key]=(await file(path+'/'+label+'.directorpack',p.saved)).toString('base64')
  }
  const measured=shots[i*2+1]
  jobs.push({source,bundle,data,nearest:measured.measured.closest,peak:measured.peakMM,end:measured.endMM})
}
const payload=Buffer.from(JSON.stringify(jobs))
const js=await build({entryPoints:[fileURLToPath(new URL('editor.mjs',import.meta.url))],bundle:true,minify:true,
  define:{REVIEW_HASH:JSON.stringify(hash(payload))},platform:'browser',format:'iife',write:false})
const html=(await readFile(new URL('editor.html',import.meta.url),'utf8'))
  .replace('/*DATA*/',()=>payload.toString('base64'))
  .replace('/*JS*/',()=>js.outputFiles[0].text.replace(/<\/script/ig,'<\\/script'))
const area=join(base,'project/drapedesk')
await mkdir(area,{recursive:true})
const out=await mkdtemp(join(area,'editor-'))
await writeFile(join(out,'index.html'),html,{flag:'wx'})
console.log(out,html.length)
