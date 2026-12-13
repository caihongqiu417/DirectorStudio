import {readFileSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {cells,sampleLines} from './sketch-features.js'
export interface Doodle {id:string;label:string;strokes:[number[],number[]][]}
const path=join(homedir(),'Documents/SkillStudioDev/contrib/intent/quickdraw.json')
const input:Doodle[]=JSON.parse(readFileSync(path,'utf8'))
const grouped:Record<string,number[][]>={}
for(const row of input){
  const group=grouped[row.label]??=[]
  if(group.length===48)continue
  group.push(cells(sampleLines(row.strokes.map(([xs,ys])=>xs.map((x,i)=>({x,y:ys[i]}))))))
}
writeFileSync(new URL('references.json',import.meta.url),JSON.stringify(grouped)+'\n')
