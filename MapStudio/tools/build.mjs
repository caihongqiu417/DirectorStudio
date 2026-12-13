import { build } from 'esbuild'
import { access, cp, mkdir, writeFile, readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { z } from 'zod'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { dist, external, root, sdk, web } from '../server/dist.mjs'

const dev=process.argv.includes('--dev')
await mkdir(web,{recursive:true})
if(external){
  // An output on another drive inherits neither this project's ESM scope
  // nor its installed dependencies. Copy just the SDK's two runtime packages.
  await mkdir(sdk,{recursive:true})
  const metadata=dir=>readFile(path.join(dir,'package.json'),'utf8').catch(e=>{if(e.code!=='ENOENT')throw e})
  const scope=JSON.stringify({private:true,type:'module'})
  const prior=await metadata(sdk)
  if(prior===undefined)await writeFile(path.join(sdk,'package.json'),scope,{flag:'wx'})
  else if(prior!==scope)throw Error('目标目录中已有其他 SDK 包，请更换新的 MAP_DIST 目录。')
  for(const name of ['zod','simplex-noise']){
    const from=path.join(root,'node_modules',name),to=path.join(dist,'node_modules',name)
    const existing=await metadata(to)
    if(existing===undefined)await cp(from,to,{recursive:true,force:false,errorOnExist:true})
    else if(existing!==await metadata(from))throw Error(name+' 版本不一致，请更换新的 MAP_DIST 目录。')
  }
}
execFileSync(process.execPath,['node_modules/typescript/bin/tsc','-p','tsconfig.sdk.json','--outDir',sdk],{stdio:'inherit',cwd:root})
const {worldSchema,operations}=await import(pathToFileURL(path.join(sdk,'index.js')).href)
for(const [name,schema] of Object.entries({world:worldSchema,edits:operations}))
  await writeFile(path.join(sdk,name+'.schema.json'),JSON.stringify(z.toJSONSchema(schema,{target:'draft-2020-12',io:'input'}),null,2))
const entries={'traversal-worker':'app/traversal-worker.ts','road-worker':'app/road-worker.ts'}
for(const [key,source] of Object.entries({index:'app/index.tsx',bench:'tests/bench.ts',sequence:'tests/sequence.ts'})){
  if(key!=='index'&&!dev) continue
  if(!await access(path.join(root,source)).then(()=>true,()=>false))continue
  entries[key]=source
  const html=await readFile(path.join(root,'app/index.html'),'utf8')
  await writeFile(path.join(web,key+'.html'),html.replaceAll('index.',key+'.'))
}
await build({entryPoints:entries,absWorkingDir:root,bundle:true,format:'esm',target:'es2022',outdir:web,
  splitting:true,chunkNames:'lib/[name]-[hash]',sourcemap:dev?'external':false,
  minify:!dev,legalComments:'eof',define:{'process.env.NODE_ENV':'"production"'},logLevel:'info'})
