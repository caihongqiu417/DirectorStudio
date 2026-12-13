// CPU 解码验片。按每帧时间戳读取视频流并核对帧数，无需显卡或桌面窗口。
import {spawnSync} from 'node:child_process'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
const folder=process.argv.includes('--main')?'review':'ink'
const dir=join(homedir(),'Documents','SkillStudioDev','contrib','effectkit',folder)
const results=[]
for(const {name,frames=91} of JSON.parse(await readFile(join(dir,'review.json'),'utf8'))){
  const start=performance.now()
  const r=spawnSync('ffmpeg',['-loglevel','error','-progress','pipe:1','-threads','1','-re','-i',join(dir,name+'.mp4'),
    '-an','-fps_mode','passthrough','-f','null','-'],{encoding:'utf8'})
  const elapsed=(performance.now()-start)/1000
  assert.equal(r.status,0,r.stderr)
  const last=Object.fromEntries(r.stdout.trim().split(/\r?\n/).map(line=>line.split('=')))
  assert.equal(+last.frame,frames)
  assert.equal(+last.drop_frames,0)
  const row={name,elapsed,frames,dropped:+last.drop_frames,time:latestTime(last),speed:last.speed}
  results.push(row);console.log(row)
}
function latestTime(last){return Number(last.out_time_us)/1e6}
await writeFile(join(dir,'cpu-playback.json'),JSON.stringify(results,null,2))
