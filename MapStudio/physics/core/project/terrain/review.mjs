import {mkdir,mkdtemp,readFile,readdir,writeFile} from 'node:fs/promises'
import {dirname,join,resolve} from 'node:path'
import {zipSync} from 'fflate'
import {readPack,sha} from '../pack.mjs'
import {check} from './geometry.mjs'

const notes=[
  ['改走位','把演员横移 68 厘米。看原版挡板转开，手拨到挂布后，布面逐步回落。换位后挡板保持原位。',[13,26,35,69]],
  ['把箱子移到干地','保持演员走位，把箱子往前移 1.9 米并调整高度。对照腿靠近箱子、迈过箱子和入水。',[8,25,43,69]],
  ['把箱子移回水边','反向移箱。原版和确认版都按相同的帧号和速度重放。',[10,26,70,81]],
  ['同鞋复核','保持同一双鞋与全身动作，切换腿脚碰撞设置和求解频率。脚始终离箱子至少 69 厘米，这次没有推箱。',[18,26,43,73]],
  ['侧移避让','横移 8 厘米后，箱子水平位移从 607 降至 36 毫米。第 69 帧右膝附近仍穿入约 2.4 毫米。请对照第 81 帧的推箱力度。',[69,73,81,85]]
]
const root=resolve(process.argv[2]),home=join(root,'project/terrain')
const dir=await mkdtemp(join(home,'review-'))
console.log(dir)
const files={},shots=[]
const json=async path=>JSON.parse(await readFile(path))
for(const path of process.argv.slice(3)){
  const movie=resolve(home,path)
  const source=dirname(movie)
  check(dirname(source)===home,'请选择独立试拍目录')
  const run=await json(join(source,'run.json'))
  const manifest=await json(join(home,run.build,'report.json'))
  for(const name of (await readdir(movie)).filter(n=>/^[0-9]+\.mp4$/.test(n))){
    const id=name.split('.')[0]
    check(!files[name]&&notes[id],'重复或未知版本')
    const [title,summary,marks]=notes[id]
    const info=await json(join(movie,id+'.json'))
    files[name]=await readFile(join(movie,name))
    check(await sha(files[name])===info.hash,'对照片段损坏')
    for(const v of ['before','after']){
      const label=id+'-'+v
      const proof=manifest.find(p=>p.label===label)
      const file=proof.file??'grade/portui/run-BkltDR/'+label+'.take.json'
      check(/^grade\/[a-z0-9_/-]+\.take\.json$/i.test(file),'试拍输入路径无效')
      const input=await readFile(join(root,file))
      check(await sha(input)===proof.digest,'试拍内容已变更')
      const result=run.reports.find(r=>r.label===label)
      const pack=await readFile(join(source,label+'.directorpack'))
      const {signature,doc}=await readPack(pack)
      check(signature===result.saved&&result.undo&&result.redo&&result.reopened&&result.invalidated&&result.restored&&
        result.returnMM===0&&doc.duration===result.frames&&result.frames===result.backwards&&
        doc.fps+'/1'===info.stats.avg_frame_rate&&Number(info.stats.nb_read_frames)===doc.duration,'缺少重开复核')
      files[label+'.directorpack']=pack
      files[label+'.take.json']=input
      if(v==='before')shots.push({id,title,summary,marks,frames:doc.duration,fps:doc.fps})
    }
  }
}
check(shots.length>0,'没有可用片段')
const html=await readFile(new URL('./review.html',import.meta.url),'utf8')
files['index.html']=Buffer.from(html.replace('/*DATA*/',JSON.stringify(shots)))
const list=[]
for(const [name,b] of Object.entries(files))list.push(await sha(b)+'  '+name)
files['SHA256SUMS.txt']=Buffer.from(list.join('\n')+'\n')
await mkdir(join(dir,'review'))
for(const [name,b] of Object.entries(files))await writeFile(join(dir,'review',name),b,{flag:'wx'})
await writeFile(join(dir,'review.zip'),zipSync({review:files},{level:4}),{flag:'wx'})
console.log(shots.length,list.length)
