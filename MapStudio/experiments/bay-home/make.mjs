import {Session,blank,compile,walk} from '../../sdk/index.ts'
import {groupHere,miniSite,stage,capture,placeCard} from '../minisets/sdk.ts'
import {zipSync,strToU8} from 'fflate'
import {dirname,join} from 'node:path'
import {writeFileSync,mkdirSync} from 'node:fs'
import {collection} from './props.mjs'
import {scenes,dusk,routes} from './village.mjs'
import assert from 'node:assert/strict'
const out=dirname(process.env.MAP_DIST),dir=join(out,'drafts')
mkdirSync(dir,{recursive:true})
const entries=collection()
const s=new Session(blank('空地',731,'chime_731'))
const save=(name,world=s.world,root=dir)=>{
 const files={'world.json':strToU8(JSON.stringify(world))}
 for(const a of world.assets)files['media/'+a.hash]=entries.find(e=>e.asset.hash===a.hash).bytes
 writeFileSync(join(root,name+'.zaojing'),zipSync(files,{level:3}))
}
const revisions=[]
function accept(p){
 const site=compile(p.world)
 revisions.push({stage:p.label,revision:s.revision+1,nodes:p.world.nodes.length,objects:site.objects.length})
 console.log(revisions.at(-1))
 s.approve(p.id)
}
save('00-empty')
for(const {ops,label} of scenes(entries.map(e=>e.asset))){
 accept(s.propose(ops,label))
 save(label)
}
const table=s.world.nodes.filter(n=>n.id==='tea'||n.rest==='tea'||n.id.startsWith('guest')).map(n=>n.id)
accept(stage(s,groupHere(miniSite(s.world),table,'给朋友的茶点')))
const site=miniSite(s.world)
const card=capture(site,table,'海风下午茶')
save('tea-card',card)
const verified=new Set(s.world.assets.map(a=>a.hash))
const another=new Session(blank('交换场地'))
const alt=stage(another,placeCard(miniSite(another.world),card,[3,-4],-126,verified))
another.approve(alt.id)
save('transfer',another.world)
save('scene',s.world,out)
const golden=s.propose([{op:'sky',values:dusk}],'傍晚')
save('dusk',golden.world)
s.discard(golden.id)
const tests=[]
for(const [name,points] of Object.entries(routes))for(const reverse of [false,true]){
 const [start,...path]=reverse?points.slice().reverse():points
 let feet=[start[0],site.ground.floor(start,0,.48),start[1]],distance=0
 const failures=[]
 for(const [x,z] of path){
   distance+=Math.hypot(x-feet[0],z-feet[2])
   feet=walk(site,feet,x-feet[0],z-feet[2])
   if(Math.hypot(x-feet[0],z-feet[2])>.005){ failures.push({feet,expected:[x,z]});break }
 }
 tests.push({name,reverse,distance,failures})
 console.log(JSON.stringify(tests.at(-1)))
}
writeFileSync(join(out,'audit.json'),JSON.stringify({revisions,tests,assets:s.world.assets,table},null,2))
assert(tests.every(t=>!t.failures.length))
