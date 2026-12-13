// node tests/audio-window.mjs [input.skillproject] [output-directory]
// Reuses the controlled event window from contrib/mixlab/cross.mjs. No editor build required.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {transform} from 'esbuild'
import {chromium} from 'playwright-core'

const root=fileURLToPath(new URL('..',import.meta.url))
const local=join(homedir(),'Documents/SkillStudioDev')
const input=resolve(process.argv[2]??join(local,'contrib/listen/hit.skillproject'))
const out=resolve(process.argv[3]??join(local,'blocks/audio-cross'))
const temp=join(out,'browser-tmp')
await mkdir(temp,{recursive:true})
process.env.TMP=process.env.TEMP=temp
const project=await readFile(input,'utf8')
const skill=JSON.parse(project).skills[0]
const rate=48000,from=1,to=1+1/30,split=1.015
const wide=[[from,to]],narrow=[[from,split],[split,to]]
const first={time:1.001,shot:0,target:2,pos:{x:0,y:0,z:0},immune:false}
const second={...first,time:1.025,shot:1}
const spread={...first,secondary:true,target:3}
const cases={one:[first],two:[first,second],three:[first,spread,second],onlySecondary:[spread],
  separate:[first,{...spread,time:1.012},second],ground:[{...first,target:-1}],
  immune:[{...first,immune:true}],boundary:[{...first,time:from},{...second,time:to}]}
// In this window only impacts create noise sources. No release may be counted as a contact.
assert.ok(skill.sound!=='off'&&skill.volume>0)
for(let i=0;i<skill.count;i++){
  const at=skill.release+i*skill.interval
  assert.ok(at<=from||at>to,'请用没有出手事件落在测试窗口内的源工程')
}
const hash=data=>createHash('sha256').update(data).digest('hex')
// Web Audio sums simultaneous Float32 sources across independent renders. Bound the
// rounding error separately from onset timing, which must agree to the exact sample.
const tolerance=1/(64*32768)
const audio=await readFile(join(root,'app/audio.ts'),'utf8')
const browser=await chromium.launch({headless:true,channel:'msedge',downloadsPath:temp,
  args:['--disable-gpu','--mute-audio','--disk-cache-dir='+join(temp,'cache')]})
try{
  const page=await browser.newPage()
  // Serve the current TypeScript one module at a time. No generated bundle, source edits or server.
  const origin='https://audio-window.test'
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',
      body:'<script type="importmap">{"imports":{"zod":"/node_modules/zod/index.js"}}</script>'})
    if(!/^\/(?:app|contrib|node_modules\/zod)\/[\w./-]+\.js$/.test(url.pathname))return route.abort()
    const js=url.pathname.startsWith('/node_modules/')
    const path=js?url.pathname:url.pathname.replace(/\.js$/,'.ts')
    const source=path==='/app/audio.ts'?audio:await readFile(join(root,path),'utf8')
    const body=js?source:(await transform(source,{loader:'ts',target:'es2022',format:'esm'})).code
    return route.fulfill({contentType:'text/javascript',body})
  })
  await page.goto(origin)
  const observed=await page.evaluate(async({skill,cases,wide,narrow,rate,tolerance})=>{
    const {Sound,playCues}=await import('/app/audio.js')
    async function run(contacts,mode,windows=wide){
      const ctx=new OfflineAudioContext(1,2*rate,rate),starts=[]
      const make=ctx.createBufferSource.bind(ctx)
      ctx.createBufferSource=()=>{
        const node=make(),start=node.start.bind(node)
        node.start=(...args)=>{starts.push(args[0]);return start(...args)}
        return node
      }
      const sound=new Sound()
      sound.ctx=ctx
      sound.bus=ctx.createGain()
      sound.bus.connect(ctx.destination)
      const frame={contacts,shots:[],tails:[],statuses:[]}
      // One second at 48 kHz is exactly 375 render quanta, so both clocks can be aligned.
      let rendering
      if(mode==='preview'){
        const ready=ctx.suspend(1)
        rendering=ctx.startRendering()
        await ready
      }
      const clock=ctx.currentTime
      if(mode==='paused')sound.stop()
      for(const [from,to] of windows){
        if(mode==='movie')playCues(ctx,ctx.destination,skill,frame,from,to,to)
        else sound.cue(skill,frame,from,to)
      }
      if(rendering)await ctx.resume()
      const buffer=await (rendering??ctx.startRendering())
      sound.stop()
      const pcm=buffer.getChannelData(0)
      const samples=starts.map(t=>Math.round(t*rate))
      return {pcm,stats:{clock,count:samples.length,starts,samples,
        gap:samples.length===2?samples[1]-samples[0]:null,firstNonzero:pcm.findIndex(v=>v!==0)}}
    }
    function difference(a,b,begin=0,end=a.length){
      let peak=0
      for(let i=begin;i<end;i++)peak=Math.max(peak,Math.abs(a[i]-b[i]))
      return peak
    }
    function encode(pcm){
      const bytes=new Uint8Array(pcm.buffer)
      let s=''
      for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192))
      return btoa(s)
    }
    const report={},clips={},comparison={}
    for(const mode of ['preview','movie']){
      const results={}
      for(const [name,contacts] of Object.entries(cases))results[name]=await run(contacts,mode)
      const {one,two,three,separate}=results
      report[mode]=Object.fromEntries(Object.entries(results).map(([k,r])=>[k,r.stats]))
      comparison[mode]={secondaryDiff:difference(two.pcm,three.pcm),separateDiff:difference(two.pcm,separate.pcm),
        secondOnset:two.pcm.findIndex((v,i)=>Math.abs(v-one.pcm[i])>tolerance),
        beforeSecond:difference(one.pcm,two.pcm,0,49200),afterSecond:difference(one.pcm,two.pcm,49200)}
      clips[mode]=three.pcm
    }
    const divided=await run(cases.three,'movie',narrow)
    report.movieSplit=divided.stats
    report.previewAtZero=(await run(cases.three,'zero')).stats
    report.paused=(await run(cases.three,'paused')).stats
    report.reverse=(await run(cases.three,'zero',[[wide[0][1],1]])).stats
    comparison.paths=difference(clips.preview,clips.movie)
    comparison.split=difference(clips.movie,divided.pcm)
    return {report,comparison,preview:encode(clips.preview),movie:encode(clips.movie)}
  },{skill,cases,wide,narrow,rate,tolerance})

  function wave(base64){
    const data=Buffer.from(base64,'base64'),n=data.length/4
    const wav=Buffer.alloc(44+n*2)
    wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8)
    wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22)
    wav.writeUInt32LE(rate,24);wav.writeUInt32LE(2*rate,28)
    wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34)
    wav.write('data',36);wav.writeUInt32LE(2*n,40)
    for(let i=0;i<n;i++)wav.writeInt16LE(Math.round(32767*Math.min(1,Math.max(-1,data.readFloatLE(i*4)))),44+2*i)
    return wav
  }
  const {report,comparison}=observed
  const preview=wave(observed.preview),movie=wave(observed.movie)
  comparison.pcm16Max=0
  for(let i=44;i<preview.length;i+=2)
    comparison.pcm16Max=Math.max(comparison.pcm16Max,Math.abs(preview.readInt16LE(i)-movie.readInt16LE(i)))
  const evidence={browser:browser.version(),driver:'OfflineAudioContext',sampleRate:rate,channels:1,
    audioSha256:hash(audio),projectSha256:hash(project),previewSha256:hash(preview),movieSha256:hash(movie),
    skill:skill.id,wide,narrow,contacts:cases,report,comparison,tolerance,
    expected:{primary:2,starts:[48048,49200],gapSamples:1152,gapMs:24}}
  await Promise.all([writeFile(join(out,'audio-window.json'),JSON.stringify(evidence,null,2)+'\n'),
    writeFile(join(out,'preview.wav'),preview),writeFile(join(out,'movie.wav'),movie),
    writeFile(join(out,'hit.skillproject'),project)])
  const samples=[48048,49200]
  for(const mode of ['preview','movie']){
    const r=report[mode],diff=comparison[mode]
    assert.deepEqual(r.one.samples,[48048])
    for(const name of ['two','three','separate']){
      assert.equal(r[name].count,2)
      assert.deepEqual(r[name].samples,samples,mode+' '+name)
      assert.equal(r[name].gap,1152)
    }
    assert.deepEqual(r.boundary.samples,[49600])
    for(const name of ['ground','onlySecondary','immune']){
      assert.equal(r[name].count,0)
      assert.equal(r[name].firstNonzero,-1)
    }
    assert.equal(r.three.firstNonzero,48048)
    assert.equal(diff.secondOnset,49200)
    assert.ok(diff.secondaryDiff<=tolerance)
    assert.ok(diff.separateDiff<=tolerance)
    assert.ok(diff.beforeSecond<=tolerance)
    assert.ok(diff.afterSecond>1e-4)
  }
  assert.deepEqual(report.previewAtZero.samples,[48,1200])
  assert.deepEqual(report.movieSplit.samples,samples)
  assert.equal(report.paused.count+report.reverse.count,0)
  assert.ok(comparison.split<=tolerance)
  assert.ok(comparison.paths<=tolerance)
  assert.ok(comparison.pcm16Max<=1)
  await writeFile(join(out,'README.md'),[
    '# 双接触声音回归',
    '',
    '在 SkillStudio 目录执行 `node tests/audio-window.mjs`。也可以依次传入同目录的 hit.skillproject 完整路径和新的输出目录。',
    '',
    '采用 contrib/mixlab/cross.mjs 的受控输入。取工程首招，注入 1.001 秒与 1.025 秒两次主接触及首发的扩散接触。工程本身不含注入事件，事件清单与源码摘要见 audio-window.json。',
    '',
    'Edge '+browser.version()+' 使用 48 kHz 单声道 OfflineAudioContext。preview.wav 由 Sound.cue 在音频时钟 1 秒处触发，movie.wav 由录像使用的 playCues 按作品时间排程。均保留起始静音。只覆盖这两个函数，不包括设备延迟、主界面播放循环或视频封装。',
    '',
    '两条路径都在第 48048 和 49200 个采样点起音（从 0 计），相差 1152 个采样点，即 24 毫秒。用单次接触的波形对照确认第二声。扩散、免疫和地面事件未额外发声。',
    '',
    '两次独立渲染的最大浮点样本差为 '+comparison.paths+'，输出 WAV 的最大整数样本差为 '+comparison.pcm16Max+' 个量化级。'
  ].join('\n')+'\n')
  console.log(JSON.stringify({browser:evidence.browser,preview:report.preview.three,movie:report.movie.three,
    relativeMs:report.preview.three.gap*1000/rate,comparison,out},null,2))
}finally{await browser.close()}
