// Private capture entry. All sessions and proposals here are test copies.
import '../../tests/sequence.ts'
import {Session, blank} from '../../sdk/index.ts'
import {saveProject, openProject} from '../../app/files.ts'

const v = window.sequence.viewport
const gl = v.canvas.getContext('webgl2')
const ext = gl.getExtension('WEBGL_debug_renderer_info')
const device = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
const view = (x,y,z,tx=0,tz=0,ty=1.9) => ({eye:[x,y,z],target:[tx,ty,tz],fov:56,aspect:16/9})
const assert = ok => { if (!ok) throw Error('工程复核失败') }
const training = [view(0,1.85,0), view(-1.3,1.7,-.5,2,-5), view(1,1.8,1,0,-6),
  view(-.5,1.9,-1.5,-3,-5), view(-2,2,-1,5,0), view(1,1.7,0,-5,1),
  view(0,2,12), view(2.7,2.1,8,0,5), view(-3,2,6.5,-3,4), view(.3,2,4,-1,-5),
  view(-8,3,-8,0,-4), view(9,1.7,0,4,1),view(1,2,-2,0,5),view(3,1.85,0,5,2)]
const shots = Array.from({length:10},(_,i)=>view(-2+i*.43,1.95,-10+i*.85,0,3))
const make = (learn) => {
  const session = new Session(blank(learn?'木格试灯':'背面穿行',learn?986:621,learn?'training':'reverse_test'))
  const media = new Map()
  const saved = []
  const snapshot = async name => {
    const file = await saveProject(session.world,media)
    const back = await openProject(new File([file],name+'.zaojing'))
    assert(JSON.stringify(back.world)===JSON.stringify(session.world))
    const data = new Uint8Array(await file.arrayBuffer())
    let bytes=''
    for(const n of data)bytes+=String.fromCharCode(n)
    saved.push({name, bytes:btoa(bytes), revision:session.revision})
  }
  const panel=(id,x,w,h,surface)=>({op:'insert',node:{id,name:id,position:[x,0,-6],
    body:{kind:'shape',shape:'cylinder',width:w,depth:w,height:h,surface}}})
  async function setup(){
    await snapshot('empty')
    await v.show(session.world,media)
    const recipe = [{op:'terrain',values:{cover:0,ground:learn?'dirt':'paving'}},
      {op:'sky',values:{hour:learn?17.2:16.9,wind:0,azimuth:learn?72:152}},
      {op:'info',values:{cameras:[{name:'机位',view:learn?training[0]:shots[0]}]}},
      {op:'insert',node:{id:'room',name:'亮窗',position:[0,0,0],body:{kind:'building',
        width:learn?10.8:8.8,depth:learn?9:7,floors:learn?1:2,floorHeight:learn?3.4:3.05,
        glow:1,detail:.88,entry:'through',roof:learn?'gable':'hip',porch:learn?.8:.28,
        wall:learn?'plaster':'brick',trim:learn?'wood':'board'}}},
      panel('tall',-1.6,.75,3.3,'bronze'),panel('short',1.6,1.1,1.15,'stone')]
    const proposal=session.propose(recipe)
    await v.show(proposal.world,media)
    assert(!session.world.nodes.length)
    session.approve(proposal.id)
    await snapshot('built')
    return saved.splice(0)
  }
  async function change(mode){
    const before=session.world
    const ops=before.nodes.filter(n=>mode==='swap'?n.id!=='room':n.id==='room').map(n=>({
      op:'replace',node:mode==='swap'?{...n,position:[-n.position[0],0,n.position[2]]}:{...n,body:{...n.body,glow:0}}
    }))
    const plan=session.propose(ops)
    assert(session.world===before)
    await v.show(plan.world,media)
    session.discard(plan.id)
    assert(session.world===before)
    session.approve(session.propose(ops).id)
    await snapshot(mode)
    const undo=session.undo()
    assert(undo.world===before)
    session.approve(undo.id)
    assert(session.world===before)
    await snapshot(mode+'-undo')
    return saved.splice(0)
  }
  return {setup,change}
}
let session
window.detail={device, training, shots:[...shots,...shots.slice().reverse()],
  setup:learn=>{ session=make(learn);return session.setup() },
  change:mode=>session.change(mode)}
