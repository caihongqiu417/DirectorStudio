/** Convert a folder extracted from an exchange zip into a fresh .directorpack.
 * No Unity installation or writes to the Director project/cache are needed. */
import { createHash } from 'node:crypto'
import { readFile,writeFile } from 'node:fs/promises'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { zipSync,strToU8 } from 'fflate'
import { Box3,Euler,Matrix4,Quaternion,Vector3 } from 'three'
import { readExchange,meshPath } from '../../dist/sdk/exchange.js'
import { bakeUV,splitFloor } from './geometry.mjs'

const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const vec=([x,y,z])=>({x,y,z})
const point=([x,y,z])=>({x:-x,y,z})
function rotation([x,y,z,w],spot=false){
  // ImportedGlb reflects X in the local mesh. Conjugate the world transform
  // by the same reflection. Unity's Quaternion.Euler applies Z, X, Y.
  const q=new Quaternion(x,-y,-z,w)
  if(spot)q.multiply(new Quaternion().setFromEuler(new Euler(Math.PI/2,0,0)))
  const e=new Euler().setFromQuaternion(q,'YXZ')
  return vec([e.x,e.y,e.z].map(r=>r*180/Math.PI))
}
function color(hex){
  const [r,g,b]=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255)
  return {r,g,b,a:1}
}

// Terrain is the only Director stage that does not build its own scenery.
// JsonUtility will materialise an omitted StageTerrain on the next save,
// introducing default hills that can rise above the actual mesh. Author
// a flat subgrade explicitly. Keep it inside the exported playable tile
// and one native grid cell below all walk surfaces, including tilted decks.
export function stageTerrain(manifest){
  const maxExtent=160, cells=96 // StageTerrainGrid.Update and StageTerrainGrid.Cells
  const side=Math.min(maxExtent,manifest.terrain.span)
  const meshes=new Map(manifest.meshes.map(m=>[m.hash,m]))
  let low=Infinity
  for(const node of manifest.nodes){
    if(node.collision!=='floor')continue
    const mesh=meshes.get(node.mesh)
    const matrix=new Matrix4().compose(new Vector3(...node.translation),
      new Quaternion(...node.rotation),new Vector3(...node.scale))
    const bounds=new Box3(new Vector3(...mesh.min),new Vector3(...mesh.max)).applyMatrix4(matrix)
    low=Math.min(low,bounds.min.y)
  }
  if(!Number.isFinite(low))throw Error('未找到可行走的地图网格。')
  return {centerX:0,centerZ:0,width:side,depth:side,baseY:low-side/cells,relief:0,ridge:0,strokes:[]}
}
export async function pack(folder,destination){
  if(!destination?.toLowerCase().endsWith('.directorpack'))throw Error('请指定新 .directorpack 文件')
  const manifest=readExchange(JSON.parse(await readFile(join(folder,'manifest.json'),'utf8')))
  const {nodes,sky,title,terrain}=manifest
  const checked=async (path,digest)=>{
    const data=await readFile(join(folder,path))
    if(sha(data)!==digest)throw Error('摘要不符 '+path)
    return data
  }
  const credits=await checked('credits.json',manifest.creditsSHA256)
  const world=JSON.parse(await checked('world.json',manifest.worldSHA256))
  const files={}
  const props=[],lamps=[],splits=[],baked=[]
  const bodies=new Map(world.nodes.map(n=>[n.id,n.body]))
  const splitCache=new Map(),meshCache=new Map()
  for(const n of nodes){
    const {id,name,mesh,light}=n,position=point(n.translation)
    if(mesh){
      const file=meshPath(mesh)
      const prop={id,name,asset:'glb:'+mesh,position,rotation:rotation(n.rotation),scale:vec(n.scale),
        walkSurface:n.collision==='floor',terrainFollow:false,finishes:[],sockets:[],motion:[],wear:[]}
      const b=bodies.get(id)
      if(b?.kind==='building'&&b.entry&&b.entry!=='closed'){
        if(!splitCache.has(mesh)){
          const parts=splitFloor(bakeUV(await checked(file,mesh)))
          const body=sha(parts.body),floor=sha(parts.floor)
          files[meshPath(body)]=parts.body
          files[meshPath(floor)]=parts.floor
          splitCache.set(mesh,{body,floor})
        }
        const {body,floor}=splitCache.get(mesh),floorId='@floor:'+id
        splits.push({id,original:mesh,body,floor,floorId})
        props.push({...prop,asset:'glb:'+body},
          {...prop,id:floorId,name:name+' · 地台',asset:'glb:'+floor,walkSurface:true})
      }else{
        if(!meshCache.has(mesh)){
          const bytes=bakeUV(await checked(file,mesh))
          const output=sha(bytes)
          files[meshPath(output)]=bytes
          meshCache.set(mesh,output)
          if(output!==mesh)baked.push({original:mesh,output})
        }
        props.push({...prop,asset:'glb:'+meshCache.get(mesh)})
      }
    }
    if(light){
      lamps.push({id,name,position,enabled:true,range:light.distance,color:color(light.color),
        intensity:light.power,previewPowerScale:1,rectangular:light.type==='spot',
        rotation:rotation(n.rotation,true),radius:.087,width:.174,height:.174})
    }
  }
  // Director's full-frame camera uses a 36 x 24 mm sensor with fill gate fit.
  const d=terrain.span
  const view=manifest.cameras.find(c=>!c.view.ortho)?.view??
    {eye:[0,d*.55,d*.72],target:[0,0,0],aspect:16/9,fov:55}
  const canvasWidth=1920,canvasHeight=Math.min(8192,Math.max(1,Math.round(canvasWidth/view.aspect)))
  const gate=Math.min(24,36*canvasHeight/canvasWidth)
  const focal=.5*gate/Math.tan(view.fov*Math.PI/360)
  const focus=Math.hypot(...view.eye.map((v,i)=>v-view.target[i]))
  const shot={id:'map-camera',name:'地图初始机位',start:0,beginsScene:true,keys:[
    {frame:0,position:point(view.eye),aim:point(view.target),focal,focus,aperture:5.6}]}
  const project={version:1,title,fps:24,duration:240,canvasWidth,canvasHeight,actors:[],bodyTakes:[],
    shots:[shot],dialogue:[],importedCast:[],importedMotions:[],boards:[],stageCues:[],contacts:[],
    handoffs:[],combatCues:[],fight:[],props,lamps,
    stage:{set:'Terrain',terrain:stageTerrain(manifest),weather:'Clear',weatherKeys:[],seed:world.seed|0,
      wind:sky.wind,hour:sky.hour,intensity:sky.sun}}
  files['project.director']=strToU8(JSON.stringify(project,null,2))
  files['Credits/Zaojing.txt']=credits
  files['Credits/ZaojingParts.txt']=strToU8(JSON.stringify({splits,baked},null,2))
  // The Director format exposes one pick box per prop. A pick box around
  // the entire house or grass tile is not a usable actor obstacle. Preserve
  // separate wall segments, lintels and markers for the optional stage API.
  // Coordinates here are already in the Director frame. The navigation
  // source stays verbatim, including any marker attachments and region IDs.
  if(manifest.navigationSHA256){
    const bytes=await checked('navigation.json',manifest.navigationSHA256)
    const nav=JSON.parse(bytes)
    const ids=new Set((manifest.markers??[]).map(m=>m.id))
    if(nav.worldId!==manifest.id||nav.markers.length!==ids.size||nav.markers.some(m=>!ids.delete(m.id)))
      throw Error('路线与导出地图或定位点不一致。')
    files['Credits/ZaojingNavigation.txt']=bytes
  }
  const covered=new Set(manifest.obstacles.map(o=>o.id))
  const collision={
    format:'zaojing/director-stage@1',worldId:manifest.id,
    markers:(manifest.markers??[]).map(({id,tags,translation})=>({id,tags,position:point(translation)})),
    objects:props.map(({id,asset,position,rotation,scale,walkSurface})=>({id,asset,position,rotation,scale,walkSurface})),
    missing:nodes.filter(n=>n.collision==='solid'&&!covered.has(n.id)).map(n=>n.id),
    obstacles:manifest.obstacles.map(o=>({id:o.id,round:o.round,yaw:-o.yaw,
      center:point([o.center[0],(o.low+o.high)/2,o.center[1]]),
      size:vec([2*o.half[0],o.high-o.low,2*o.half[1]])})),
  }
  files['Credits/ZaojingStage.txt']=strToU8(JSON.stringify(collision))
  for(const [name,bytes] of Object.entries(files))
    if(name.startsWith('Credits/')&&bytes.length>4*1024**2)throw Error('超过片场单个说明文件的 4 MiB 上限 '+name)
  files['作品说明.txt']=strToU8(['造境导入 '+title,'源文档 SHA-256 '+manifest.worldSHA256,
    '片场自带地形为网格下方的平坦底层，表面高度由地形道具与道路道具提供。',
    '可步入建筑的首层地台单独作为行走表面。移动房屋时请一同移动同名地台。',
    '分段阻挡和标记见 Credits/ZaojingStage.txt。默认路线工具使用整件包围盒，会封住门洞，接入时请使用 ZaojingStage.cs 检验净空。',
    '地形、道路为独立可行走道具。棚灯保留位置、色彩与范围，锥角和曝光需在宿主重新校准。',
    '首个透视机位或按地图跨度创建的初始镜头。参考原图及源工程单独保留。',...manifest.notes].join('\n'))
  files['package.sha256']=strToU8(Object.entries(files).map(([path,data])=>sha(data)+'  '+path+'\n').join(''))
  if(Object.keys(files).length>8192||Object.values(files).reduce((s,d)=>s+d.byteLength,0)>4*1024**3)
    throw Error('超出作品包文件数或容量限制')
  await writeFile(destination,zipSync(files,{level:1}),{flag:'wx'})
  return {props:props.length,lamps:lamps.length,models:Object.keys(files).filter(p=>p.startsWith('Models/')).length}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)
  console.log(await pack(process.argv[2],process.argv[3]))
