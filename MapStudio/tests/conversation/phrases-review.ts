/** Offline, field-by-field audit of the recordings made by phrases.ts. */
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {isDeepStrictEqual as same} from 'node:util'
import assert from 'node:assert/strict'
import {compile,readWorld,Session,type World,type Provider} from '../../sdk/index.js'
import {Ideas} from '../../app/ideas.js'
type Row={request:string,ids:string[],ms:number,source:World,world:World,
  turn?:{kind:string},calls:{data:{timing:{mode:string}}}[]}
const root=process.env.MAP_REPORTS
assert(root)
const report=[]
for(let i=0;i<8;i++){
  const record=JSON.parse(await readFile(join(root,i+'.json'),'utf8'))
  const [first,moved,night]:Row[]=record.rows,ok=first.turn?.kind==='candidates'
  if(process.env.REPLAY==='1'){
    // This check is for an existing recording produced with this SDK.
    // It must not make a network call or impersonate a new model run.
    const session=new Session(first.source),ideas=new Ideas()
    for(const row of record.rows){
      let call=0
      const provider:Provider=async task=>{
        const old=row.calls[call++]
        assert.deepEqual(JSON.parse(JSON.stringify(task)),old.task)
        return old.data
      }
      const result=await ideas.request({session,view:record.view,selection:{ids:row.ids},
        request:row.request,provider,signal:new AbortController().signal})
      if('round' in result){
        const p=session.propose(result.round.options[0].ops,result.round.title)
        ideas.begin(result.round,p.id)
        session.approve(p.id)
        ideas.finish(session,true)
      }else assert.equal(row.turn?.kind,'question')
      assert.equal(call,row.calls.length)
      assert.deepEqual(JSON.parse(JSON.stringify(session.world)),row.world)
    }
  }
  const base={request:first.request,ok,ms:first.ms,mode:first.calls[0]?.data.timing?.mode}
  if(!ok){report.push(base);continue}
  const w=readWorld(first.world),site=compile(w)
  const houses=w.nodes.filter(n=>n.body.kind==='building')
  const roads=w.nodes.filter(n=>n.body.kind==='path'&&n.body.use==='road')
  const trees=site.objects.filter(n=>n.body.kind==='prop'&&site.library.get(n.body.asset)?.category==='树木')
  const building=houses[0],body=building?.body
  const stance=building&&site.byId.get(building.id)!.position
  const terrain=compile({...w,nodes:[]}).ground
  const levels=Array.from({length:21*21},(_,j)=>terrain.height([
    (j%21/20-.5)*w.terrain.span,(Math.floor(j/21)/20-.5)*w.terrain.span]))
  const lower=stance&&levels.filter(y=>y<stance[1]).length/levels.length
  const cue=[
    w.terrain.relief>0&&lower<.5&&w.sky.warmth>first.source.sky.warmth,
    w.terrain.form==='shore'&&w.terrain.water!==null&&stance?.[1]>w.terrain.water&&body?.kind==='building'&&body.wall==='wood',
    w.sky.haze>first.source.sky.haze&&body?.kind==='building'&&body.frame==='ruin',
    w.terrain.form==='valley'&&w.terrain.relief>0&&lower<.5,
    roads.length===1&&houses.every(n=>n.anchor?.path===roads[0].id)&&houses[0]?.anchor?.side!*houses[1]?.anchor?.side!<0,
    w.sky.hour>=17&&w.sky.hour<=20&&w.nodes.some(n=>n.body.kind==='light')&&w.terrain.water!==null,
    w.terrain.relief>0&&lower>.5,
    trees.length>1,
  ][i]
  const spatial=!!cue&&houses.length===(i===4?2:1)
  let move=false,clock=false
  if(moved?.turn?.kind==='candidates'&&building){
    const after=compile(readWorld(moved.world)),actual=after.byId.get(building.id)!.position
    const [x,y,z]=building.position
    move=same(moved.source,w)&&same(moved.world,{...w,nodes:w.nodes.map(n=>n===building?{...n,position:[x+.5,y,z]}:n)})&&
      Math.abs(actual[0]-stance[0]-.5)<1e-7&&Math.abs(actual[2]-stance[2])<1e-7&&
      same(after.objects.filter(n=>n.id!==building.id),site.objects.filter(n=>n.id!==building.id))
  }
  if(night?.turn?.kind==='candidates')clock=same(night.world,{...night.source,sky:{...night.source.sky,hour:21}})
  report.push({...base,spatial,move,clock,entry:body?.kind==='building'?body.entry:undefined,
    buildings:houses.length,roads:roads.length,trees:trees.length,stance,lower})
}
console.table(report)
await writeFile(join(root,'review.json'),JSON.stringify(report,null,2))
