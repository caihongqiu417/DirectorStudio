import { Matrix4 } from 'three'
import { check, decompose, hostPose, matrix, pose, unique, vector } from './space.mjs'
import { digest } from './load.mjs'
import { resolvedProxy } from './proxy.mjs'

// Restricted to the Zaojing importer output. File IDs stay strings (64 bit).
export function unityLayout(text) {
  const transforms=new Map(), byObject=new Map(), items=[]
  function field(s,k) {
    const raw=s.match(new RegExp('^  '+k+': *(.*)$','m'))?.[1]?.trim()
    check(raw!==undefined,'Missing Unity field '+k)
    if (raw.startsWith('"')) return JSON.parse(raw)
    return raw.startsWith("'")?raw.slice(1,-1).replaceAll("''","'"):raw
  }
  const ref=(s,k)=>field(s,k).match(/^\{fileID: (-?\d+)\}$/)?.[1]
  const tuple=(s,k,n=3)=>vector(field(s,k).slice(1,-1).split(',').map(part=>Number(part.split(':')[1])),n)
  for (const block of text.split(/^--- !u!/m)) {
    const [,kind,id]=block.match(/^(\d+) &(-?\d+)\r?\n/)??[]
    if (kind==='4') {
      const local=pose(tuple(block,'m_LocalPosition'),tuple(block,'m_LocalRotation',4),tuple(block,'m_LocalScale'))
      transforms.set(id,{local,parent:ref(block,'m_Father')})
      byObject.set(ref(block,'m_GameObject'),id)
    } else if (kind==='114' && /^  m_EditorClassIdentifier: .*::Zaojing\.ZaojingItem\r?$/m.test(block)) {
      const mesh=field(block,'meshSha256'), type=field(block,'kind')
      if (mesh || type==='marker') items.push({id:field(block,'id'),sourceId:field(block,'sourceId'),
        mesh,collision:field(block,'collision'),object:ref(block,'m_GameObject'),component:id})
    }
  }
  function world(id,depth=0) {
    if (id==='0') return new Matrix4()
    const t=transforms.get(id)
    check(t && depth<128,'Missing Unity parent or cycle '+id)
    return world(t.parent,depth+1).multiply(matrix(t.local))
  }
  check(items.length,'Missing ZaojingItem records')
  return {format:'cine/host@1',host:'unity',records:items.map(i=>({...i,...decompose(world(byObject.get(i.object)))}))}
}

export function bindHost(scene,input) {
  const {host,records}=input
  check(scene.source.kind==='exchange' && input.format==='cine/host@1' && ['unity','unreal'].includes(host),'Expected host records and exchange')
  unique(records,'host')
  const lookup=new Map(records.map(r=>[r.id,r]))
  check(lookup.size===scene.bodies.length+scene.markers.length,'Incomplete host coverage')
  const bodies=scene.bodies.map(b=>{
    const r=lookup.get(b.id)
    check(r && r.sourceId===b.source.id,'Wrong host object '+b.id)
    if (host==='unity') check(r.mesh===b.geometry && r.collision===b.collision,'Unity mesh or collision mismatch '+b.id)
    else {
      check(r.asset?.includes('/M_'+b.geometry.slice(0,16)+'/'),'Unreal mesh path mismatch '+b.id)
      check(r.profile===(b.collision==='none'?'NoCollision':'BlockAll'),'Unexpected collision profile '+b.id)
    }
    return {...b,...hostPose(host,r),source:{...b.source,hostRecord:r.component??r.asset}}
  })
  const markers=scene.markers.map(m=>{
    const r=lookup.get('@marker:'+m.id)
    check(r,'Missing host marker '+m.id)
    return {...m,position:hostPose(host,r).position}
  })
  // Bake host delta onto each *world* obstacle exactly once.
  const byId=new Map(bodies.map(b=>[b.id,b]))
  for (const b of scene.bodies) {
    const out=byId.get(b.id)
    out.proxies=b.proxies.map(p=>resolvedProxy(p,out,b))
  }
  const hostSHA256=digest(JSON.stringify(input))
  return {...scene,bodies,markers,source:{...scene.source,host,hostSHA256},revision:digest(scene.revision+hostSHA256)}
}
