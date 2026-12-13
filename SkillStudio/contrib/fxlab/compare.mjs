// Evaluate the saved workbench renders. No new render or model request.
import {spawnSync} from 'node:child_process'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'

const root=resolve(process.env.USERPROFILE,'Documents/SkillStudioDev/contrib/fxlab')
const dir=join(root,process.argv[2]||'drawn')
const {review,edits,errors}=JSON.parse(await readFile(join(dir,'report.json'),'utf8'))
const saved=join(dir,'compare')
await mkdir(saved,{recursive:true})
assert.deepEqual(errors,[])
const movies={}
const summary={}
function run(args){
  const proc=spawnSync('ffmpeg',['-loglevel','error','-y','-threads','2',...args],{windowsHide:true,maxBuffer:32<<20})
  if(proc.status!==0)throw Error(proc.stderr.toString())
  return proc.stdout
}
function pair(first,second,name){
  assert.equal(review[first].fps,review[second].fps)
  const {fps}=review[first],end=Math.min(review[first].end,review[second].end)
  run(['-i',join(dir,first+'.mp4'),'-i',join(dir,second+'.mp4'),
    '-filter_complex','vstack=shortest=1','-threads','3','-c:v','libx264','-preset','veryfast','-crf','15',
    '-pix_fmt','yuv420p','-movflags','+faststart',join(saved,name+'.mp4')])
  movies[name]={fps,end,first,second}
}
pair('field-wide','field-small','range')
pair('field-small','field-short','wait')
pair('spin-fast','spin-larger','prop')
for(const key of ['field-wide','field-small','field-short']){
  const {rows}=review[key]
  const first=Object.keys(rows).find(k=>rows[k].contacts.length)
  const heights=rows[first].height.map((_,i)=>Math.max(...Object.values(rows).map(r=>r.height[i])))
  const s=edits[key].project.skills[0]
  summary[key]={zone:s.zone,radius:s.area,release:s.release,first:+first,targets:rows[first].contacts,
    heights,margins:edits[key].margins}
}
const before=review['spin-fast'].rows,after=review['spin-larger'].rows
const affected=Object.keys(before).filter(k=>Math.abs(before[k].length-after[k].length)>.0001).map(Number)
const {measured,project}=edits['spin-larger']
const frame=measured.f
const images=['spin-fast','spin-larger'].map(k=>join(dir,k+'-'+frame+'.jpg'))
const [width,height]=spawnSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=s=x:p=0',images[0]],{windowsHide:true}).stdout.toString().split('x').map(Number)
const [a,b]=images.map(k=>run(['-i',k,'-pix_fmt','rgb24','-f','rawvideo','pipe:1']))
assert.equal(a.length,width*height*3)
assert.equal(a.length,b.length)
let x0=width,y0=height,x1=0,y1=0,pixels=0,otherSide=0
for(let n=0;n<a.length;n+=3){
  const diff=Math.max(Math.abs(a[n]-b[n]),Math.abs(a[n+1]-b[n+1]),Math.abs(a[n+2]-b[n+2]))
  if(diff<24)continue
  const x=n/3%width,y=Math.floor(n/3/width)
  x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)
  pixels++
  if(x>=width/2)otherSide++
}
assert(pixels>0)
const {propScale,spin,area,release,duration}=project.skills[0]
summary.spin={propScale,spin,area,release,duration,measured,affected,frame,width,height,
  delta:{pixels,box:[x0,y0,x1,y1],otherSide}}
await writeFile(join(saved,'report.json'),JSON.stringify({summary,review:movies},null,2))
console.log(JSON.stringify(summary))
