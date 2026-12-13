// Read-only reinspection of visible downloads. No access to the live document.
import {readFileSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {isDeepStrictEqual as same} from 'node:util'
import {unzipSync,strFromU8} from 'fflate'
import {readWorld,compile,changes,buildNavigation,replayWalk,inside,worldXZ,horizontal} from '../../sdk/index.ts'
import assert from 'node:assert/strict'

const sha=b=>createHash('sha256').update(b).digest('hex')
export function unpack(bytes){
  const files=unzipSync(bytes), raw=JSON.parse(strFromU8(files['world.json']))
  const world=readWorld(raw),media={}
  for(const [key,b] of Object.entries(files))if(key.startsWith('media/'))media[key.slice(6)]=sha(b)
  for(const {hash} of [...world.assets,...world.boards])assert.equal(media[hash],hash,'Missing or corrupt attachment')
  return {raw,world,media,site:compile(world)}
}

export function compare(a,b){
  if(!a||!b)return null
  const left=new Map(a.site.objects.map(n=>[n.id,n]))
  const expanded={added:[],removed:[],modified:[]}
  for(const n of b.site.objects){
    if(!left.has(n.id))expanded.added.push(n.id)
    else if(!same(n,left.get(n.id)))expanded.modified.push(n.id)
    left.delete(n.id)
  }
  expanded.removed=[...left.keys()]
  return {equal:same(a.raw,b.raw)&&same(a.media,b.media),sameWorldId:a.world.id===b.world.id,
    diff:changes(a.world,b.world),expanded}
}

// Quarter spans avoid counting the zero-length path at a loop seam as a lap.
// An alternative route may exist, so preserve the chosen segment sources.
export function routes(site){
  const roads=site.ground.decks
  if(!roads.length)return {state:'noDeck',roads:[]}
  const mark=(i,j)=>'m_'+i+'_'+j
  const markers=roads.flatMap((r,i)=>[0,.25,.5,.75,1].map((t,j)=>({id:mark(i,j),path:r.node.id,t})))
  const g=buildNavigation(site,{worldId:site.world.id,markers})
  function trip(a,b){
    const q=g.route(a,b)
    if(!q)return null
    const {length,minWidth,detour,cost,maxSlope}=q
    const {maxError,endError}=replayWalk(site,q)
    return {length,minWidth,detour,cost,maxSlope,maxError,endError,sources:[...new Set(q.segments.map(e=>e.source).filter(Boolean))]}
  }
  return {state:'measured',rejections:g.rejections,roads:roads.map((r,i)=>{
    const a=r.curve.at(0).point,b=r.curve.at(1).point
    const legs=[0,1,2,3].map(j=>[trip(mark(i,j),mark(i,j+1)),trip(mark(i,j+1),mark(i,j))])
    return {id:r.node.id,start:a,end:b,width:r.width,length:r.curve.length,seam:Math.hypot(a[0]-b[0],a[1]-b[1]),
      legs,allDirections:legs.flat().every(q=>q&&q.length>0&&q.maxError<=.05&&q.sources.every(k=>k===r.node.id))}
  })}
}

// Distinguish the asset that was compiled from the name given to its node.
function actual(site){
  const masks=new Map(site.world.nodes.filter(n=>n.body.kind==='scatter')
    .map(n=>[n.id,n.body.area.map(p=>worldXZ(n,p))]))
  return site.objects.map(n=>{
    const mask=masks.get(n.sourceId),at=horizontal(n.position)
    return {id:n.id,source:n.sourceId,position:n.position,
      itemName:n.body.kind==='prop'?site.library.get(n.body.asset)?.name:undefined,
      inRegion:mask?inside(at,mask):undefined,
      distanceToRoad:n.body.kind==='prop'?site.ground.decks.map(r=>r.curve.nearest(at).distance):undefined}
  })
}

export function summarize(dir,origin){
  const file=n=>join(dir,n)
  const ev=readFileSync(file('events.jsonl'),'utf8').trim().split(/\r?\n/).map(s=>JSON.parse(s))
  const snaps={}
  for(const e of ev){
    if(e.kind==='shot')assert.equal(sha(readFileSync(file(e.name+'.jpg'))),e.sha)
    if(e.kind==='download'){
      const bytes=readFileSync(file(e.file))
      assert.equal(sha(bytes),e.sha)
      if(e.file.endsWith('.zaojing'))snaps[e.file.split('.')[0]]=unpack(bytes)
    }
  }
  const timing=existsSync(file('play-time.json'))?JSON.parse(readFileSync(file('play-time.json'))):null
  const base=timing?.frames[0]?.t
  const elapsed=(a,b)=>a&&b?Math.round(a-b)/1000:null
  const first=ev.find(e=>e.kind==='start')
  const rounds=ev.filter(e=>e.kind==='start').map(s=>{
    const events=ev.filter(e=>e.turn===s.turn),name='r'+s.turn
    const result=events.find(e=>e.kind==='result'&&e.name===name)??events.find(e=>e.kind==='gestureOnly')
    const shot=events.find(e=>e.kind==='shot'&&e.name===name)
    const click=events.find(e=>e.kind==='step'&&e.action==='生成预览')
    const calls=events.filter(e=>e.kind==='response'&&e.url.endsWith('/api/chat'))
    const screenAt=shot?elapsed(shot.at,base*1000):null
    const decision=result?.preview?events.find(e=>e.at>=result.at&&e.kind==='step'&&['确认写入','放弃预览'].includes(e.action))?.action:null
    const trace=result?.last3??events.filter(e=>e.kind==='step').map(e=>e.action).slice(-3)
    return {turn:s.turn,input:s.text,mode:s.mode,preview:result?.preview??false,locked:result?.locked,decision,
      last3:trace.length===2&&s.turn===1&&ev.some(e=>e.name==='start')?['打开空白工作台',...trace]:trace,
      ui:result?.text,disabled:result?.disabled,models:calls.map(e=>[e.body.model,e.status]),
      secondsToResult:elapsed(result?.at,click?.at),sinceStart:elapsed(result?.at,first.at),
      sinceStartShot:elapsed(shot?.at,first.at),screenAt,shot:shot?name+'.jpg':null}
  })
  const {r1,r2,r3,undo,redo,opened}=snaps
  const last=rounds.at(-1),after=snaps['r'+last?.turn]
  const before=snaps['r'+(last?.turn-1)]??opened
  const reviews=ev.filter(e=>e.kind==='result'&&e.preview)
  const status=Object.fromEntries(Object.entries(snaps).map(([name,p])=>[name,{
    worldId:p.world.id,nodes:p.world.nodes,terrain:p.world.terrain,sky:p.world.sky,
    media:p.media,expanded:p.site.objects.length,objects:actual(p.site),notes:p.site.notes,route:routes(p.site)
  }]))
  return {complete:ev.some(e=>e.kind==='end'),block:ev.find(e=>e.kind==='blocked'),
    bundle:ev.find(e=>e.sha&&e.kind==='response')?.sha,seconds:timing?.duration,sourceHz:timing?.sourceHz,
    reviews:reviews.length,saveDisabled:reviews.filter(e=>e.locked).length,rounds,status,
    comparisons:{open:origin?compare(unpack(readFileSync(origin)),opened):null,
      mistake:compare(opened,snaps.kept),first:compare(opened,r1),
      refusal:rounds[0]?.decision==='放弃预览'?compare(opened,r1):rounds[1]?.decision==='放弃预览'?compare(r1,r2):null,
      edit:compare(before,after),afterError:rounds[1]?.preview===false?compare(r1,r2):null,
      undo:last?.decision==='确认写入'?compare(before,undo):null,redo:compare(after,redo)}}
}
