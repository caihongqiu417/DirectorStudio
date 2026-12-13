// node export.mjs <project> [--exchange path] [--layer json] [--host unity|unreal]
//                  [--layout Layout.unity|host.json] [--catalog json] [--preview id]
import {readFile,writeFile,mkdtemp,open} from 'node:fs/promises'
import {parseArgs} from 'node:util'
import {join} from 'node:path'
import {loadScene,makeLayer,unityLayout,bindHost,replay,sceneJSON} from './index.mjs'
import {previewHTML} from './preview.mjs'
import {check} from './space.mjs'

const opts=Object.fromEntries(['exchange','layer','host','layout','catalog','preview'].map(k=>[k,{type:'string'}]))
const {positionals,values:v}=parseArgs({options:opts,allowPositionals:true})
const dir=process.env.MAP_DIST
check(dir && /^[cC]:[\\/]/.test(dir),'Set MAP_DIST on C:')
check(positionals.length===1,'Supply one .director, .directorpack, .zaojing, world.json or exchange')
check(!v.host || ['unity','director','unreal'].includes(v.host),'Invalid replay host')
const text=async path=>(await readFile(path,'utf8')).replace(/^\uFEFF/,'')
const json=async path=>JSON.parse(await text(path))
let scene=await loadScene(positionals[0],{exchangePath:v.exchange,catalog:v.catalog?await json(v.catalog):{}})
if (v.layout) scene=bindHost(scene,v.layout.endsWith('.unity')?unityLayout(await text(v.layout)):await json(v.layout))
const layer=v.layer?await json(v.layer):makeLayer(scene)
const output=await mkdtemp(join(dir,'scene-'))
const frames=[]
const file=await open(join(output,'frames.ndjson'),'wx')
try {
  for (const f of replay(scene,{layer,host:v.host})) {
    await file.writeFile(JSON.stringify(f)+'\n')
    if (v.preview && f.bodies) frames.push({tick:f.tick,bodies:f.bodies.filter(b=>b.id===v.preview)})
  }
} finally { await file.close() }
const save=(name,data)=>writeFile(join(output,name),data,{flag:'wx'})
await save('scene.json',sceneJSON(scene))
await save('layer.json',JSON.stringify(layer,null,2))
if (v.preview) await save('preview.html',await previewHTML(scene,v.preview,frames,layer))
console.log(output,scene.bodies.length,'bodies',scene.duration??1,'frames',scene.warnings)
