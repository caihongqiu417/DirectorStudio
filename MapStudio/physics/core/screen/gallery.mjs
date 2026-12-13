// Build an offline local review page. Only thumbnails are embedded, movies stay in place.
import {readFileSync,writeFileSync,statSync,existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {join,resolve,relative,isAbsolute,sep} from 'node:path'

if(!process.argv[2])throw Error('node gallery.mjs <实测目录>')
const dir=resolve(process.argv[2])
const json=file=>JSON.parse(readFileSync(join(dir,file),'utf8').replace(/^\uFEFF/,''))
const local=file=>fileURLToPath(new URL(file,import.meta.url))
function url(file){
  const abs=resolve(dir,file)
  if(!statSync(abs).isFile())throw Error('缺少文件 '+abs)
  const rel=relative(dir,abs)
  return isAbsolute(rel)?pathToFileURL(abs).href:rel.split(sep).map(encodeURIComponent).join('/')
}
const list=[]
function add(group,id,title,video,note,limit,links,{badge,pair,focus,expected,cues=[]}={}){
  const path=resolve(dir,video)
  const run=(exe,args)=>execFileSync(exe,['-v','error',...args],{windowsHide:true})
  const [v]=JSON.parse(run('ffprobe',['-select_streams','v:0','-show_entries','stream=nb_frames,r_frame_rate','-of','json',path])).streams
  const [num,den]=v.r_frame_rate.split('/').map(Number)
  const fps=num/den,frames=Number(v.nb_frames)
  if(!(fps>0&&frames>0)||expected&&(expected.frames!==frames||expected.fps!==fps))throw Error('帧率或片长与记录不符 '+path)
  const thumb=run('ffmpeg',['-threads','1','-ss',String((focus??Math.floor(frames*.4))/fps),'-i',path,
    '-vf','scale=204:112:force_original_aspect_ratio=decrease,pad=204:112:(ow-iw)/2:(oh-ih)/2:0x111b22','-frames:v','1','-c:v','mjpeg','-threads','1','-f','image2pipe','-'])
  if(!thumb.length)throw Error('缩略图读取失败 '+path)
  list.push({group,id,title,video:url(video),note,limit,badge,pair,fps,frames,cues,thumb:'data:image/jpeg;base64,'+thumb.toString('base64'),
    links:Object.entries(links).map(([label,file])=>[label,url(file)])})
}

const bench='bench02/'
const {reports:{original,edited,undo}}=json(bench+'report.json')
const [before,after]=['original','edited'].map(k=>json(bench+k+'.take.json').metadata)
const cm=t=>Math.round(t.seatHeightM*100)
const match=original.digest===undo.digest?'撤销后，全部作品帧与原版一致。':'撤销结果与原版有差异，请检查报告。'
const cue='左侧原版凳高 '+cm(before)+' 厘米，右侧改为 '+cm(after)+' 厘米。'+before.origin+' 的同一段动作中，碰帘帧数从 '+original.cloth.frames+' 帧变为 '+edited.cloth.frames+' 帧。'
const marks=[['碰球',edited.ballHit],['首次碰帘',edited.cloth.first],['最后碰帘',edited.cloth.last]].filter(([,f])=>Number.isInteger(f))
for(const [key,title] of [['front','正面'],['reverse','背面']]){
  add('综合镜头',key,'起坐与触帘 · '+title,bench+key+'.mp4',cue+' '+match,
    '演员用骨架和简化体表示，帘布按三角面显示。这里只验证了这段动捕的接触与反馈，服装、手指和最终蒙皮仍需单独检查。',
    {'逐帧对照':bench+'review.html','原版工程':bench+'original.take.json','修改工程':bench+'edited.take.json','撤销工程':bench+'undo.take.json','实测报告':bench+'report.json','生成脚本':local('../bench.mjs')},
    {pair:'bench',focus:edited.cloth.first??undefined,cues:marks,expected:{frames:edited.count,fps:edited.fps}})
}
const {items}=json('audit/manifest.json')
for(const row of items){
  add('分项实测',row.id,row.title,row.video,row.note,row.limit,{'工程':row.project,'模块接口':row.entry,'复现脚本':row.source},{expected:row})
}

// Only publish the two manually inspected runs, never auto-promote a new solver result.
for(const [radius,folder] of [[2,'solve-is8bedda'],[4,'solve-u3motyv_']]){
  const base='handoff/'+folder+'/'
  const {source,settings}=json(base+'solver.json')
  if(settings.radiusMm!==radius)throw Error('修正搜索半径与审片记录不符')
  const stats=json(base+'summary.json')
  const changes=stats.map(s=>s.name+'从 '+s.crossed.original.length+' 帧降到 '+s.crossed.corrected.length+' 帧').join('，')
  const jumps=stats.map(s=>s.correctionMotion[1].peakMm.toFixed(3)).join(' / ')
  const reason=radius===2?'仅推荐离线预览。罗盘在第 19、20 帧，杯在第 20、21 帧仍有相交。':'不推荐。第 19 到 20 帧道具跳动，杯与持有手的最大间隙增至 1.857 毫米。'
  add('交接修正','contact'+radius,'道具避让 · '+radius+' mm',base+'contact-24fps.mp4',
    '从左到右为原轨、刚体、修正。统计手与道具相交的帧数后，'+changes+'。相邻帧修正量最大变化为 '+jumps+' 毫米。杯子从第 52 帧重新计数。',
    reason+'只平移道具，演员手势保留原样。双手之间仍有穿插，转腕需要复看。',
    {'接触段半速':base+'contact-half.mp4','罗盘修正':base+'0-correction.json','青釉杯修正':base+'1-correction.json','检测记录':base+'summary.json',
      '求解参数':base+'solver.json','输入记录':'handoff/'+source+'/report.json','复测说明':local('../handoff/CONTACT.md')},
    {badge:radius===2?'推荐预览':'不推荐',pair:'hands',focus:24,expected:{fps:24,frames:104},
      cues:[['罗盘 F19',19],['罗盘 F24',24],['青釉杯 F20',72],['青釉杯 F23',75],['青釉杯 F30',82]]})
}
if(new Set(list.map(c=>c.id)).size!==list.length)throw Error('有重复的片段 ID')
const html=readFileSync(local('./gallery.html'),'utf8').replace('/*CLIPS*/',()=>JSON.stringify(list).replaceAll('<','\\u003c'))
writeFileSync(join(dir,'index.html'),html)
console.log(JSON.stringify({page:join(dir,'index.html'),clips:list.length,workbench:existsSync(join(dir,'studio/workbench.html'))}))
