// node tests/footwork-reel.mjs 访问已启动的工作台。可设 SKILL_PORT、STUDY。
// --join 只重排同一次录制的三份成片，不开启浏览器。
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright-core'

const out=resolve(process.env.STUDY||join(homedir(),'Documents/SkillStudioDev/step/footage'))
await mkdir(out,{recursive:true})
process.env.TEMP=process.env.TMP=out
const url='http://127.0.0.1:'+(process.env.SKILL_PORT||48938)+'/?graph&review'
const cuts=[['stay','原地'],['left','左脚迈出'],['right','右脚迈出']]
const read=async file=>JSON.parse(await readFile(join(out,file),'utf8'))
const report={url,shots:{},review:{},errors:[],camera:'wide',fps:30}
const saveReport=()=>writeFile(join(out,'report.json'),JSON.stringify(report,null,2))
async function shoot(){
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--ignore-gpu-blocklist']})
  const page=await browser.newPage({viewport:{width:1536,height:966},acceptDownloads:true})
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('dialog',async d=>{
    if(d.type()==='confirm'&&d.message().includes('替换当前工程'))return d.accept()
    report.errors.push(d.message())
    await d.dismiss()
  })
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  async function ready(n){
    await page.waitForFunction(n=>{
      const v=window.review?.state()
      return v?.ready&&v.data.project.skills.length===n||document.querySelector('[role=alert]')
    },n,{timeout:60000})
    const alert=page.getByRole('alert')
    if(await alert.isVisible())throw Error(await alert.innerText())
    if(await button('暂停').isVisible())await click('暂停')
    return page.evaluate(()=>JSON.parse(JSON.stringify(window.review.state().data.project)))
  }
  async function download(action,file){
    const [item]=await Promise.all([page.waitForEvent('download',{timeout:180000}),click(action)])
    assert.ok(item.suggestedFilename().endsWith(file.slice(file.lastIndexOf('.'))))
    await item.saveAs(join(out,file))
    await item.delete()
  }
  async function reopen(file,p){
    await click('新建空工程')
    await ready(0)
    await page.locator('header input[type=file]').setInputFiles(join(out,file))
    assert.deepEqual(await ready(3),p)
  }
  async function choose(i,mode,p){
    await click('展开第'+(i+1)+'段蓝图')
    await click('步法节点')
    const parts=page.locator('[data-skill-parts]')
    assert.equal(await parts.getAttribute('data-skill-parts'),p.skills[i].id)
    await parts.getByLabel('步法',{exact:true}).selectOption(mode)
    const next=structuredClone(p)
    next.skills[i].expression={amplitude:1,weight:1,shade:'light',step:mode}
    assert.deepEqual(await ready(3),next)
    await click('返回整套')
    return next
  }
  try{
    await page.goto(url)
    await ready(0)
    await click('普攻 → 重击 → 普攻')
    const p=await ready(3)
    assert.deepEqual(p.skills.map(s=>s.melee.kind),['basic','heavy','basic'])
    assert.equal(p.fps,30)
    await click('采用')
    // 固定第三段，确保第二段换脚不会改变后继的自动选脚。
    const baseline=await choose(1,'stay',await choose(2,'right',p))
    for(const [mode,name] of cuts){
      if(mode!=='stay')await reopen('原地.skillproject',baseline)
      const current=mode==='stay'?baseline:await choose(1,mode,baseline)
      await click('采用')
      await download('保存',name+'.skillproject')
      assert.deepEqual(await read(name+'.skillproject'),current)
      await reopen(name+'.skillproject',current)
      await click('AI 与精修')
      await click('全身')
      if(await button('显示特效').getAttribute('aria-pressed')==='true')await click('显示特效')
      await page.waitForFunction(id=>{
        const d=window.review.state().data
        return d.skill.id===id&&d.camera==='wide'&&!d.showFx
      },current.skills[0].id)
      await page.waitForTimeout(380)
      const at=i=>page.evaluate(i=>window.review.combat(i),i)
      const {casts}=await at(0)
      assert.deepEqual(casts.map(c=>c.id),p.skills.map(s=>s.id))
      const hits=casts.map(c=>{
        const hit=c.contacts.find(h=>h.target>0&&!h.immune&&!h.secondary)
        return {target:hit.target,time:c.start+hit.time,frame:Math.ceil((c.start+hit.time)*30-1e-8)}
      })
      if(report.hits)assert.deepEqual(hits,report.hits)
      else report.hits=hits
      const samples=[]
      for(const {frame} of hits){
        const {ankleL,ankleR,hip}=await at(frame)
        samples.push({frame,ankleL,ankleR,hip})
      }
      // 重新载入骨架的矩阵舍入会产生微小差异。首尾两招的踝、髋位置容差 0.01 毫米。
      if(mode!=='stay')for(const i of [0,2])for(const key of ['ankleL','ankleR','hip']){
        const a=samples[i][key],b=report.shots.stay[i][key]
        assert.ok(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<1e-5,key+' 第 '+(i+1)+' 招位置改变')
      }
      report.shots[mode]=samples
      await download('录像',name+'.mp4')
      console.log(name,hits.map(h=>h.frame))
      await saveReport()
      await click('技能蓝图')
    }
    assert.deepEqual(report.errors,[])
  }catch(e){
    report.failure=e.stack
    await page.screenshot({path:join(out,'failure.jpg')}).catch(()=>{})
    await saveReport()
    throw e
  }finally{await browser.close()}
}

function probe(name){
  const file=name+'.mp4'
  const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-of','json',join(out,file)],{encoding:'utf8',windowsHide:true}))
  const v=streams.find(s=>s.codec_type==='video'),a=streams.find(s=>s.codec_type==='audio')
  assert.ok(v&&a&&+a.nb_read_frames>0)
  assert.equal(v.avg_frame_rate,'30/1')
  assert.ok(Math.abs(+v.duration- +a.duration)<1/30)
  const frames=+v.nb_read_frames
  report.review[name]={file,width:v.width,height:v.height,fps:30,end:frames-1,duration:+v.duration}
  return frames
}
function combine(){
  const inputs=[],filters=[]
  let frames
  const font="drawtext=fontfile='C\\:/Windows/Fonts/msyh.ttc'"
  for(const [i,[,name]] of cuts.entries()){
    const n=probe(name)
    frames??=n
    assert.equal(n,frames)
    assert.equal(report.review[name].width,1536)
    assert.equal(report.review[name].height,838)
    inputs.push('-threads','2','-i',join(out,name+'.mp4'))
    filters.push('['+i+':v]setpts=PTS-STARTPTS,split=2[body'+i+'][foot'+i+']')
    filters.push('[body'+i+']crop=640:608:540:112[b'+i+']')
    filters.push('[foot'+i+']crop=360:342:610:252,scale=640:608:flags=lanczos[f'+i+']')
  }
  // 两次原速播放对齐同一帧，第二遍只裁近，避免单独变速和重复叠音。
  const tags=cuts.map(([,name],i)=>font+":text='"+name+"':fontsize=34:x="+(i*640+320)+"-tw/2:y=25:fontcolor="+(i?'0x99f3db':'white')).join(',')
  const dividers=[638,1278].map(x=>'drawbox=x='+x+':y=82:w=4:h=608:color=0x0c1926:t=fill').join(',')
  for(const [i,title] of ['普攻接重击再接普攻    ·    只换中间这一步','同一段原速重放    ·    看落脚和收步'].entries()){
    const p=i?'f':'b'
    filters.push('['+p+'0]['+p+'1]['+p+'2]hstack=inputs=3,pad=iw:ih+156:0:82:color=0x0c1926,'+tags+','+dividers+','+
      font+":text='"+title+"':fontsize=29:fontcolor=0xc3d6e9:x=(w-tw)/2:y=h-53[v"+i+']')
  }
  filters.push('[0:a]aresample=48000,apad,atrim=end_sample='+frames*1600+',asetpts=PTS-STARTPTS,asplit=2[a0][a1]')
  filters.push('[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]')
  const file='三种步法'
  execFileSync('ffmpeg',['-v','error','-y','-filter_complex_threads','2',...inputs,'-filter_complex',filters.join(';'),
    '-map','[v]','-map','[a]','-r','30','-threads:v','2','-c:v','libx264','-crf','15','-preset','veryfast','-pix_fmt','yuv420p',
    '-c:a','aac','-b:a','160k','-movflags','+faststart',join(out,file+'.mp4')],{windowsHide:true,stdio:'inherit'})
  assert.equal(probe(file),2*frames)
  report.passed=true
  console.log(out,report.review[file])
}

if(process.argv.includes('--join'))Object.assign(report,await read('report.json'))
else await shoot()
combine()
await saveReport()
