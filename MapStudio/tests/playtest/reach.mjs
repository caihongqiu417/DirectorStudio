/** Secondary check when no road is present. Reachable exterior != open door. */
import {readFileSync} from 'node:fs'
import {unpack} from './audit.mjs'
import {buildNavigation,replayWalk,worldXZ,doorPoint,walker} from '../../sdk/index.ts'

export function exterior(site,spacing=1){
  const {world}=site
  const buildings=site.objects.filter(n=>n.body.kind==='building')
  if(!buildings.length)return null
  const margin=world.terrain.span*.4
  const starts=[[0,margin],[margin,0],[0,-margin],[-margin,0]].map((at,i)=>({id:'edge_'+i,at}))
  const fronts=buildings.map((n,i)=>{
    const at=n.body.entry==='closed'?worldXZ(n,[0,n.body.depth/2+spacing/n.scale[2]]):doorPoint(n,'front')
    return {at,id:'front_'+i}
  })
  const rules={mode:'square',spacing}
  const g=buildNavigation(site,{worldId:world.id,markers:[...starts,...fronts]},rules)
  function route(a,b){
    const q=g.route(a.id,b.id)
    if(!q)return null
    const {length,cost,ascent,descent,maxSlope}=q
    const {maxError,endError}=replayWalk(site,q,rules)
    return {length,cost,ascent,descent,maxSlope,maxError,endError}
  }
  return {spacing,walker,starts,buildings:fronts.map((f,i)=>({id:buildings[i].id,entry:buildings[i].body.entry,
    front:f,edges:starts.map(s=>[route(s,f),route(f,s)]),
    neighbors:fronts.map(t=>t===f?null:route(f,t))}))}
}

for(const file of process.argv.slice(2)){
  const {site}=unpack(readFileSync(file))
  const res=exterior(site)
  console.log(JSON.stringify({file,res}))
}
