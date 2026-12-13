/** Replay each authored lane, with no shortest-path shortcuts between shared ends. */
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {strFromU8,unzipSync} from 'fflate'
import {compile,doorPoint,readWorld,replayWalk} from '../dist/sdk/index.js'
import {reports} from './driver.mjs'
const summary=[]

// Keep walkability separate from road quality. A successful pedestrian test
// can hide a very uneven roadbed. Measure in metres, excluding the kerbs,
// and record the worst station for a repeatable view from either direction.
function grades({ground},road,points){
  const spans=points.length-1,pitch=road.curve.length/spans
  const slope=[],bank=[]
  for(let i=0;i<=spans;i++){
    const t=i/spans
    const across=ground.roadHeight(road,t,road.width/2)-ground.roadHeight(road,t,-road.width/2)
    bank.push({percent:Math.abs(across/road.width)*100,station:i*pitch})
    if(i)slope.push({percent:Math.abs(points[i][1]-points[i-1][1])/pitch*100,station:(i-.5)*pitch})
  }
  function rank(rows){
    rows.sort((a,b)=>a.percent-b.percent)
    return {p95:rows[Math.ceil(rows.length*.95)-1].percent,maximum:rows.at(-1)}
  }
  return {units:'station m, absolute grade %, road surface only',pitch,longitudinal:rank(slope),cross:rank(bank)}
}
for(const batch of process.argv.slice(2)){
  const results=JSON.parse(await readFile(join(reports,batch,'report.json'),'utf8'))
  for(const {id,checks} of results){
    if(!checks.reopened)continue
    const folder=join(reports,batch,id)
    const file=unzipSync(await readFile(join(folder,'reopened.zaojing')))
    const site=compile(readWorld(JSON.parse(strFromU8(file['world.json']))))
    const roads=[]
    const doors=site.objects.flatMap(n=>{
      if(n.body.kind!=='building'||n.body.entry==='closed')return []
      return (n.body.entry==='through'?['front','back']:['front']).map(side=>({id:n.id,side,at:doorPoint(n,side)}))
    })
    for(const deck of site.ground.decks){
      if(deck.node.body.use!=='road')continue
      const {curve,node}=deck
      const steps=Math.ceil(curve.length/.125)
      const points=Array.from({length:steps+1},(_,i)=>{
        const t=i/steps,[x,z]=curve.at(t).point
        return [x,site.ground.roadHeight(deck,t),z]
      })
      const modes=points=>replayWalk(site,{segments:[],points},{radius:.28,height:1.75,step:.48,drop:1.15,wade:0})
      const forward=modes(points),backward=modes([...points].reverse())
      const maxError=Math.max(forward.maxError,backward.maxError)
      // Tracking a centre exactly is insufficient if the feet straddle the map edge.
      const margin=points.reduce((d,[x,,z])=>Math.min(d,site.world.terrain.span/2-Math.max(Math.abs(x),Math.abs(z))),Infinity)
      const edgeMargin=site.ground.streetMargin(deck)
      const ends=[curve.at(0).point,curve.at(1).point].map(([x,z])=>({
        at:[x,z],door:doors.map(({id,side,at})=>({id,side,metres:Math.hypot(x-at[0],z-at[1])}))
          .sort((a,b)=>a.metres-b.metres)[0]??null,
      }))
      const propGaps=site.objects.filter(n=>n.body.kind==='prop').map(n=>({
        id:n.id,asset:n.body.asset,metres:curve.nearest([n.position[0],n.position[2]]).distance-deck.width/2,
      }))
      roads.push({id:node.id,name:node.name,steps,length:curve.length,maxError,margin,edgeMargin,ends,propGaps,pass:maxError<=.28&&margin>=.28-1e-6,
        grades:grades(site,deck,points),forward,backward})
    }
    const buildings=site.objects.filter(n=>n.body.kind==='building').map(n=>({name:n.name,at:n.position,entry:n.body.entry}))
    const ok=roads.filter(r=>r.pass).length
    const data={batch,id,roads,buildings,ok,count:roads.length}
    await writeFile(join(folder,'trace.json'),JSON.stringify(data,null,2))
    summary.push(data)
    console.log(batch,id,ok+'/'+roads.length,roads.map(r=>r.length.toFixed(1)+'m Δ'+r.maxError.toFixed(3)).join(' '),id==='cloister'?JSON.stringify(buildings):'')
  }
}
const suffix=process.env.REVIEW_SUFFIX??''
if(!/^[\p{L}\d_-]*$/u.test(suffix))throw Error('复测后缀无效')
await writeFile(join(reports,'道路全程'+suffix+'.json'),JSON.stringify(summary,null,2))
