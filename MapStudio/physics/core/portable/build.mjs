import {build} from 'esbuild'
import {zipSync,unzipSync} from 'fflate'
import {writeFile,readFile,mkdir,mkdtemp,readdir} from 'node:fs/promises'
import {resolve,relative,dirname,join,isAbsolute} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const sdk=resolve(import.meta.dirname,'../..')
const base=resolve(process.argv[2])
const review=resolve(process.argv[3]??join(base,'studio/review04'))
const grade=resolve(process.argv[4]??join(base,'grade/run-zmlK6i'))
const ground=resolve(process.argv[5]??join(base,'placement/mixed/terrain/view/run-QoidwW/ground.json'))
const destination=await mkdtemp(join(base,'portable-'))
const zip=join(destination,'CinePhysics.zip')
const files=Object.create(null)
const put=async (key,path)=>{files[key.replaceAll('\\','/')]=new Uint8Array(await readFile(path))}
const sha=data=>createHash('sha256').update(data).digest('hex')
const entries=['index.mjs','core/bind/index.mjs','core/placement/index.mjs','core/cache/index.mjs','core/grade/preview.mjs',
  'core/studio/edit.mjs','core/studio/bake.mjs','core/studio/build.mjs','core/studio/app.mjs',
  'core/studio/worker.mjs','core/studio/compat.mjs','core/screen/raster.mjs']
const graph=await build({absWorkingDir:sdk,entryPoints:entries,platform:'node',format:'esm',outdir:'memory',
  packages:'external',bundle:true,metafile:true,write:false})
for(const item of [...Object.keys(graph.metafile.inputs),'core/studio/app.html']){
  assert(!isAbsolute(item)&&!item.startsWith('..')&&!item.includes('node_modules'))
  await put('physics/'+item,join(sdk,item))
}
const pkg=JSON.parse(await readFile(join(sdk,'package.json'),'utf8'))
for(const [name,version] of Object.entries(pkg.dependencies)){
  const folder=join(sdk,'node_modules',name)
  assert.equal(JSON.parse(await readFile(join(folder,'package.json'),'utf8')).version,version)
  for(const {name:id,parentPath} of (await readdir(folder,{recursive:true,withFileTypes:true})).filter(d=>d.isFile())){
    const path=join(parentPath,id)
    const key=relative(folder,path).replaceAll('\\','/')
    // Only JS runtime files required by the production imports, plus notices.
    if(!['package.json','LICENSE','README.md'].includes(key)&&
      !/^(build|dist|esm|lib)\/.*\.(js|mjs|cjs|wasm)$/.test(key))continue
    await put('physics/node_modules/'+name+'/'+key,path)
  }
}
files['physics/package.json']=new TextEncoder().encode(JSON.stringify({
  name:pkg.name,version:pkg.version,private:true,type:'module',engines:pkg.engines,
  exports:pkg.exports,dependencies:pkg.dependencies},null,2))
for(const name of ['@noble/hashes','buffer','base64-js','ieee754']){
  await put('notices/'+name.replace('/','-')+'.txt',join(base,'studio/node_modules',name,'LICENSE'))
}
for(const name of ['README.md','inspect.mjs'])await put(name,join(import.meta.dirname,name))
await put('studio/ensemble.html',join(base,'studio/ensemble.html'))
const playlist=await readFile(join(review,'index.html'),'utf8')
const portable=playlist.replace('../../index.html','../README.md').replace('全部实测','接线说明')
  .replace('../ensemble.html','../studio/ensemble.html')
assert(!portable.includes('../../index.html')&&portable.includes('../studio/ensemble.html'))
files['movies/index.html']=new TextEncoder().encode(portable)
for(const id of ['dock','0','1','bench']){
  for(const edition of id==='bench'?['original','actor','linked']:['original','moved','undo']){
    const file=id+'.'+edition+'.take.json'
    await put('takes/'+file,join(base,'ensemble02',file))
  }
  const confirmed=id+'.confirmed.take.json'
  await put('movies/'+confirmed,join(review,confirmed))
  const reference=id+(id==='bench'?'.linked':'.moved')+'.take.json'
  assert.equal(sha(files['movies/'+confirmed]),sha(files['takes/'+reference]))
  if(id!=='bench')for(const v of ['front','reverse']){
    const file=id+'-'+v+'.mp4'
    await put('movies/'+file,join(review,file))
  }
}
for(const f of ['bench-edit.png','bench-linked.png'])await put('movies/'+f,join(review,f))
for(const f of ['bench-front.mp4','grade-original.mp4','grade-moved.mp4']){
  assert(portable.includes(f))
  await put('movies/'+f,join(review,f))
}
await put('grade/ground.json',ground)
await put('grade/report.json',join(grade,'report.json'))
for(const k of ['original','moved'])for(const type of ['flat','grade']){
  const f=k+'.'+type+'.take.json'
  await put('grade/'+f,join(grade,f))
}
files['checksums.json']=new TextEncoder().encode(JSON.stringify(Object.fromEntries(Object.entries(files).map(([k,b])=>[k,sha(b)])),null,2))
const bytes=zipSync(files,{level:3})
await writeFile(zip,bytes,{flag:'wx'})
const unpacked=join(destination,'unpacked')
for(const [key,content] of Object.entries(unzipSync(await readFile(zip)))){
  assert.equal(sha(content),sha(files[key]))
  const path=resolve(unpacked,key)
  assert(!relative(unpacked,path).startsWith('..')&&!isAbsolute(relative(unpacked,path)))
  await mkdir(dirname(path),{recursive:true})
  await writeFile(path,content,{flag:'wx'})
}
console.log(JSON.stringify({zip,bytes:bytes.length,sha256:sha(bytes),files:Object.keys(files).length,unpacked}))
