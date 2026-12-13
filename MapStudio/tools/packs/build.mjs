import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { encode, hash } from './geometry.mjs'

if(!process.argv[2])throw Error('Provide a private output folder')
const out=resolve(process.argv[2]),cache=join(out,'cache')
const materials=JSON.parse(readFileSync(join(cache,'materials.json'),'utf8'))
const kit=JSON.parse(readFileSync(new URL('../../data/packs/kit.json',import.meta.url),'utf8'))
for(const [id,settings] of Object.entries(kit.materials))Object.assign(materials[id],settings)
const items=[],profiles={}
const license='项目原创几何 · 贴图 CC0-1.0'
const redistribution='本项目可使用、修改并随作品或素材包分发原创几何。第三方贴图可独立再分发及商用，无署名要求。'
const axes='RH +Y up +Z front'
for(const {id:pack,label,pitchM} of kit.packs){
  const author=(await import('./'+pack+'.mjs'))[pack]
  const source='tools/packs/'+pack+'.mjs'
  const sourceBytes=readFileSync(new URL('./'+pack+'.mjs',import.meta.url))
  const stats=profiles[pack]={label,pitchM,count:0,triangles:0,bytes:0}
  author((slug,name,tags,draw,meta={})=>{
    const key=pack+'-'+slug,file=key+'.glb'
    if(!/^[a-z0-9-]+$/.test(key)||items.some(i=>i.key===key))throw Error('Invalid key '+key)
    try{
      const {bytes,triangles,shift,originalSize,textures}=encode(draw,cache,materials)
      const item={key,file,pack,name,tags:[label,...tags],source:source+'#'+slug,sourceHash:hash(sourceBytes),
        sourcePage:'sources.html#'+key,author:'Codex（造境项目原创）',license,redistribution,sha256:hash(bytes),bytes:bytes.length,
        originalSize,size:originalSize.map(x=>+x.toFixed(6)),correction:{translationM:shift,rotationDeg:[0,0,0],scale:1},
        triangles,textures,...meta}
      if(items.some(i=>i.sha256===item.sha256))throw Error('Duplicate GLB')
      writeFileSync(join(out,file),bytes)
      items.push(item)
      stats.count++
      stats.bytes+=bytes.length
      stats.triangles+=triangles
    }catch(e){throw Error(key,{cause:e})}
  })
}
const used=Object.fromEntries(items.flatMap(i=>i.textures).map(t=>[t,materials[t]]))
const manifest={format:'zaojing/parts@1',units:'m',axes,profiles,materials:used,items}
const save=(name,doc)=>writeFileSync(join(out,name),JSON.stringify(doc,null,2)+'\n')
save('manifest.json',manifest)
for(const pack of Object.keys(profiles)){
  const selected=items.filter(i=>i.pack===pack)
  const subset=Object.fromEntries(selected.flatMap(i=>i.textures).map(t=>[t,materials[t]]))
  save(pack+'.json',{...manifest,profiles:{[pack]:profiles[pack]},materials:subset,items:selected})
}
console.table(profiles)
