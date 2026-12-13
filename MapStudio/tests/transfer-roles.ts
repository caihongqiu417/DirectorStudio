/** Unseen test inputs only. The planner receives neutral board names and
 * no coordinates, captions, labels, or source-world nodes from the renders. */
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {blank,type Board,type Compiled,type IntentContext,type NewNode,type Reference} from '../sdk/index.js'
import {root,seed,trial,modes} from './model-lab.js'

assert.equal(new URL(process.env.MAP_URL||'http://127.0.0.1:47960').origin,'http://127.0.0.1:47960')
const input=join(root,'inputs')
const shots:{id:string,hash:string,width:number,height:number,camera:Board['camera']}[]=
  JSON.parse(await readFile(join(input,'manifest.json'),'utf8'))
async function frame(id:string,role:Board['role']):Promise<Reference & {board:Board}>{
  const shot=shots.find(s=>s.id===id)!
  const data=await readFile(join(input,id+'.png'))
  assert.equal(createHash('sha256').update(data).digest('hex'),shot.hash)
  const {hash,width,height}=shot
  return {board:{id:role,name:role,role,hash,width,height,angle:'',pins:[],camera:role==='view'?shot.camera:undefined},
    image:'data:image/png;base64,'+data.toString('base64')}
}
const fixtures:NewNode[]=[
  {id:'a1',name:'登记所',position:[-12,0,4],body:{kind:'building',wall:'plaster',frame:'beam',floors:1}},
  {id:'a2',name:'值班室',position:[12,0,4],locked:true,body:{kind:'building',wall:'plaster',frame:'beam',floors:1}},
  {id:'a3',name:'场地照明',position:[0,0,12],body:{kind:'light',type:'point',power:260}},
]
const edit:IntentContext={scope:'selected',selection:{ids:['a1'],
  stroke:{tool:'brush',radius:.24,points:[[-12,7]],surface:{ids:['a1'],samples:[[-12,1,7],[-12,2,7]]}}}}
const add:IntentContext={scope:'add',selection:{ids:[]}}
const local='我在做驾校接待区。只把笔迹点到的登记所外墙换成风格图里主楼的墙面材料，别挪位置。其他属性、锁住的值班室和照明都不动。'
const mixed='在空地上建一栋观测楼。楼层数和左右位置只看机位图，画面左边放在西侧，右边放在东侧。只用风格图决定墙面材质。不要加别的东西。'
const tasks=[
  {id:'paint-c',style:'c'},{id:'paint-e',style:'e'},
  {id:'place-ac',view:'a',style:'c'},{id:'place-bc',view:'b',style:'c'},
  {id:'place-ad',view:'a',style:'d'},{id:'paint-d',style:'d'},
  {id:'place-ae',view:'a',style:'e'},{id:'place-be',view:'b',style:'e'},
]
for(const mode of modes){
  if(process.env.MODES&&!process.env.MODES.split(',').includes(mode))continue
  for(const {id,view,style} of tasks){
    if(process.env.CASES&&!process.env.CASES.split(',').includes(id))continue
    // Each no-image task has just one distinct input. Avoid counting
    // repeated calls as separate evidence for these two tasks.
    if(mode==='text7'&&!['paint-c','place-ac'].includes(id))continue
    if(process.env.STOP_AT&&Date.now()>=Date.parse(process.env.STOP_AT))break
    const refs:(Reference & {board:Board})[]=[]
    if(mode!=='text7'){
      if(view)refs.push(await frame(view,'view'))
      refs.push(await frame(style,'style'))
    }
    const source={...blank('测试',seed,'map1'),boards:refs.map(r=>r.board),nodes:view?[]:fixtures}
    const wall=style==='e'?'wood':'brick',side=view==='b'?1:-1
    await trial({id,mode,source,request:view?mixed:local,context:view?add:edit,refs,
      goal:view?{view,style,wall,side,floors:3}:{style,wall},
      evaluate:(after:Compiled,before:Compiled)=>{
        if(view){
          const item=after.objects[0],body=item?.body
          return {count:after.objects.length===1&&body?.kind==='building',
            floors:body?.kind==='building'&&body.floors===3,
            wall:body?.kind==='building'&&body.wall===wall,
            side:!!item&&side*item.position[0]>0,
            rest:same({...after.world,nodes:[]},before.world)}
        }
        const expected=structuredClone(before.world)
        const changed=expected.nodes.find(n=>n.id==='a1')!
        if(changed.body.kind==='building')changed.body.wall=wall
        const target=after.byId.get('a1'),subject=target?.body
        const outside=(s:Compiled)=>s.objects.filter(n=>n.id!=='a1')
        return {exact:same(expected,after.world),wall:subject?.kind==='building'&&subject.wall===wall,
          stable:same(target?.position,before.byId.get('a1')?.position),
          locked:same(after.byId.get('a2'),before.byId.get('a2')),outside:same(outside(after),outside(before))}
      }})
  }
}
