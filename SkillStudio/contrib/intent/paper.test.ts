import {readFileSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {matchPaper} from './paper.js'
import {sampleLines} from './sketch-features.js'
import type {Doodle} from './prepare-references.js'
const out=join(homedir(),'Documents/SkillStudioDev/contrib/intent')
const all:Doodle[]=JSON.parse(readFileSync(join(out,'quickdraw.json'),'utf8'))
const stats:Record<string,{total:number;correctAction:number;unresolved:number;wrongAction:number}>={}
const rows=[]
for(const label of new Set(all.map(row=>row.label))){
  const counts=stats[label]={total:0,correctAction:0,unresolved:0,wrongAction:0}
  for(const r of all.filter(r=>r.label===label).slice(64,96)){
    const prediction=matchPaper(sampleLines(r.strokes.map(([xs,ys])=>xs.map((x,i)=>({x,y:ys[i]})))))
    const applied=['sword','circle'].includes(prediction.label)
    counts.total++
    if(!applied)counts.unresolved++
    else if(prediction.label===label)counts.correctAction++
    else counts.wrongAction++
    rows.push({id:r.id,label,output:prediction.label})
  }
}
writeFileSync(join(out,'paper-evaluation.json'),JSON.stringify({stats,rows},null,2))
console.log(stats)
