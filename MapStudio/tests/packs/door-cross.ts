import {autosave, digest, openProject, recover, type Project} from '../../app/files.js'
import {openingPreview} from '../../app/project-layers.js'
import {parseManifest, readPack, previewPack, withOpenings, type Part} from '../../app/packs/index.js'
import {blank, buildNavigation, compile, Session, walk, type Asset, type Compiled, type Node, type XYZ} from '../../sdk/index.js'

const partKey='timber-gate'
const instanceId='market_52'

async function source(){
  const manifest=await (await fetch('/manifest.json')).json()
  const part=parseManifest(manifest).items.find(p=>p.key===partKey)!
  const raw=await (await fetch('/door.glb')).blob()
  return {manifest,part,raw}
}

// Two straight links through the same opening. The saved tea house supplies the
// asset, stable instance ID and pose. A single-piece fixture isolates the lintel
// from the surrounding floor, approach beam and roof.
function measure(site:Compiled,door:Node,radius:number,height:number){
  const [x,,z]=door.position
  const front=z+1.2,back=z-1.2
  const config={radius,height,step:.21,resolution:.08}
  const graph=buildNavigation(site,{
    worldId:site.world.id,markers:[{id:'front',at:[x,front]},{id:'back',at:[x,back]}],
    links:[{id:'through',from:'front',to:'back',twoWay:true}],
  },{mode:'links',...config})
  function crossing(start:number,end:number){
    let feet:XYZ=[x,site.ground.floor([x,start]),start]
    // Same 0.08 m maximum station spacing as the saved route inspection.
    const steps=30
    for(let i=0;i<steps;i++)feet=walk(site,feet,0,(end-start)/steps,radius,config.step,{height})
    const route=start===front?graph.route('front','back'):graph.route('back','front')
    return {walkPass:Math.abs(feet[2]-end)<1e-6,feet,navPass:route!==null,
      width:route?.minWidth??null,headroom:route?.minHeadroom??null}
  }
  return {radius,height,forward:crossing(front,back),reverse:crossing(back,front),rejections:graph.rejections}
}
function probe(project:Project,part:Part){
  const door=project.world.nodes.find(n=>n.id===instanceId)!
  const asset=project.world.assets.find(a=>a.hash===part.sha256)!
  const common=compile(project.world)
  function query(site:Compiled){
    return {boxes:site.obstacles.filter(o=>o.id===door.id),
      walker:measure(site,door,.25,1.8),tall:measure(site,door,.15,2.62)}
  }
  return {id:asset.id,portal:asset.portal??null,pose:door.position,
    common:query(common),workshop:query(withOpenings(common,[part]))}
}
async function archive(filename:string){
  const blob=await (await fetch('/'+filename)).blob()
  return openProject(new File([blob],filename))
}
function single(asset:Asset,node:Node,media:Project['media']){
  const session=new Session(blank('单件门洞对照',347,'cross_door'))
  const p=session.propose([{op:'asset',asset},{op:'insert',node}],'复测同一门洞')
  return {world:session.approve(p.id),media:new Map([[asset.hash,media.get(asset.hash)!]])}
}
export async function capture(){
  const {manifest,part,raw}=await source()
  const first=await archive('market.zaojing'),reopened=await archive('market-reopened.zaojing')
  const approved=await archive('approved.zaojing'),publicReopened=await archive('recovered.zaojing')
  const migration=openingPreview(first)
  const node=first.world.nodes.find(n=>n.id===instanceId)!
  const asset=first.world.assets.find(a=>a.hash===part.sha256)!
  const reloadedAsset=reopened.world.assets.find(a=>a.hash===part.sha256)!
  const reopenedNode=reopened.world.nodes.find(n=>n.id===node.id)!
  const firstBlob=first.media.get(part.sha256)!,reopenedBlob=reopened.media.get(part.sha256)!
  const legacy=single(asset,node,first.media)
  const newPack=await readPack({...manifest,items:manifest.items.filter((p:Part)=>p.key===part.key)},new Map([[part.file,raw]]))
  const session=new Session(blank('单件门洞对照',347,'cross_door'))
  const preview=previewPack(session,new Map(),newPack)
  session.approve(preview.proposal!.id)
  session.approve(session.propose([{op:'insert',node}],'放回同一位置').id)
  const imported={world:session.world,media:preview.media!}
  await autosave(imported.world,imported.media)
  const [width,height]=part.portal!
  const declared=single({...asset,portal:{width:width/part.size[1],height:height/part.size[1]}},node,first.media)
  return {
    key:part.key,glbSHA256:await digest(await raw.arrayBuffer()),
    sourceSHA256:await digest(await firstBlob.arrayBuffer()),reopenedSHA256:await digest(await reopenedBlob.arrayBuffer()),
    archivedWorldEqual:JSON.stringify(first.world)===JSON.stringify(reopened.world),
    publicArchive:{
      restoredTypes:migration.count,
      matchesCandidate:JSON.stringify(migration.project.world)===JSON.stringify(approved.world),
      worldsEqual:JSON.stringify(approved.world)===JSON.stringify(publicReopened.world),
      recoveredHash:await digest(await publicReopened.media.get(part.sha256)!.arrayBuffer()),
      approved:probe(approved,part),recovered:probe(publicReopened,part),
    },
    bounds:asset.bounds,declaredM:part.portal,
    archivedFull:probe(first,part),reopenedFull:probe(reopened,part),
    legacy:probe(legacy,part),legacyReopened:probe(single(reloadedAsset,reopenedNode,reopened.media),part),
    declared:probe(declared,part),imported:probe(imported,part),
  }
}
export async function reopenSaved(){
  const saved=(await recover())!
  const manifest=await (await fetch('/manifest.json')).json()
  const part=parseManifest(manifest).items.find(p=>p.key===partKey)!
  return {hash:await digest(await saved.media.get(part.sha256)!.arrayBuffer()),result:probe(saved,part)}
}
