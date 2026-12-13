import {execFileSync} from 'node:child_process'
import {out} from './build.mjs'
const title=(text,x,when='1')=>"drawtext=fontfile='C\\:/Windows/Fonts/msyh.ttc':fontcolor=white:fontsize=21:x="+x+":y=13:text='"+text+"':enable='"+when+"'"
function make(inputs,graph,output){
  execFileSync('ffmpeg',['-v','error','-y',...inputs.flatMap(n=>['-i',n+'.mp4']),
    '-filter_complex',graph,'-c:v','libx264','-threads','4','-crf','15','-preset','fast','-pix_fmt','yuv420p',
    '-movflags','+faststart',output+'.mp4'],{windowsHide:true,cwd:out})
}
const bar='pad=iw:ih+54:0:54:color=0x142435'
make(['before','after'],'[0:v][1:v]hstack,'+bar+','+title('原版   /   固定全身',24)+','+title('精修   /   固定全身',792),'compare')
const segments=[0,1,2,3].map(i=>{
  const cut=(n,k)=>'[s'+n+']trim=start_frame='+n*75+':end_frame='+(n+1)*75+',setpts=PTS-STARTPTS['+k+i+'];'
  return cut(2*i,'l')+cut(2*i+1,'r')+'[l'+i+'][r'+i+']hstack[p'+i+'];'
}).join('')
const labels=['素排','单层特效','双层同时','换位落空'].map((label,i)=>title(label,710,'between(n,'+75*i+','+(75*i+74)+')')).join(',')
make(['timing'],'[0:v]split=8[s0][s1][s2][s3][s4][s5][s6][s7];'+segments+'[p0][p1][p2][p3]concat=n=4:v=1:a=0,'+bar+','+
  title('轻盈流动   /   0.65 倍',24)+','+title('沉稳蓄势   /   1.40 倍',1305)+','+labels,'phrasing')
