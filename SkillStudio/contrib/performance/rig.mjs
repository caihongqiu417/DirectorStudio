import {readFile} from 'node:fs/promises'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {join} from 'node:path'
import {bundle,out,motion} from './build.mjs'
import {pathToFileURL} from 'node:url'
export async function rigModule(variant){
  const outfile=join(out,'rig-'+variant+'.mjs')
  await bundle('contrib/performance/probe.mjs',variant,{outfile,platform:'node',external:[],plugins:[
    // Node 在单独的输出目录加载时必须共用同一个 Three 模块。
    motion(variant),
    {name:'local-three',setup(b){b.onResolve({filter:/^three($|\/)/},({path})=>({path:import.meta.resolve(path),external:true}))}}
  ]})
  return import(pathToFileURL(outfile))
}
export async function gltf(id) {
  const raw=await readFile('public/actors/'+id+'.glb')
  const len=raw.readUInt32LE(12)
  const json=JSON.parse(raw.toString('utf8',20,20+len))
  for(const m of json.materials){
    delete m.pbrMetallicRoughness.baseColorTexture
    delete m.pbrMetallicRoughness.metallicRoughnessTexture
    delete m.normalTexture
  }
  raw.write(JSON.stringify(json).padEnd(len),20,len)
  return new GLTFLoader().parseAsync(Uint8Array.from(raw).buffer,'')
}
