// node tests/impact-reel.mjs [drive-ui 输出目录] [impact-ui 输出目录] [--edit]
// --guard-only 只预检第一组。默认比较旧稿和同工程新表现，--edit 改为对照追改后的表现。
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'

const args=process.argv.slice(2)
const [input,extra]=args.filter(a=>!a.startsWith('--'))
const base=join(homedir(),'Documents/SkillStudioDev')
const dest=resolve(input??join(base,'impact/drive-final'))
// --steps compares against the previously delivered recordings of the same projects.
const flow=args.includes('--flow')
const steps=flow||args.includes('--steps')
const old=join(base,flow?'step/take':steps?'impact/accept':'loadout/review')
const version=args.includes('--edit')?'edit':'default'
const cuts=[['guard','突进接上挑'],['shadow','穿身后回位'],['mix','穿身接上挑']]
if(args.includes('--guard-only'))cuts.length=1

function check(path,expected){
  const info=execFileSync('ffprobe',['-v','error','-threads','2','-count_frames','-show_streams','-of','json',path],{encoding:'utf8',windowsHide:true})
  const {streams}=JSON.parse(info)
  const video=streams.find(s=>s.codec_type==='video'),audio=streams.find(s=>s.codec_type==='audio')
  const frames=Number(video?.nb_read_frames)
  assert.ok(video&&audio&&frames>0&&+audio.nb_read_frames>0,path+' 缺少可解码的画面或声音')
  assert.equal(video.avg_frame_rate,'30/1',path)
  assert.ok(Math.abs(frames/30-video.duration)<.001&&Math.abs(frames/30-audio.duration)<1/30,path+' 音画长度不匹配')
  if(expected){
    assert.equal(frames,expected,path)
    assert.equal(video.codec_name,'h264')
    assert.equal(audio.codec_name,'aac')
    console.log(path,frames+' 帧',video.duration+' 秒',audio.duration+' 秒音频')
  }else{
    assert.equal(video.width,1536,path)
    assert.equal(video.height,838,path)
  }
  return frames
}

const font="drawtext=fontfile='C\\:/Windows/Fonts/msyh.ttc'"
function reel(output,scenes,compare){
  const inputs=[],filters=[],parts=[]
  let count=0,total=0
  function clip(path){
    inputs.push('-threads','2','-i',path)
    return count++
  }
  for(const [i,[name,title]] of scenes.entries()){
    const path=compare?join(dest,name+'-'+version+'-素排.mp4'):name
    const n=check(path),src=clip(path)
    const label=String(i+1).padStart(2,'0')+'    '+title
    if(compare){
      const ref=join(old,name+(steps?'-'+version:'')+'-素排.mp4')
      assert.equal(check(ref),n,title+' 旧稿与新稿帧数不同')
      // 两边裁掉同一段空场，标题在画面之外。旧稿的音轨不进入混音。
      const crop='crop=1216:712:196:52,setpts=PTS-STARTPTS'
      filters.push('['+clip(ref)+':v]'+crop+'[left'+i+']','['+src+':v]'+crop+'[right'+i+']')
      filters.push('[left'+i+'][right'+i+']hstack=inputs=2,pad=iw:ih+72:0:72:color=0x0c1723,'+
        'drawbox=x=1214:y=0:w=4:h=ih:color=0x0c1723:t=fill,'+
        font+":text='"+(steps?'上次交付':'原版')+"':fontsize=32:fontcolor=0xc6d1dd:x=36:y=19,"+
        font+":text='"+(flow?'新版 · 连续接步':steps?'新版 · 换步':version==='edit'?'新版 · 追改后':'新版')+"':fontsize=32:fontcolor=0x7de8ce:x=1252:y=19,"+
        font+":text='"+label+"':fontsize=29:fontcolor=white:x=w-tw-36:y=21[v"+i+']')
    }else{
      filters.push('['+src+':v]setpts=PTS-STARTPTS,'+font+":text='"+label+"':fontsize=27:fontcolor=white:x=44:y=37:box=1:boxborderw=13:boxcolor=0x0c1723@0.8[v"+i+']')
    }
    // 每帧 1,600 个采样点。去掉 AAC 尾部填充，防止拼接时音画逐段漂移。
    filters.push('['+src+':a]aresample=48000,apad,atrim=end_sample='+n*1600+',asetpts=PTS-STARTPTS[a'+i+']')
    parts.push('[v'+i+'][a'+i+']')
    total+=n
  }
  filters.push(parts.join('')+'concat=n='+scenes.length+':v=1:a=1[v][a]')
  const file=join(dest,output+'.mp4')
  execFileSync('ffmpeg',['-y','-v','error','-filter_complex_threads','2',...inputs,'-filter_complex',filters.join(';'),
    '-map','[v]','-map','[a]','-r','30','-threads:v','2','-c:v','libx264','-crf','15','-preset','veryfast','-pix_fmt','yuv420p',
    '-c:a','aac','-b:a','160k','-movflags','+faststart',file],{windowsHide:true,stdio:'inherit'})
  check(file,total)
}

reel(version==='edit'?'动作对照-追改':'动作对照',cuts,true)
const performances=cuts.map(([key,title])=>[join(dest,key+'-edit-演出.mp4'),title])
if(extra)performances.push([resolve(extra,'命中-演出.mp4'),'普攻接重击'])
reel('墨色连招',performances,false)
