import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'

const dir=process.argv[2]
const text=key=>readFile(join(dir,key),'utf8')
const sha=v=>createHash('sha256').update(v).digest('hex')
const page=await text('review.html')
const links=[...page.matchAll(/href="([^"]+)" download/g)].map(m=>decodeURIComponent(m[1]))
const decoded=JSON.parse(await text('decode.json')).streams[0]
const shot=JSON.parse(await text('shot.json'))
const report=JSON.parse(await text('playback.json'))
assert.equal(report.sha256,sha(await readFile(join(dir,'compare.mp4'))))
assert.equal(decoded.avg_frame_rate,'24/1')
assert.equal(+decoded.nb_read_frames,372)
assert.equal(new Set(report.rgb24SHA256).size,372)
assert.equal(links.length,3)
for(const [i,part] of shot.parts.entries()){
  const project=JSON.parse(await readFile(join(dir,links[i]),'utf8'))
  assert.equal(sha(JSON.stringify(project)),part.source)
  assert.equal(part.chart.length,124)
  assert.ok(part.maxJointMM<.001)
}

// Exercise the local chapter and frame navigation without a browser profile.
const video={currentTime:0,paused:true,pause(){this.paused=true},play(){this.paused=false},addEventListener(name,fn){this[name]=fn}}
const buttons={video,output:{},'#play':{},'#next':{},'#previous':{}}
const group=(key,values)=>values.map(n=>({dataset:{[key]:n},classList:{toggle(){}}}))
const chapters=group('c',[0,1,2]),keys=group('t',[68,71,72,82])
const document={querySelector:key=>buttons[key],querySelectorAll:key=>key==='[data-c]'?chapters:keys}
const script=page.match(/<script>([\s\S]+?)<\/script>/)[1]
runInNewContext(script,{document,requestAnimationFrame(){}})
keys[2].onclick()
chapters[1].onclick()
assert.equal(buttons.output.textContent,'F072')
assert.equal(Math.floor(video.currentTime*24),196)
buttons['#previous'].onclick()
chapters[2].onclick()
assert.equal(Math.floor(video.currentTime*24),319)
buttons['#next'].onclick()
assert.equal(buttons.output.textContent,'F072')
buttons['#play'].onclick()
assert.equal(video.playbackRate,1)
assert.equal(video.paused,false)
console.log('三份源工程、视频摘要、帧数、机位切换和逐帧定位通过。')
