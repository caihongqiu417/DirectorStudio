import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'

const digest=buf=>createHash('sha256').update(buf).digest('hex')
export async function film({page,context,stats,file,sources,open,click,ready,persist}){
  const movies=stats.movies=[]
  const titles=[
    ['穿过挡板和挂布','走位 X 减少 68 厘米'],
    ['箱子在积水边','保持走位，把箱子挪到干地'],
    ['箱子在干地','保持走位，把箱子挪回积水边']
  ]
  for(let i=0;i<3;i++){
    const test=stats.tests[i],input=file(i+'-before.take.json')
    assert(test.passed)
    assert.equal(digest(await readFile(input)),test.exports.before.sha)
    assert.equal(digest(await readFile(file(i+'-after.take.json'))),test.exports.after.sha)
    await open(input,sources[i])
    await page.locator('#choice').selectOption({label:test.action})
    for(const [axis,value] of test.cm.entries()){
      const control=page.locator('#v'+axis)
      if(await control.isEnabled())await control.fill(String(value))
    }
    await click('preview')
    await ready('approve')
    assert.equal(await page.locator('#summary').textContent(),test.preview)
    for(const [view,key] of ['front','reverse'].entries()){
      const name=i+'-'+key+'.mp4'
      const dest=file(name)
      await page.locator('[data-view="'+view+'"]').click()
      const encoder=spawn('ffmpeg',['-hide_banner','-loglevel','error','-n','-threads','1',
        '-f','image2pipe','-c:v','png','-framerate',String(test.fps),'-i','-',
        '-an','-threads','1','-filter_threads','1','-vf',
        'scale=in_range=full:out_range=limited:out_color_matrix=bt709,format=yuv420p',
        '-color_range','tv','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709',
        '-c:v','libx264','-preset','veryfast','-crf','16','-movflags','+faststart',dest],
        {stdio:['pipe','ignore','inherit'],windowsHide:true})
      const done=once(encoder,'close')
      try{
        for(let t=0;t<test.frames;t++){
          const bytes=await page.evaluate(({t,fps,view,names})=>{
            const $=id=>document.getElementById(id)
            $('scrub').value=t
            $('scrub').dispatchEvent(new Event('input'))
            if(!$('clock').textContent.startsWith('F '+t+' /'))throw Error('画布未定位')
            const w=$('a').width,h=$('a').height
            const film=document.createElement('canvas')
            film.width=w*2
            film.height=h+106
            const c=film.getContext('2d')
            c.textBaseline='middle'
            c.fillStyle='#111c25';c.fillRect(0,0,w*2,h+106)
            c.font='bold 18px Microsoft YaHei'
            c.fillStyle='#e0eaf5'
            c.fillText('山路来信   /   '+(view?'反面':'正面')+'   /   骨架与碰撞试拍',16,22)
            c.font='16px Consolas'
            c.fillText('F '+String(t).padStart(3,'0')+'   '+fps+' fps   1x',w*2-205,22)
            for(const [j,k] of ['a','b'].entries()){
              c.drawImage($(k),j*w,43)
              c.font='bold 17px Microsoft YaHei'
              c.fillStyle=j?'#8adfc8':'#ffc67d'
              c.fillText((j?'试拍   ':'原版   ')+names[j],j*w+16,h+61,w-32)
              c.font='15px Microsoft YaHei'
              c.fillStyle='#d1dfeb'
              c.fillText($(j?'stateB':'stateA').textContent,j*w+16,h+88,w-32)
            }
            c.fillStyle='#465f74';c.fillRect(w-1,43,2,h)
            return film.toDataURL('image/png').split(',')[1]
          },{t,fps:test.fps,view,names:titles[i]})
          await new Promise((ok,no)=>encoder.stdin.write(Buffer.from(bytes,'base64'),e=>e?no(e):ok()))
        }
      }finally{encoder.stdin.end()}
      assert.equal((await done)[0],0)
      const [video]=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0',
        '-show_entries','stream=nb_frames,duration,width,height,avg_frame_rate,color_space,color_range',
        '-of','json',dest],{encoding:'utf8',windowsHide:true})).streams
      assert.equal(+video.nb_frames,test.frames)
      assert.equal(video.avg_frame_rate,test.fps+'/1')
      assert.equal(video.color_space,'bt709')
      assert.equal(video.color_range,'tv')
      const info={name,video,sha:digest(await readFile(dest))}
      movies.push(info)
      await persist()
      console.log('recorded',name)
    }
    await click('approve')
    const event=page.waitForEvent('download')
    await click('save')
    const item=await event,parts=[]
    for await(const part of await item.createReadStream())parts.push(part)
    assert.equal(digest(Buffer.concat(parts)),test.exports.after.sha)
    await item.delete()
  }
  const watch=await context.newPage()
  for(const m of movies){
    await watch.goto(pathToFileURL(file(m.name)).href)
    m.played=await watch.evaluate(async()=>{
      const v=document.querySelector('video')
      if(!v)throw Error('没有找到视频')
      v.pause()
      v.muted=true
      v.currentTime=0
      v.playbackRate=1
      const start=performance.now()
      const ended=new Promise((ok,no)=>{
        v.onended=ok
        v.onerror=()=>no(Error('无法解码'))
        setTimeout(()=>no(Error('未完整播放')),30000)
      })
      await v.play()
      await ended
      const q=v.getVideoPlaybackQuality()
      return {rate:v.playbackRate,ended:v.ended,duration:v.duration,
        frames:q.totalVideoFrames,dropped:q.droppedVideoFrames,seconds:(performance.now()-start)/1000}
    })
    assert(m.played.ended&&m.played.rate===1)
    assert(Math.abs(m.played.duration-Number(m.video.duration))<.01)
    console.log('watched',m.name,m.played.frames,m.played.dropped)
    await persist()
  }
  await watch.close()
}
