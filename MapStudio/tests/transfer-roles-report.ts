/** Re-evaluate saved proposals without asking either model again. */
import {readFile,readdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {isDeepStrictEqual as same} from 'node:util'
import {compile,readWorld,type World} from '../sdk/index.js'

const root=process.env.MAP_REPORTS,runs=process.argv.slice(2)
if(!root||!runs.length)throw Error('请指定 MAP_REPORTS 和要复核的批次。')
type Item={
  mode:string,case:string,goal:{wall:string,side?:number},calls:{timing?:{mode:string},error?:string}[],
  source:World,world?:World,metric?:Record<string,boolean>,error?:string,
  elapsedSec:number,deviceUsedMiB:number|null,
}
const all:Item[]=[],interrupted:Item[]=[]
for(const run of runs){
  const folder=join(root,run)
  for(const name of await readdir(folder)){
    if(!/^(text7|joint2|split2|split7)-.*\.json$/.test(name))continue
    const row:Item=JSON.parse(await readFile(join(folder,name),'utf8'))
    const index=all.findIndex(r=>r.mode===row.mode&&r.case===row.case)
    if(index>=0){
      // A network interruption is kept in the report even if the request
      // was repeated. Never choose between two actual planner responses.
      const prior=all[index]
      assert.ok(!prior.world&&/fetch failed|operation was aborted/.test(prior.error??''))
      assert.deepEqual(prior.source,row.source)
      assert.deepEqual(prior.goal,row.goal)
      interrupted.push(...all.splice(index,1))
      console.log('另列连接中断',row.mode,row.case,prior.error)
    }
    all.push(row)
  }
}
function audit(r:Item){
  const local=r.case.startsWith('paint-')
  const source=readWorld(r.source),site=r.world&&compile(readWorld(r.world))
  const objects=site?.objects??[]
  const item=local?site?.byId.get('a1'):objects.length===1?objects[0]:undefined
  const house=item?.body.kind==='building'?item.body:undefined
  const x=item?.position[0]
  let unchanged=false
  if(site){
    const original=compile(source)
    const outside=(s:typeof site)=>s!.objects.filter(n=>n.id!=='a1')
    const restored=structuredClone(site.world)
    if(local){
      assert.equal(same(outside(site),outside(original)),r.metric?.outside)
      assert.equal(same(site.byId.get('a2'),original.byId.get('a2')),r.metric?.locked)
      const target=restored.nodes.find(n=>n.id==='a1')?.body
      const was=source.nodes.find(n=>n.id==='a1')?.body
      if(was?.kind==='building'&&target?.kind==='building')target.wall=was.wall
    }else restored.nodes=[]
    unchanged=same(restored,source)
  }
  const visual=!!house&&house.wall===r.goal.wall
  const layout=!!house&&x!==undefined&&x*(r.goal.side??0)>0
  const exact=visual&&unchanged&&(local||layout&&house?.floors===3)
  assert.equal(exact,!!r.metric&&Object.values(r.metric).every(Boolean))
  const thermal=r.calls.some(c=>c.timing?.mode==='cold')?'cold':
    r.calls.length&&r.calls.every(c=>c.timing?.mode==='warm')?'warm':'unknown'
  const observations=r.mode.startsWith('split')?source.boards.length:0
  const failedAt=r.error?(r.calls.length<=observations
    ?source.boards[r.calls.length-1]?.role:'planning'):undefined
  return {mode:r.mode,task:r.case,thermal,sec:+r.elapsedSec.toFixed(2),peak:r.deviceUsedMiB,
    calls:r.calls.length,failedAt,preview:!!site,objects:site?objects.length:null,x,
    floors:house?.floors,wall:house?.wall,layout:local?null:layout,material:visual,unchanged,exact,
    error:r.error?.includes('输出长度')?'length':r.error?.includes('width')?'width':r.error?.slice(0,60)}
}
const rows=all.map(audit)
console.table(rows)
const groups=[...new Set(rows.map(v=>v.mode))].map(mode=>{
  const set=rows.filter(r=>r.mode===mode)
  const task=(id:string)=>set.find(r=>r.task===id)
  const left=task('place-ac'),right=task('place-bc'),flip=task('place-ad')
  const brick=task('paint-c'),wood=task('paint-e'),mirror=task('paint-d')
  return {mode,n:set.length,previews:set.filter(r=>r.preview).length,passed:set.filter(r=>r.exact).length,
    calls:set.reduce((n,r)=>n+r.calls,0),peak:Math.max(...set.map(r=>r.peak??0))||null,
    followView:left?.floors&&right?.floors?!!(left.layout&&right.layout):null,
    resistStyleShift:left?.floors&&flip?.floors?!!(left.layout&&flip.layout):null,
    changeWall:brick?.preview&&wood?.preview?brick.exact&&wood.exact:null,
    sameWallAfterShift:brick?.preview&&mirror?.preview?brick.exact&&mirror.exact:null}
})
console.table(groups)
if(process.env.TRANSFER_REPORT)await writeFile(join(root,process.env.TRANSFER_REPORT),
  JSON.stringify({runs,groups,rows,interrupted:interrupted.map(audit)},null,2),{flag:'wx'})
