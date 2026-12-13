import templates from './references.json'
import {cells,distanceMap} from './sketch-features.js'
import type {XY} from './drawing.js'

const gallery=Object.entries(templates).map(([label,examples])=>({label,examples:examples.map(c=>({cells:c,map:distanceMap(c)}))}))
function average(indices:number[],map:Float32Array){
  return indices.reduce((total,i)=>total+map[i],0)/indices.length
}
export function matchPaper(points:readonly XY[]){
  const base=cells(points)
  if(base.length<8)return {label:'unknown',score:Infinity,margin:0}
  const views=[0,15,240,255].map(m=>{const c=base.map(i=>i^m);return {c,map:distanceMap(c)}})
  const scores=gallery.map(({label,examples})=>{
    const best=examples.map(ex=>Math.min(...views.map(v=>(average(v.c,ex.map)+average(ex.cells,v.map))*.5))).sort((a,b)=>a-b)
    return {label,score:(best[0]*2+best[1])/3}
  }).sort((a,b)=>a.score-b.score)
  const {label,score}=scores[0],margin=scores[1].score-score
  return {label:score<.78&&margin>.11?label:'unknown',score,margin}
}
