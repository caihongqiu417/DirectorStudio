import {build} from 'esbuild'
import {mkdir,copyFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
await mkdir('dist',{recursive:true})
const options={bundle:true,format:'esm',target:'es2022',legalComments:'eof',charset:'utf8'}
await build({...options,entryPoints:['sdk/author.ts','sdk/document.ts'],outdir:'dist/server',platform:'node',packages:'external',splitting:true})
if(!process.argv.includes('--service')){
  await build({...options,entryPoints:['app/index.tsx'],outfile:'dist/main.js',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},minify:true})
  await copyFile('app/index.html','dist/index.html')
}
