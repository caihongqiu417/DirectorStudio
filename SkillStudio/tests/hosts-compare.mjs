import {openSync,closeSync,readSync,statSync,readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {strict as assert} from 'node:assert'

const [root,...which]=process.argv.slice(2)
const hosts=which.length?which:['web','unity','unreal']
const run=args=>{
  const r=spawnSync('ffmpeg',['-v','error','-n',...args],{windowsHide:true,stdio:'inherit'})
  if(r.status!==0)throw Error('Video encoder failed')
}
for(const name of readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name)){
  const dir=join(root,name)
  const meta=JSON.parse(readFileSync(join(dir,'geometry.json'),'utf8'))
  const {width,height,frames,fps}=meta, n=width*height*3
  const files=hosts.map(h=>join(dir,h+'.rgb'))
  const inputs=files.map(file=>['-f','rawvideo','-pix_fmt','rgb24','-video_size',width+'x'+height,'-framerate',String(fps),'-i',file])
  for(const file of files)assert.equal(statSync(file).size,n*frames)
  const handles=files.map(file=>openSync(file,'r')),buf=hosts.map(()=>Buffer.alloc(n))
  const pairs=hosts.flatMap((a,i)=>hosts.slice(i+1).map((b,k)=>({label:a+' / '+b,i,j:i+1+k,
    overlap:0,union:0,abs:0,perFrame:[]})))
  for(let frame=0;frame<frames;frame++){
    for(let i=0;i<hosts.length;i++)assert.equal(readSync(handles[i],buf[i],0,n,null),n)
    for(const p of pairs){
      const a=buf[p.i],b=buf[p.j]
      let both=0,any=0,diff=0
      for(let k=0;k<n;k+=3){
        const x=Math.max(a[k],a[k+1],a[k+2])>24,y=Math.max(b[k],b[k+1],b[k+2])>24
        if(!x&&!y)continue
        if(x&&y)both++
        any++
        diff+=Math.abs(a[k]-b[k])+Math.abs(a[k+1]-b[k+1])+Math.abs(a[k+2]-b[k+2])
      }
      p.perFrame.push({frame,both,any,meanChannelError:any?diff/(3*any):0})
      p.overlap+=both;p.union+=any;p.abs+=diff
    }
  }
  handles.forEach(h=>closeSync(h))
  for(const p of pairs){
    assert.ok(p.union>0)
    p.iou=p.overlap/p.union
    p.channelError=p.abs/(3*p.union)
    console.log(name,p.label,'mask IoU',p.iou.toFixed(4),'MAE',p.channelError.toFixed(2))
  }
  writeFileSync(join(dir,'comparison.json'),JSON.stringify(pairs,null,2))
  for(const p of pairs)assert.ok(p.overlap>0,
    name+' '+p.label+' have no common visible pixel. Inspect the raw captures before accepting this run.')
  const encoder=['-c:v','libx264','-threads','4','-crf','15','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart']
  for(let i=0;i<hosts.length;i++)run([...inputs[i],...encoder,join(dir,hosts[i]+'.mp4')])
  const labels=['WebGL','Unity','Unreal']
  const font=process.platform==='win32'?"fontfile='C\\:/Windows/Fonts/arial.ttf'":"font=Arial"
  const filters=hosts.map((host,i)=>'['+i+':v]drawtext='+font+':text='+labels[['web','unity','unreal'].indexOf(host)]+
    ':fontsize=20:fontcolor=0xc7d8ec:x=28:y=24[v'+i+']').join(';')+';'+
    hosts.map((_,i)=>'[v'+i+']').join('')+'vstack=inputs='+hosts.length+'[out]'
  run([...inputs.flat(),'-filter_complex',filters,'-map','[out]',...encoder,join(dir,'comparison.mp4')])
}
