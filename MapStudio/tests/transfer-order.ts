/** MAP_REPORTS is the parent of visual-transfer01. Set STUDY to a fresh name
 * per run, optionally enable MAP_SEARCH_URL or select CASES=01,04.
 * --check inspects inputs only and never imports the model runner. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {isDeepStrictEqual as same} from 'node:util'
import {strFromU8,unzipSync} from 'fflate'
import {compile,readWorld,supportScale,supportSurfaces,type Compiled,type Reference} from '../sdk/index.js'

type Piece={asset:string,variant:number}
type Case={key:string,image:string,items:Piece[]}
const input=join(process.env.MAP_REPORTS||join(tmpdir(),'Zaojing-dev','reports'),process.env.FRAMES||'visual-transfer01')
const cases:Case[]=JSON.parse(await readFile(join(input,'cases.json'),'utf8'))
const audit:{audit:{key:string,frameSha256:string}[]}=JSON.parse(await readFile(join(input,'audit.json'),'utf8'))
const request='照参考图把台面上的所有物品摆到选中的桌上，按画面从左到右的顺序排成一行，尽量选同款。其他都不要改。'

// All four empty projects have one largest unoccupied rectangular surface.
// Nothing here reads the populated world, camera, object mask or evaluation labels.
function selectTable(site:Compiled){
  const occupied=new Set(site.world.nodes.map(n=>n.rest))
  const tops=site.world.nodes.flatMap(n=>{
    if(!site.byId.has(n.id)||occupied.has(n.id)||n.body.kind!=='prop')return []
    const surfaces=supportSurfaces(n,site.library)
    if(!surfaces.length)return []
    const [sx,,sz]=supportScale(n,site.library)
    const height=site.library.get(n.body.asset)!.height
    const area=Math.max(...surfaces.map(s=>s.width*s.depth))*sx*sz*height**2
    return [{id:n.id,area}]
  }).sort((a,b)=>b.area-a.area)
  assert.ok(tops.length&&tops[0].area>(tops[1]?.area??0),'无法唯一选定空台面')
  return tops[0].id
}

async function prepare({key,image}:Case){
  assert.match(key,/^[0-9]{2}$/)
  assert.equal(image,'images/'+key+'.png')
  const data=await readFile(join(input,image))
  const hash=createHash('sha256').update(data).digest('hex')
  assert.equal(hash,audit.audit.find(row=>row.key===key)?.frameSha256,'参考图与采集记录不符')
  const zip=await readFile(join(input,'worlds',key,'empty.zaojing'))
  const bytes=unzipSync(zip,{filter:file=>file.name==='world.json'})['world.json']
  const source=readWorld(JSON.parse(strFromU8(bytes)))
  assert.equal(source.boards.length,0)
  const host=selectTable(compile(source))
  const ref:Reference={board:{id:'photo',name:'参考图',role:'view',angle:''},image:'data:image/png;base64,'+data.toString('base64')}
  return {host,source,ref}
}

function score(site:Compiled,before:Compiled,host:string,items:Piece[]){
  const original=new Map(before.world.nodes.map(n=>[n.id,n]))
  const added=site.world.nodes.filter(n=>!original.has(n.id))
  const retained=site.world.nodes.filter(n=>original.has(n.id))
  const changed=retained.filter(n=>!same(n,original.get(n.id))).map(n=>n.id)
  const removed=before.world.nodes.filter(n=>!retained.some(o=>o.id===n.id)).map(n=>n.id)
  const unchanged=same({...site.world,nodes:retained},before.world)
  const stable=before.objects.every(n=>same(n,site.byId.get(n.id)))
  // Images are ordered in screen space, even for rear views. The requested
  // output order is always local X on the newly selected table.
  const placed=added.flatMap(n=>n.rest===host&&n.body.kind==='prop'&&site.byId.has(n.id)?
    [{asset:n.body.asset,variant:n.body.variant??0,x:n.position[0],z:n.position[2]}]:[]).sort((a,b)=>a.x-b.x)
  const actual=placed.map(({asset,variant})=>({asset,variant}))
  const expected=items.map(({asset,variant})=>({asset,variant}))
  const remaining=expected.map(n=>n.asset)
  for(const n of actual){
    const i=remaining.indexOf(n.asset)
    if(i>=0)remaining.splice(i,1)
  }
  const correct=expected.length-remaining.length
  const correctSlots=expected.filter((n,i)=>n.asset===actual[i]?.asset).length
  const exactSlots=expected.filter((n,i)=>same(n,actual[i])).length
  const order=correctSlots===expected.length&&actual.length===expected.length
  const variants=order&&exactSlots===expected.length
  const row=placed.length>0&&placed.every((n,i)=>Math.abs(n.z-placed[0].z)<1e-6&&(!i||placed[i-1].x<n.x))
  const onlyOnTable=added.length===placed.length
  return {pass:variants&&row&&onlyOnTable&&unchanged&&stable,order,variants,row,onlyOnTable,
    correct,correctSlots,exactSlots,missing:remaining.length,extra:added.length-correct,
    unchanged,stable,changed,removed,expected,actual}
}

const check=process.argv.includes('--check')
const selected=cases.filter(c=>!process.env.CASES||process.env.CASES.split(',').includes(c.key))
assert.ok(selected.length,'没有选中可测试的参考图')
for(const entry of selected){
  const {host,source,ref}=await prepare(entry)
  if(check){
    console.log(entry.key,host,source.nodes.find(n=>n.id===host)?.name)
    continue
  }
  const {trial}=await import('./model-lab.js')
  await trial({id:entry.key,mode:'split2',source,request,refs:[ref],
    context:{scope:'arrange',selection:{ids:[host]}},
    evaluate:(site,before)=>score(site,before,host,entry.items)})
}
