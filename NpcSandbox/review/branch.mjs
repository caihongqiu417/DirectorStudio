// Compare two saved edits without changing the speed or cutting out recovery.
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const root=process.env.NPC_OUT||'review/tmp/arc'
const dest=process.env.NPC_REELS||root
const read=name=>JSON.parse(readFileSync(join(root,name+'.npc.json')))
const take=read('eclipse'),other=read('eclipse-miss')
assert.equal(take.frames,other.frames)
assert.ok(take.cues.every((c,i)=>c.pcm===other.cues[i].pcm&&c.frame===other.cues[i].frame))
assert.equal(other.cues[11].director.warded,true)
const font=(process.env.NPC_FONT||'C:/Windows/Fonts/msyh.ttc').replaceAll('\\','/').replace(':','\\:')
for(const view of ['auto','wide']){
  const file=prefix=>join(root,'Branch',prefix+'-'+view+'.mp4')
  if(!process.argv.includes('--existing')){
    for(const prefix of ['eclipse','eclipse-miss'])execFileSync(process.execPath,['review/run.mjs',join(root,prefix+'.npc.json'),view],
      {stdio:'inherit',env:{...process.env,NPC_FROM:String(take.cues[9].frame),NPC_OUT:join(root,'Branch'),NPC_WIDTH:'960'}})
  }
  const label=(x,tone,title)=>"drawtext=fontfile='"+font+"':text='"+title+"':x="+x+"-tw/2:y=16:fontsize=26:fontcolor="+tone
  const vf='[0:v][1:v]hstack=inputs=2,pad=1920:612:0:64:0x0b111d,'+
    label(480,'0x8ae5ff','第十镜命中    灵线断裂    赤甲跪地')+','+
    label(1440,'0xffcc83','第十镜落空    灵线仍在    金身挡下后招')+'[v];'+
    '[0:a]pan=mono|c0=c0[l];[1:a]pan=mono|c0=c0[r];[l][r]join=inputs=2:channel_layout=stereo[a]'
  execFileSync('ffmpeg',['-v','error','-y','-i',file('eclipse'),'-i',file('eclipse-miss'),'-filter_complex',vf,
    '-map','[v]','-map','[a]','-c:v','libx264','-preset','veryfast','-threads','4','-crf','16','-pix_fmt','yuv420p',
    '-c:a','aac','-b:a','160k','-movflags','+faststart',join(dest,'eclipse-branch'+(view==='wide'?'-wide':'')+'.mp4')],{stdio:'inherit'})
}
