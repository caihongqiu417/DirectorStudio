import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {writeFileSync} from 'node:fs'

const dir=join(homedir(),'Documents/SkillStudioDev/contrib/stageart/review')
// Fixed regions on 960x540 viewport JPEGs. Statistics describe display
// luma (8-bit), not linear luminance or measured photometric exposure.
function region(rgb,x,y,w,h){
  const values=[]
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
    const k=(j*960+i)*3
    values.push(.2126*rgb[k]+.7152*rgb[k+1]+.0722*rgb[k+2])
  }
  values.sort((a,b)=>a-b)
  const at=f=>+values[Math.floor(f*values.length)].toFixed(1)
  return {p05:at(.05),median:at(.5),p95:at(.95),p99:at(.99),above230:values.filter(v=>v>230).length}
}
function stats(image,areas){
  const bytes=execFileSync('ffmpeg',['-loglevel','error','-i',join(dir,image+'.jpg'),'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:2e6,windowsHide:true})
  if(bytes.length!==960*540*3)throw Error(image+' must be 960x540')
  return Object.fromEntries(Object.entries(areas).map(([k,area])=>[k,region(bytes,...area)]))
}
const home={head:[211,171,17,21],torso:[209,197,17,27],inlay:[394,281,169,79],full:[0,0,960,540]}
const flying={arc:[278,104,241,94],canopy:[605,0,355,116],full:[0,0,960,540]}
const output={}
for(const id of ['old-wide-0','wide-0'])output[id]=stats(id,home)
for(const id of ['bloom-old-fx-37','bloom-fx-37','bloom-layers-61'])output[id]=stats(id,flying)
console.log(output)
writeFileSync(join(dir,'values.json'),JSON.stringify({home,flying,output},null,2))
