import {build} from 'esbuild'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
const dir=resolve(process.env.LANDFORM_DIR??join(homedir(),'Documents','ZaojingReview','landform-'+Date.now()))
await mkdir(dir,{recursive:true})
const result=await build({entryPoints:['app/landform/editor.ts'],bundle:true,platform:'browser',format:'iife',target:'es2022',minify:true,write:false})
const html=await readFile('app/landform/index.html','utf8')
const output=join(dir,'山路试画.html')
await writeFile(output,html.replace('/*ENTRY*/',()=>result.outputFiles[0].text.replaceAll('</script','<\\/script')))
console.log(output)
