import {homedir as reviewHome} from 'node:os'
import {readFile} from 'node:fs/promises'
const output=reviewHome() + '/Documents/SkillStudioDev/contrib/avcheck/quality/'
export interface ReferenceConfig {
  grooves:{id:string;name:string;genre:string[];library:string;groove:string;aliases:string[]}[]
  studies:{id:string;tempo:number;chords:string[]}[]
}
export const config:ReferenceConfig=JSON.parse(await readFile(new URL('./references.json',import.meta.url),'utf8'))
export const catalog=config.grooves.flatMap(style=>config.studies.map(study=>({
  id:style.id+'-'+study.id,style:style.name,study:study.id,
  label:style.name+' · '+study.chords.length+' 小节',tempo:study.tempo,bars:study.chords.length})))
export async function referenceDoc(id:string){
  if(!catalog.some(c=>c.id===id))throw Error('参考样谱不存在')
  return JSON.parse(await readFile(output+id+'.listen.json','utf8'))
}
