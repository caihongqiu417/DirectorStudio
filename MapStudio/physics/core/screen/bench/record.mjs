// node record.mjs <studio/ensemble.html> <new directory> [--verify-only|--encode]
import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {capture} from './capture.mjs'

const [source,output,mode]=process.argv.slice(2)
if(!source||!output||mode&&!['--verify-only','--encode'].includes(mode))throw Error('node record.mjs <工作台> <专属目录> [--verify-only|--encode]')
const input=resolve(source),dir=resolve(output)
await mkdir(join(dir,'tmp'),{recursive:true})
process.env.TEMP=process.env.TMP=join(dir,'tmp')
process.env.MAP_DIST=join(dir,'dist')
const exe=process.env.ZAOJING_BROWSER||['C:/Program Files/Google/Chrome/Application/chrome.exe',
 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)
const args=['--disable-gpu','--disable-webgl','--disable-accelerated-video-decode','--disable-background-networking','--no-first-run','--single-process']
const browser=await chromium.launch({headless:true,executablePath:exe,args})
const result={args,browser:browser.version(),offline:true,errors:[],network:[]}
const movie=join(dir,'bench-front.mp4')
try{
  const page=await browser.newPage({viewport:{width:1480,height:940},deviceScaleFactor:1,offline:true})
  page.setDefaultTimeout(180000)
  page.on('pageerror',e=>result.errors.push(e.message))
  page.on('request',r=>{if(/^https?:/.test(r.url()))result.network.push(r.url())})
  await page.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort())
  if(!mode){
    if(existsSync(movie))throw Error('请选择新的片段目录')
    await capture(page,input,dir)
  }
  const original=JSON.parse(await readFile(join(dir,'source.json'),'utf8'))
  if(mode!=='--verify-only'){
    await page.goto('about:blank')
    execFileSync('ffmpeg',['-v','error','-n','-threads','1','-filter_threads','1','-framerate',String(original.fps),
      '-i',join(dir,'frames/%04d.png'),'-frames:v',String(original.frames),'-an',
      '-vf','scale=in_range=full:out_range=limited:out_color_matrix=bt709,format=yuv420p,'+
        'setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
      '-color_range','tv','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709',
      '-c:v','libx264','-threads','1','-preset','veryfast','-crf','15','-movflags','+faststart',movie],{windowsHide:true})
  }
  const {check}=await import('./verify.mjs')
  await check(page,dir,movie,result,original)
}finally{
  await browser.close()
  await writeFile(join(dir,'playback.json'),JSON.stringify(result,null,2))
}
