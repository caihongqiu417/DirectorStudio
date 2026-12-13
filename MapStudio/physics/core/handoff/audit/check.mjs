// Read the six public subpaths, run the SDK bridges, decode every selected clip.
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdirSync,writeFileSync,statSync} from 'node:fs'
import {homedir} from 'node:os'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const path=(...parts)=>resolve(...parts).replaceAll('\\','/')
const src=path(import.meta.dirname,'../../..')
const base=path(homedir(),'Documents/ZaojingReview/CinePhysics-1213')
const output=path(base,'core/audit')
mkdirSync(output,{recursive:true})
Object.assign(process.env,{TEMP:output,TMP:output,MAP_DIST:output,CUDA_VISIBLE_DEVICES:'-1'})
const pkg='@director-studio/scene-physics'
const sdk=await import(pkg)
const picks=[
  ['scene','周转箱落水','core/map-example/release-KXGC7T','compare','original.shot','core/map-example/run.mjs',24,192,
    '周转箱移开 1.2 米，原本能抓住的手抓空了。','手是球形代理，水域和底部碰撞只覆盖局部。'],
  ['actors','高凳与低凳','actors/final','review','high.take','actors/review.mjs',30,524,
    '同段动捕对照原姿势、高凳和低凳。','用骨架和支撑盒复核，需要同目录上一级的 ASF 和 AMC 动捕文件。'],
  ['grasp','两人递物','grasp','review-24fps','edited.grasp','grasp/replay.mjs',24,104,
    '罗盘和杯子在加入递出意图后都于第 24 帧换手。','原片叠加识别结果，手部姿势沿用存档，仍有表面相交。'],
  ['rigid','连锁碰撞与柜门','rigid/upstream/review','compare','counter.project','rigid/demo.mjs',24,396,
    '对照碰倒薄块、搬运包裹和柜门受阻。','所选工程是第一段。手和前臂用代理，未测衣袖。'],
  ['cloth','两人牵绳','cloth/v2/skin','line-comparison','edited','cloth/skin/review.mjs',30,162,
    '改用手套背侧系点，样本中两端的相交帧均由 162 降为 0。','这是系绳约束，拉紧程度会变，没有手指抓放动作。'],
  ['environment','涉水与草地','environment','compare-24fps','original','environment/workshop.mjs',24,288,
    '改走岸边后，演员涉水从 105 帧降到 0 帧。','编排走位与代理骨架，水面和压痕采用高度场。']
]
assert.deepEqual(picks.map(row=>row[0]),sdk.phases)
const run=(bin,args)=>execFileSync(bin,args,{cwd:src,encoding:'utf8',windowsHide:true})
const tests=run(process.execPath,['--test','--test-concurrency=1','--test-reporter=tap','sdk.test.mjs','rigid/bridge.test.mjs'])
assert.match(tests,/^# skipped 0\s*$/m)
const items=[]
for(const [id,title,folder,clip,edit,file,fps,frames,note,limit] of picks){
  const mod=await import(pkg+'/'+id)
  assert.equal(typeof mod.createSystem,'function')
  assert.equal(sdk[id].createSystem,mod.createSystem)
  const entry=path(fileURLToPath(import.meta.resolve(pkg+'/'+id)))
  const source=path(src,file),video=path(base,folder,clip+'.mp4'),project=path(base,folder,edit+'.json')
  for(const f of [entry,source,video,project])assert(statSync(f).size>0)
  const doc=JSON.parse(readFileSync(project,'utf8'))
  assert.equal(doc.fps??fps,fps)
  const [track]=JSON.parse(run('ffprobe',['-v','error','-threads','1','-select_streams','v:0',
    '-count_frames','-show_entries','stream=width,height,avg_frame_rate,nb_read_frames','-of','json',video])).streams
  assert.equal(track.avg_frame_rate,fps+'/1')
  assert.equal(+track.nb_read_frames,frames)
  items.push({id,title,video,project,entry,source,note,limit,fps,frames,width:track.width,height:track.height})
  console.log(id,fps,frames)
}
const passed=Number(tests.match(/^# pass (\d+)/m)[1])
assert(passed>0)
writeFileSync(path(output,'tests.tap'),tests)
writeFileSync(path(output,'manifest.json'),JSON.stringify({passed,items},null,2)+'\n')
console.log(passed,'tests passed',path(output,'manifest.json'))
