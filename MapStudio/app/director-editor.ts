import type { Workspace } from './workspace.js'
import * as THREE from 'three'
import {playerGround} from '../renderer/player-ground.js'
import './player-stage.css'

declare global {
  interface Window {
    __directorStudio?: boolean
    directorEditor?: {
      stage(): ReturnType<typeof stageFor>
      status(): {busy:boolean,pending:boolean,edited:boolean}
      save(): Promise<Uint8Array | null>
      open(bytes: Uint8Array): Promise<void>
    }
  }
}

function stageFor(work:Workspace,ready:()=>void){
  ready()
  const view=work.view,active=view.active
  if(!active||!view.isReady)throw Error('请等待地图加载完毕。')
  const canvas=view.canvas,app=canvas.closest('.app')!
  const camera=new THREE.PerspectiveCamera(56,1,.05,3000)
  const idsFor=(category:string)=>new Set(active.site.objects.filter(n=>
    n.body.kind==='prop'&&active.site.library.get(n.body.asset)?.category===category).map(n=>n.id))
  const attachments=active.site.objects.filter(n=>n.visible&&['shape','prop','building'].includes(n.body.kind)).map(n=>{
    const [x,y,z]=n.position,body=n.body,box=active.boxes.get(n.id)
    return {id:n.id,name:n.name,kind:body.kind,position:{x,y,z},yaw:n.rotation[1]*Math.PI/180,
      rotation:n.rotation.map(v=>v*Math.PI/180),scale:[...n.scale],top:box?.max.y??y,
      material:body.kind==='shape'?body.surface:body.kind==='building'?body.wall:undefined,
      asset:body.kind==='prop'?body.asset:undefined}
  })
  let started=false
  return {
    scene:active.scene,canvas,THREE,camera,worldId:active.site.world.id,...playerGround(active.site),
    vegetationIds:idsFor('林下'),treeIds:idsFor('树木'),attachments,
    begin(){
      if(started)return
      ready()
      if(view.active!==active)throw Error('地图已切换，请重新进入。')
      if(view.playing)throw Error('已经进入游玩模式。')
      app.setAttribute('data-playing','')
      try{view.beginPlayer(camera)}
      catch(error){app.removeAttribute('data-playing');throw error}
      started=true
    },
    render(){view.renderPlayer(camera)},
    end(){
      if(!started)return
      app.removeAttribute('data-playing')
      view.endPlayer(camera)
      started=false
    }
  }
}

/** Only the host confirms a whole-project replacement. Local edits and
 * imports still go through the workbench's normal preview controls. */
export function mapEditor(work:Workspace){
  const initial=work.session.world
  let source=initial
  const status=()=>({
    busy:!!work.busy,
    pending:!!work.preview||work.menu==='board'||work.menu==='asset',
    edited:work.session.world!==source
  })
  function ready(){
    const {busy,pending}=status()
    if(busy)throw Error('地图工作台正在处理任务，请稍后再试。')
    if(pending)throw Error('请先确认或放弃地图工作台的预览。')
  }
  return {
    status,
    stage:()=>stageFor(work,ready),
    async save(){
      ready()
      const world=work.session.world
      if(world===initial)return null
      const data=await (await work.archive()).arrayBuffer()
      ready()
      if(world!==work.session.world)throw Error('打包期间地图已修改，请重新保存。')
      return new Uint8Array(data)
    },
    async open(bytes:Uint8Array){
      ready()
      if(work.view.playing)throw Error('请先退出游玩模式。')
      // Copy from the parent realm. A subarray can share the entire container.
      const file=new File([Uint8Array.from(bytes)],bytes[0]===0x50?'map.zaojing':'world.json')
      await work.open(file)
      if(!work.pendingProject||work.warning)throw Error(work.warning||'未能打开地图工程。')
      await work.decide(true)
      if(work.preview||work.warning)throw Error(work.warning||'未能确认地图工程。')
      source=work.session.world
    }
  }
}
