// Published files are read locally. Only the supplied desk directory receives outputs.
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {resolve,join,relative,dirname} from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {zipSync} from 'fflate'
if(!process.argv[2])throw Error('node build.mjs <core 实测根目录>')
const core=resolve(process.argv[2]),out=join(core,'project/desk')
const input='project/review05',surface='project/player/surface-926t7nsc'
const mesh=surface+'/review-40bbo1ym',live='grade/live/film-9ydqQe'
const root=join(out,'review')
await mkdir(join(out,'tmp'),{recursive:true})
process.env.TMP=process.env.TEMP=join(out,'tmp')
const bytes=path=>readFile(join(core,path))
const json=async path=>JSON.parse((await bytes(path)).toString('utf8').replace(/^\uFEFF/,''))
const hash=data=>createHash('sha256').update(data).digest('hex')
const files={},clips=[]
function put(path,data){
  assert(!files[path]&&!path.includes('..'))
  const b=Buffer.isBuffer(data)?data:Buffer.from(typeof data==='string'?data:JSON.stringify(data,null,2))
  if(/\.(json|html|txt|md)$/i.test(path))assert(!/[a-z]:[\\/](?:users|documents|cdev)[\\/]/i.test(b.toString('utf8')),path+' 包含本机路径')
  files[path]=b
}
const result=await json(input+'/result.json')
assert.deepEqual(result.errors,[])
result.input='director02.html'
put(result.input,await bytes('studio/director02.html'))
put('result.json',result)
for(const row of result.clips){
  for(const [kind,digest] of [['copy',row.copy],['undo',row.sha256]]){
    const name=row.key+'-'+kind+'.directorpack'
    const data=await bytes(input+'/'+name)
    assert.equal(hash(data),digest,'作品包与复核记录不一致 '+name)
    put('projects/'+name,data)
  }
}
assert.equal(result.clips.length,3)
const geometry=await json(surface+'/geometry.json')
const measurements=Object.entries(geometry).map(([label,rows])=>({
  label,intersections:rows.map(({tick,allPairs})=>[tick,allPairs]).filter(([,pairs])=>pairs>0)
}))
assert.deepEqual(measurements.find(m=>m.label==='0-soft').intersections.map(p=>p[0]),[3,4,5,6,7,8])
assert.deepEqual(measurements.find(m=>m.label==='1-soft').intersections.map(p=>p[0]),[6,7,20])
put('intersections.json',measurements)
put('shore.json',await json(live+'/shots.json'))
async function movie(group,key,name,title,angle,frames){
  const path=join(core,group,name+'.mp4')
  const record=JSON.parse(execFileSync('ffprobe',['-v','error','-threads','1','-count_frames','-select_streams','v:0',
    '-show_entries','stream=nb_read_frames,r_frame_rate,duration,width,height','-of','json',path],{windowsHide:true})).streams[0]
  assert.equal(record.r_frame_rate,'24/1')
  assert.equal(+record.nb_read_frames,frames)
  const src='films/'+name+'.mp4'
  put(src,await readFile(path))
  clips.push({src,key,title,angle,frames,fps:24,seconds:+record.duration,width:record.width,height:record.height})
}
for(const [name,label] of [['front','正面'],['back','反面']])await movie(mesh,'skin',name,'两次交接',label,104)
await movie(mesh,'half','release-half','松手近景','半速',52)
for(const [id,title] of ['罗盘交接','青釉杯交接','单人放杯'].entries())
  for(const [name,angle] of [['front','正面'],['reverse','反面']])await movie(input,String(id),id+'-'+name,title,angle,id===2?48:52)
await movie(live,'live','live','浅滩走位','正面',124)
const template=await readFile(join(import.meta.dirname,'index.html'),'utf8')
put('index.html',template.replace('/*CATALOG*/',()=>JSON.stringify(clips)))
put('README.md',await readFile(join(import.meta.dirname,'guide.md')))
put('SHA256SUMS.txt',Object.entries(files).map(([path,b])=>hash(b)+'  '+path).join('\n')+'\n')
for(const [path,b] of Object.entries(files)){
  await mkdir(join(root,dirname(path)),{recursive:true})
  await writeFile(join(root,path),b)
}
const archive=zipSync(Object.fromEntries(Object.entries(files).map(([path,b])=>['review/'+path,b])),{level:1})
await writeFile(join(out,'review.zip'),archive)
const meta={built:new Date().toISOString(),studio:relative(out,root)+'/index.html',sha256:hash(archive),
  bytes:archive.length,files:Object.keys(files).length,clips}
await writeFile(join(out,'build.json'),JSON.stringify(meta,null,2))
console.log(meta.built,meta.bytes,meta.files,meta.sha256)
