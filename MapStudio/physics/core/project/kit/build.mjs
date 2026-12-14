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
const guard=process.argv.includes('--guard')
const scene=guard||process.argv.includes('--scene')
const ease=scene||process.argv.includes('--ease')
const variants=ease||process.argv.includes('--angles')
const steps=variants||process.argv.includes('--steps')
const bundled=steps||process.argv.includes('--bundled')
const knees=bundled||process.argv.includes('--knees')
const linked=knees||process.argv.includes('--linked')
const additions=linked||process.argv.includes('--revisions')
const extended=additions||process.argv.includes('--performance')
const measured=extended||process.argv.includes('--surfaces')
const version=extended?'11':measured?'10':'08'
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
const cuts='project/review'+version
const walks='project/contact/review'+version
const native='project/native'+version
const shots=await record(cuts+'/result.json')
const props=await record(walks+'/result.json')
const origin=await record(native+'/result.json')
const history=await record(measured?'project/intervals-DWUOFM/report.json':'project/recovery-rQKbrz/report.json')
for(const r of [shots,props,origin])assert.deepEqual(r.errors,[])
await include('studio.html','studio/director'+(guard?'28':scene?'26':ease?'25':variants?'24':steps?'22':bundled?'20':knees?'18':linked?'16':additions?'12':version)+'.html')
for(const {i,copy,undo,reopened} of shots.clips){
  assert.equal(copy,history[i].copy)
  assert(undo&&reopened)
  await include('takes/'+i+'.directorpack',cuts+'/'+i+'-avoid.directorpack',copy)
  await include('takes/'+i+'-original.directorpack',cuts+'/'+i+'-undo.directorpack',history[i].original)
}
for(const row of props.clips){
  assert(row.undo)
  await include('takes/walk-'+row.stem+'.directorpack',walks+'/'+row.stem+'.directorpack',row.copy)
}
for(const [slot,item] of origin.clips.entries()){
  assert(item.undo&&item.reopened&&item.sameZip)
  if(slot===2)await include('takes/2.directorpack',native+'/2-copy.directorpack',item.copy)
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
const digests=new Map()
if(measured){
  const feet='project/footfilm/film-iz9aidiw'
  const hand='project/sweep/film-727sa7rq'
  const proof=await record('project/skinwalk/audit-y52xxbrr/summary.json')
  for(const row of props.clips)
    assert(Object.values(proof.clips).some(c=>c.sha256===row.copy&&c.all.pairs===0))
  const films=await record(feet+'/film.json')
  assert.equal(films.clips.length,4)
  for(const f of films.clips)digests.set(feet+'/'+f.file,f.sha256)
  assert.equal(history[1].copy,(await record('project/sweep/pass-NYlgwC/1.json')).copy)
  const diagnostics=[
    ['鞋底推箱','两边演员动作相同。左边按关节球推箱，右边按鞋服表面采样。整帧相交从 18 帧降至 0 帧。',
      '上排固定全身，下排近看实测鞋服。第 25 帧开始受力。红色标出相交三角面，帧内距离是估算。',[[25,'首次受力'],[26,'最近处'],[62,'再次推箱']],feet,['0-front','0-reverse']],
    ['换演员复测','相同参数换一位演员。整帧相交从 11 帧降至 0 帧。第 62 帧末，靴子与木箱相距约 3.20 毫米。',
      '演员逐帧蒙皮来自播放器。两段都有提前受力风险，物理子步内的接触时刻仍需复核。',[[25,'首次受力'],[26,'抬脚'],[62,'最近处']],feet,['1-front','1-reverse']],
    ['接杯帧间避让','左边已修正整帧穿插。右边只增加接收手的两段手腕姿势，靠近和收回时各让一次。',
      '按相邻帧的顶点直线移动估算。右边 51 段未测到相交。松手时手指仍会突然张开。',[[19,'手与杯'],[28,'两只手'],[36,'松手']],hand,['front','back']]
  ]
  const [early,grip,compass,cup,first,second,route,drop]=groups
  compass[4]=extended?cuts:'project/review09'
  cup[1]='左边接住，右边接空并避让。第 36 帧松手。第 48 帧手臂有跳动，道具接地高度仍需复核。'
  cup[2]='工作台可切换双手避让和帧间避让。手指姿态以播放器实测为准。'
  cup[4]=compass[4]
  for(const [i,film] of [first,second].entries()){
    film[0]=i?'换演员摆箱':'摆箱与移开'
    film[1]='试拍时插入道具，首次受力在第 25 帧。点“移开箱子”看同一段表演，箱子沿 Z 移开 85 厘米。'
    film[2]='骨架工作台，按鞋服采样。可在工作台第 '+(6+i)+' 个镜头重新摆放。'
    film[3]=[[25,'首次受力'],[62,'后段']]
    film[4]=walks
  }
  groups.splice(0,groups.length,...diagnostics,first,second,compass,cup,route,drop,early,grip)
}
let extra=''
if(extended){
  const {performanceClips}=await import('./performance.mjs')
  extra=await performanceClips({record,include,history,groups,hash})
}
if(additions){
  const {revisions}=await import('./revisions.mjs')
  extra+=await revisions({record,include,history,groups,hash,files,linked})
}
if(linked){
  const {linkedClips}=await import('./linked.mjs')
  extra+=await linkedClips({record,include,groups,hash,files,bundled})
}
if(bundled){
  const directory='project/bundle/check-20'
  const fromUI=await record(directory+'/result.json')
  const fromHost=await record('project/bundle/run-v6nrhjx6/verified.json')
  const legacy=await record('project/compatibility/linked-fldjdyrc/linked.json')
  assert.deepEqual(fromUI.errors,[])
  assert.equal(fromHost.info.sidecars,0)
  assert.equal(fromHost.info.rejected,16)
  assert.equal(fromUI.clips.length,2)
  for(const {i,linked:digest,copy,track} of fromUI.clips){
    const host=fromHost.results.find(r=>r.i===String(i))
    const old=legacy.cases.find(r=>r.index===String(i))
    assert(host.reloaded&&host.reverse&&host.originalPreserved&&host.history===80)
    assert(old.measuredRowsMatch&&!old.resavedHasExtension)
    assert.equal(digest,host.linked)
    assert.equal(digest,old.input)
    assert.equal(copy,hash(files['player/'+i+'.directorpack']))
    assert.equal(track,hash(files['arm/'+i+'.json']))
    await include('linked/'+i+'.directorpack',directory+'/'+i+'-linked.directorpack',digest)
  }
  extra='<div class="row"><strong>单文件联动作品</strong><a href="linked/0.directorpack" download>罗盘</a><a href="linked/1.directorpack" download>杯子</a></div>'+
    '<p>在工作台打开其中一份，直接看第 24 帧的肘部和第 36 帧的手指。普通导演片场只播放基础动作，另存会移除联动轨道，请保留原件。</p>'+extra
}
if(knees){
  const evidence='grade/placement/check-18'
  const report=await record(evidence+'/result.json')
  const physical=await record('grade/placement/run-wIElR8/report.json')
  assert(physical.verified&&report.clips.length===3&&report.clips[2].unchanged)
  assert.deepEqual(report.errors,[])
  const changes=[]
  for(const {i,hash:digest,undo,redo,reopened,reblocked} of report.clips.slice(0,2)){
    assert(undo&&redo&&reopened&&reblocked)
    const file='knee-'+i+'.take.json'
    const take=await record(evidence+'/'+file)
    assert.equal(hash(JSON.stringify(take)),digest)
    assert.deepEqual(take.systems,JSON.parse(files['takes/leg-'+i+'.take.json']).systems)
    const {before,after,strength,pathMm}=take.metadata.kneeAdjustment
    assert.equal(strength,physical.routes[i].strength)
    assert.equal(after.shin.depth,-physical.routes[i].selected.targetShin.value)
    await include('takes/'+file,evidence+'/'+file)
    const pair=key=>before[key].depth.toFixed(2)+' → '+after[key].depth.toFixed(2)+' 毫米'
    changes.push([i?'换位后再调膝盖':'膝盖避让',
      '保持髋和脚不动，试算后采用 '+strength*100+'% 调整。小腿穿入 '+pair('shin')+'，脚掌穿入 '+pair('sole')+'。',
      '按骨点和箱面估算。箱子同一帧的位置最多改变 '+pathMm.toFixed(1)+' 毫米。工作台可用“小腿近景”跳到调整后的峰值。',
      [[before.shin.tick,'原峰值'],[after.shin.tick,'调整后'],[after.sole.tick,'查脚掌']],
      evidence,['knee-'+i+'-front','knee-'+i+'-back']])
  }
  groups.splice(4,0,...changes)
  extra+='<div class="row"><strong>调整膝盖后</strong><a href="takes/knee-0.take.json" download>贴坡避让</a><a href="takes/knee-1.take.json" download>换位后避让</a></div><p>重新计算时，请先打开“小腿调整后”中的对应版本。第三条路线没有小腿穿入，工作台会保留原走位。</p>'
}
if(steps){
  const folder='grade/step/check-22'
  const browser=await record(folder+'/result.json')
  const physical=await record('grade/step/run-2UOr9T/report.json')
  assert.deepEqual(browser.errors,[])
  assert(physical.verified&&browser.clips.length===3&&browser.clips[2].unchanged)
  assert.equal(browser.clips[2].hash,physical.routes[2].sourceHash)
  const items=[]
  for(const row of browser.clips.slice(0,2)){
    const {i}=row,ref=physical.routes[i]
    assert(row.discarded&&row.undo&&row.redo&&row.reopened&&row.reblocked)
    assert.equal(hash(JSON.stringify(JSON.parse(files['takes/knee-'+i+'.take.json']))),ref.sourceHash)
    const name='step-'+i+'.take.json'
    const take=await record(folder+'/'+name)
    assert.equal(hash(JSON.stringify(take)),row.hash)
    const {before,after,pathMm}=take.metadata.stepAdjustment
    assert.deepEqual(after.sole,row.peak)
    assert.equal(after.sole.tick,ref.adjustment.after.sole.tick)
    assert(Math.abs(after.sole.depth-ref.adjustment.after.sole.depth)<1e-6)
    await include('takes/'+name,folder+'/'+name)
    items.push([i?'换位后调整脚步':'摆动脚避让',
      '只调整未承重的脚。脚掌最大穿入从 '+before.sole.depth.toFixed(2)+' 降到 '+after.sole.depth.toFixed(2)+
      ' 毫米。超过 1 毫米的单脚帧数从 '+before.over1+' 变为 '+after.over1+'。',
      '按骨点和箱体估算。箱子同帧最大偏移 '+pathMm.toFixed(2)+' 毫米。请复看擦碰时长、箱子去向和入水。',
      [[before.sole.tick,'原峰值'],[after.sole.tick,'复查脚掌'],[after.shin.tick,'复查小腿']],
      folder,['step-'+i+'-front','step-'+i+'-back']])
  }
  groups.splice(6,0,...items)
  extra+='<div class="row"><strong>调整脚步后</strong><a href="takes/step-0.take.json" download>贴坡摆动脚</a><a href="takes/step-1.take.json" download>换位后摆动脚</a></div><p>从“调整膝盖后”试拍，选“调整脚步”。确认后点“脚掌近景”定位最深的帧。换位版的轻微擦碰持续得更久。</p>'
}
if(variants){
  const {angles}=await import('./angles.mjs')
  extra=await angles({record,include,groups,files,hash})+extra
}
if(ease){
  const {releases}=await import('./ease.mjs')
  extra=await releases({record,include,groups,digests,hash,files})+extra
}
if(scene){
  const {scene:addScene}=await import('./scene.mjs')
  extra=await addScene({record,include,groups,digests,hash,files})+extra
}
if(guard){
  const {comparison}=await import('../../grade/guardui/compare.mjs')
  extra=await comparison({record,include,groups,hash})+extra
}
for(const [id,[title,note,limit,marks,dir,movies,labels]] of groups.entries()){
  const clips=[]
  for(const [j,name] of movies.entries()){
    const path=dir+'/'+name+'.mp4',file='film/'+id+'-'+j+'.mp4'
    const stream=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-select_streams','v:0',
      '-show_entries','stream=r_frame_rate,nb_read_frames','-of','json',join(core,path)],{windowsHide:true})).streams[0]
    assert.equal(stream.r_frame_rate,'24/1')
    assert(marks.every(([n])=>n<+stream.nb_read_frames))
    await include(file,path,digests.get(path))
    clips.push({file,length:+stream.nb_read_frames,label:labels?.[j]??['正面','反面','移开箱子'][j]})
  }
  playlist.push({title,note,limit,marks,clips})
}
const html=await readFile(join(import.meta.dirname,'index.html'),'utf8')
const page=html.replace('/*REEL*/',()=>JSON.stringify(playlist)).replace('</footer>',()=>extra+'</footer>')
files['index.html']=Buffer.from(measured?page.replace('杯子双手避让','杯子帧间避让')
  .replace('逐帧表面检查尚未覆盖帧间连续接触。','整帧数据来自播放器。帧间按直线移动估算，物理子步使用箱子实算轨迹。'):page)
files['SHA256SUMS.txt']=Buffer.from(Object.entries(files).map(([k,v])=>hash(v)+'  '+k+'\n').join(''))
for(const [name,bytes] of Object.entries(files)){
  await mkdir(join(out,'review',dirname(name)),{recursive:true})
  await writeFile(join(out,'review',name),bytes,{flag:'wx'})
}
const zip=zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>['review/'+k,v])),{level:1})
await writeFile(join(out,'review.zip'),zip,{flag:'wx'})
console.log(hash(zip),zip.length)
