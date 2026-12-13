/** CPU survey. Saved projects are optional and read-only. */
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {cpus,tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {strFromU8,unzipSync} from 'fflate'
import {compile,extract,readWorld,Session,type Compiled} from '../sdk/index.js'
import {brush,distribution,mixes,site} from './grove-cases.js'

const root=resolve(process.env.MAP_REPORTS??join(tmpdir(),'Zaojing-dev','reports'))
const output=join(root,'checks','grove-study.json')
const trials=[1,2,3],density=[]
site([brush(20)])
for(const size of [4,8,12,20,36,60,80,100])for(const [kind,assets] of Object.entries(mixes)){
  const rows=trials.map(seed=>{
    const layer=brush(size,assets,{seed})
    const t=performance.now(),placed=site([layer]),ms=performance.now()-t
    return {seed,ms,count:placed.objects.length}
  })
  const mean=rows.reduce((s,r)=>s+r.count,0)/trials.length
  const {density:target,spacing}=brush(size,assets).body
  density.push({kind,assets,size,target,spacing,mean,per100:100*mean/size**2,
    medianMs:rows.map(r=>r.ms).sort((a,b)=>a-b)[1],rows})
}

const clusters=[]
for(const clump of [.5,1,3,6])for(const abundance of [1,.82]){
  const snapshot=site([brush(30,mixes.meadow,{grove:{clump,abundance}})])
  clusters.push({clump,abundance,...distribution(snapshot,30)})
}

const thinning=[]
let prev:Compiled|undefined
for(const abundance of [1,.82,.6,.4,.2,0]){
  const current=site([brush(20,mixes.meadow,{grove:{clump:3,abundance}})])
  const previous=prev?.byId
  const changed=previous?current.objects.filter(n=>!isDeepStrictEqual(n,previous.get(n.id))).length:0
  thinning.push({abundance,changed,...distribution(current,20)})
  prev=current
}

const mixed=[]
for(const asset of ['pine','crate','generator']){
  const original=site([brush(16,['birch'],{grove:undefined,density:20,spacing:.7},'legacy'),brush(16,[asset],{density:80,spacing:.6})])
  const session=new Session(original.world),group=original.objects.filter(o=>o.sourceId==='fresh')
  let failed=0
  for(const instance of group){
    const p=session.propose(extract(original,instance.id))
    const remaining=compile(p.world).objects.filter(n=>n.sample!==undefined)
    if(!isDeepStrictEqual(remaining,original.objects.filter(n=>n.id!==instance.id)))failed++
    session.discard(p.id)
  }
  mixed.push({asset,legacy:original.objects.length-group.length,extractions:group.length,failed})
}

const archive=[]
const projects=['autumn/mountain','autumn/grove','dock-portal02/reopened','grade-coast/port/grade','grade-film/port/grade',
  ...['arena','arena-150','hex','speedway','town','townLarge','hills'].map(k=>'navigation/'+k+'/'+k)]
for(const id of projects){
  const file=id+'.zaojing'
  let stage='read'
  try{
    const bytes=await readFile(join(root,file))
    const sha256=createHash('sha256').update(bytes).digest('hex')
    const doc=JSON.parse(strFromU8(unzipSync(bytes,{filter:f=>f.name==='world.json'})['world.json']))
    stage='baseline'
    const session=new Session(doc),before=compile(session.world)
    stage='preview'
    const size=Math.min(40,before.world.terrain.span*.9)
    const layer=brush(size,mixes.meadow,{},'survey')
    const p=session.propose([{op:'insert',node:layer}])
    const next=compile(p.world)
    const changed=before.objects.filter(n=>!isDeepStrictEqual(next.byId.get(n.id),n)).length
    const obstaclesEqual=isDeepStrictEqual(before.obstacles,next.obstacles)
    const newCount=next.objects.filter(n=>n.sourceId===layer.id).length
    stage='approve'
    session.approve(p.id)
    const reopened=compile(readWorld(JSON.parse(JSON.stringify(session.world))))
    const sameReopen=isDeepStrictEqual(reopened.objects,next.objects)
    stage='undo'
    session.approve(session.undo().id)
    const sameUndo=isDeepStrictEqual(compile(session.world).objects,before.objects)
    archive.push({file,sha256,stage:'done',size,span:before.world.terrain.span,form:before.world.terrain.form,
      old:before.objects.length,oldScatter:before.objects.filter(n=>n.sample!==undefined).length,
      newCount,changed,obstaclesEqual,sameReopen,sameUndo,notes:next.notes})
  }catch(e){
    const reason=e instanceof Error?e.message:String(e)
    archive.push({file,stage,reason:stage==='read'?'未读取到工程':reason})
  }
}
const regression=thinning.some(x=>x.changed)||mixed.some(x=>x.failed)||archive.some(x=>
  x.stage==='done'?x.changed||!x.obstaclesEqual||!x.sameReopen||!x.sameUndo:!['read','baseline'].includes(x.stage))
const summary={regression,completed:archive.filter(x=>x.stage==='done').length,
  blockedOnLoad:archive.filter(x=>x.stage==='baseline').length,unread:archive.filter(x=>x.stage==='read').length}
const result={cpu:cpus()[0].model.trim(),node:process.version,seeds:trials,sequenceSeed:27,density,clusters,thinning,mixed,archive,summary}
await mkdir(join(root,'checks'),{recursive:true})
await writeFile(output,JSON.stringify(result,null,2)+'\n','utf8')
console.log(JSON.stringify({output,archive:archive.map(a=>[a.file,a.stage,a.oldScatter,a.newCount,a.changed,a.reason]),mixed,summary}))
if(regression)process.exitCode=1
