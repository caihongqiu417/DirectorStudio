// Keep the portable handoff separate from source control. Recheck each
// exported package against its browser record before adding it to the ZIP.
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {dirname,join,resolve} from 'node:path'
import {zipSync} from 'fflate'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {readPack} from '../pack.mjs'
const core=resolve(process.argv[2])
const out=await mkdtemp(join(core,'project/kit-'))
console.log(out)
const files={},playlist=[]
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const read=path=>readFile(join(core,path))
const record=async path=>JSON.parse(await read(path))
async function include(name,path,digest){
  assert(!(name in files)&&!name.includes('..'))
  const raw=await read(path)
  if(digest)assert.equal(hash(raw),digest)
  if(name.endsWith('.directorpack'))await readPack(raw)
  files[name]=raw
}
const shots=await record('project/review08/result.json')
const props=await record('project/contact/review08/result.json')
const origin=await record('project/native08/result.json')
const history=await record('project/recovery-rQKbrz/report.json')
for(const r of [shots,props,origin])assert.deepEqual(r.errors,[])
await include('studio.html','studio/director08.html')
for(const {i,copy,undo,reopened} of shots.clips){
  assert.equal(copy,history[i].copy)
  assert(undo&&reopened)
  await include('takes/'+i+'.directorpack','project/review08/'+i+'-avoid.directorpack',copy)
  await include('takes/'+i+'-original.directorpack','project/review08/'+i+'-undo.directorpack',history[i].original)
}
for(const row of props.clips){
  assert(row.undo)
  await include('takes/walk-'+row.stem+'.directorpack','project/contact/review08/'+row.stem+'.directorpack',row.copy)
}
for(const [slot,item] of origin.clips.entries()){
  assert(item.undo&&item.reopened&&item.sameZip)
  if(slot===2)await include('takes/2.directorpack','project/native08/2-copy.directorpack',item.copy)
}
const groups=[
  ['收手时两只手分开','交接后只调整接方手腕。第 29 帧两手最小间隙为 0.512 毫米。左右两版道具位置和另三只手未变。',
    '真实蒙皮重绘 · 第 29 帧原有的相交三角面用红点标出。',[[24,'接空'],[29,'双手最近'],[36,'松手']],'project/early/film-mtwwcs_9',['front','back']],
  ['握持时避开道具','先看罗盘，再看杯。左右仅改变交接前的腕部姿势。第 24 帧起两版保持一致。',
    '真实蒙皮重绘 · 这一组只比较前段修正，后续收手另看第一组。',[[3,'罗盘 3'],[8,'罗盘 8'],[58,'杯 6'],[72,'杯 20']],'project/early/film-efbmyn15',['front','back']],
  ['罗盘接空','左侧接住，右侧接空。右侧调整早段握持姿势，第 36 帧脱手，六帧缓出。',
    '骨架工作台 · 计数为对应版本的手部表面检查。',[[3,'握持'],[24,'接空'],[36,'松手'],[48,'落地']],'project/review08',['0-front','0-back']],
  ['杯子接空','左侧接住，右侧接空。右侧叠加了握持与收手避让，保留了松手后的运动。',
    '骨架工作台 · 可在编辑器中切换持物避让和双手避让。',[[20,'握持'],[29,'两手分开'],[36,'松手'],[48,'落地']],'project/review08',['1-front','1-back']],
  ['第一次推箱','同一段表演新增可移动道具。首次接触在第 26 帧，整段共 9 帧接触。第三段将箱子移出路线。',
    '骨架与盒体 · 第 62 帧脚尖球仍进入箱体约 2.91 毫米。',[[26,'首次碰箱'],[62,'脚尖复查']],'project/contact/review02',['0-on-front','0-on-back','0-off-front']],
  ['换演员推箱','另一位演员按自己的步态经过。同样的设置得到 3 帧接触。移开 85 厘米后，两个演员都不再碰箱。',
    '骨架与盒体 · 第 51 帧脚尖球仍进入箱体约 1.21 毫米。',[[26,'首次碰箱'],[51,'脚尖复查']],'project/contact/review02',['1-on-front','1-on-back','1-off-front']],
  ['浅滩换路线','两版均沿实际地形行走。改位后左脚在第 25 帧避开箱角，末段箱子水平移动约 516 毫米。',
    '物理代理 · 第 14 帧右脚尖球仍进入箱体约 20.65 毫米。',[[10,'左脚'],[14,'右脚'],[25,'箱角']],'grade/recheck/check-ZVNWyX/review-9NLaaa',['walk']],
  ['独自放杯','第 14 帧仍握住杯子，第 15 帧松手，第 25 帧落地。',
    '骨架工作台 · 调整到其他松手时刻时需要重新核对手势。',[[14,'末次握持'],[15,'松手'],[25,'落地']],'project/review05',['2-front','2-reverse']]
]
for(const [id,[title,note,limit,marks,dir,movies]] of groups.entries()){
  const clips=[]
  for(const [j,name] of movies.entries()){
    const path=dir+'/'+name+'.mp4',file='film/'+id+'-'+j+'.mp4'
    const stream=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-select_streams','v:0',
      '-show_entries','stream=r_frame_rate,nb_read_frames','-of','json',join(core,path)],{windowsHide:true})).streams[0]
    assert.equal(stream.r_frame_rate,'24/1')
    assert(marks.every(([n])=>n<+stream.nb_read_frames))
    await include(file,path)
    clips.push({file,length:+stream.nb_read_frames,label:['正面','反面','移开箱子'][j]})
  }
  playlist.push({title,note,limit,marks,clips})
}
const html=await readFile(join(import.meta.dirname,'index.html'),'utf8')
files['index.html']=Buffer.from(html.replace('/*REEL*/',()=>JSON.stringify(playlist)))
files['SHA256SUMS.txt']=Buffer.from(Object.entries(files).map(([k,v])=>hash(v)+'  '+k+'\n').join(''))
for(const [name,bytes] of Object.entries(files)){
  await mkdir(join(out,'review',dirname(name)),{recursive:true})
  await writeFile(join(out,'review',name),bytes,{flag:'wx'})
}
const zip=zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>['review/'+k,v])),{level:1})
await writeFile(join(out,'review.zip'),zip,{flag:'wx'})
console.log(hash(zip),zip.length)
