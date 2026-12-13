import {readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {cameraFit,raster} from './raster.mjs'

if(!process.argv[2])throw Error('node generate.mjs <输出目录> [--video]')
const dir=resolve(process.argv[2])
const width=608,height=416
const get=async name=>JSON.parse(await readFile(join(dir,name+'.json'),'utf8'))
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const byName=name=>readFile(new URL(name,import.meta.url),'utf8')
const list=['original','edited','undo']
const takes=[]
const diagnostics=[]
for(const key of list){
  const {fps,frames,project}=await get(key)
  if(!Number.isFinite(fps)||fps<=0||!frames?.length||frames.some((f,i)=>f.tick!==i))throw Error('作品帧率或帧号无效')
  if(takes.length&&(fps!==takes[0].fps||frames.length!==takes[0].frames.length))throw Error('版本帧数或帧率不一致，无法同步')
  const digest=hash(frames)
  const source=project?.origin??''
  const take={fps,source,seat:project?.seatHeightM,digest}
  if(key==='undo'&&takes[0].digest===digest){
    takes.push({...take,sameAsOriginal:true})
    continue
  }
  take.frames=frames.map(({tick,actors,bodies,channels,events=[]})=>{
    const rendered=[]
    for(const b of bodies){
      const shape=b.shape??(b.halfExtents?{type:'box',size:b.halfExtents.map(x=>x*2)}:null)
      if(!['box','sphere'].includes(shape?.type)){
        if(!tick)diagnostics.push({key,unsupported:b.id})
        continue
      }
      const ground=shape.type==='box'&&shape.size[0]>5&&shape.size[2]>5&&
        Math.abs(b.position[1]+shape.size[1]/2)<1e-5&&(!b.rotation||Math.abs(b.rotation[3])===1)
      rendered.push({id:b.id,shape,ground,position:b.position,rotation:b.rotation})
    }
    const contacts=channels?.actors?.flatMap(a=>a.contacts.filter(c=>c.touching))??[]
    const cloth=channels?.cloth?.items??[]
    const fields=channels?.environment?.surfaces??[]
    const ball=rendered.filter(b=>b.shape.type==='sphere').map(b=>b.id)
    const ground=rendered.filter(b=>b.ground).map(b=>b.id)
    const touch=channels?.rigid?.contacts?.some(c=>[c.a,c.b].some(k=>ball.includes(k))&&
      ![c.a,c.b].some(k=>ground.includes(k)))
    const flags=[contacts.some(c=>c.kind==='seat'),contacts.some(c=>c.kind==='hand'),
      cloth.some(c=>c.metrics?.hits?.length),!!touch]
    const state=[...new Set(contacts.filter(c=>c.kind==='foot').map(c=>c.side))]
    const signal=kind=>Math.max(0,...fields.filter(f=>f.kind===kind).map(f=>f.peak*1000))
    return {tick,actors:actors.map(a=>({id:a.id,joints:a.joints})),bodies:rendered,
      cloth:cloth.map(({id,kind,vertices,triangles,radius})=>({id,kind,vertices,triangles,radius})),
      fields,flags,state,grass:signal('grass'),soil:signal('soil'),
      eventTypes:[...new Set(events.map(e=>e.type))],hits:cloth.flatMap(c=>c.metrics?.hits??[])}
  })
  takes.push(take)
}
const fit=cameraFit(takes.filter(t=>t.frames))
const data={takes,fit,width,height,diagnostics}
const payload=gzipSync(JSON.stringify(data),{level:3}).toString('base64')
const template=await byName('review.html')
const html=template.replace('/*RENDER*/',()=>raster.toString()).replace('/*DATA*/',payload)
await writeFile(join(dir,'review.html'),html)
console.log(JSON.stringify({dir,width,height,bytes:Buffer.byteLength(html),diagnostics,
  count:takes[0].frames.length,fps:takes[0].fps,matchedUndo:!!takes[2].sameAsOriginal}))
if(process.argv.includes('--video')){
  for(const [view,path] of [[0,'front.mp4'],[1,'reverse.mp4']]){
    const draw=raster(fit,width,height,view)
    const font="fontfile='C\\:/Windows/Fonts/msyh.ttc':fontsize=18:fontcolor=white"
    const label=(x,text)=>"drawtext="+font+":x="+x+":y=10:text='"+text+"'"
    const caption=(idx,title)=>title+(Number.isFinite(takes[idx].seat)?'    '+Math.round(takes[idx].seat*100)+' cm':'')
    const filter=['pad=iw:ih+40:0:40:0x101923',label(18,caption(0,'原版')),label(width+18,caption(1,'修改')),
      label(width*2-184,view?'反面机位':'正面机位'),label(width*2-94,'F %{n}')].join(',')
    const enc=spawn('ffmpeg',['-loglevel','error','-n','-f','rawvideo','-pixel_format','rgba',
      '-video_size',width*2+'x'+height,'-framerate',String(takes[0].fps),'-i','-','-vf',filter,
      '-threads','1','-preset','veryfast','-crf','16','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',
      join(dir,path)],{stdio:['pipe','ignore','inherit'],windowsHide:true})
    const done=once(enc,'close')
    const output=Buffer.alloc(width*height*8)
    for(let i=0;i<takes[0].frames.length;i++){
      for(let j=0;j<2;j++){
        const pixels=draw(takes[j].frames[i])
        for(let y=0;y<height;y++)output.set(pixels.subarray(y*width*4,(y+1)*width*4),(y*2+j)*width*4)
      }
      await new Promise((ok,no)=>enc.stdin.write(output,err=>err?no(err):ok()))
    }
    enc.stdin.end()
    if((await done)[0]!==0)throw Error('视频编码失败')
    console.log(path,takes[0].frames.length)
  }
}
