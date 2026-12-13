import {execFileSync} from 'node:child_process'
import {copyFileSync,existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'

const here=dirname(fileURLToPath(import.meta.url))
const dist=join(here,'dist')
const tarDir=here
const npm=process.env.npm_execpath || join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')
const env={...process.env,NODE_PATH:'',NODE_OPTIONS:'',RIGID_HOME:''}
function run(cwd,args,output='inherit'){
  return execFileSync(process.execPath,args,{cwd,stdio:output,encoding:'utf8',env})
}
if(!existsSync(join(dist,'package.json')))run(here,['build.mjs'])
const [packed]=JSON.parse(run(dist,[npm,'pack','--json','--ignore-scripts','--pack-destination',tarDir],'pipe'))
const file=join(tarDir,packed.filename)
console.log(file,packed.entryCount+' files',packed.size+' bytes')
const client=mkdtempSync(join(here,'.client-'))
try {
  const write=(name,content)=>writeFileSync(join(client,name),content)
  write('package.json',JSON.stringify({type:'module',private:true,name:'standalone-test',version:'0.0.0'}))
  run(client,[npm,'install','--ignore-scripts','--no-fund','--no-audit','--prefer-offline',file])
  const manifest=JSON.parse(readFileSync(join(client,'node_modules/@director-studio/sdk/package.json'),'utf8'))
  const imports=Object.entries(manifest.exports).filter(([,p])=>typeof p!=='string')
    .map(([name])=>manifest.name+name.slice(1))
  const web=['/map/renderer/assembly','/map/lookdev/local-light/spatial'].map(s=>manifest.name+s)
  write('entries.json',JSON.stringify(imports.filter(s=>!web.includes(s))))
  copyFileSync(join(here,'smoke.mjs'),join(client,'smoke.mjs'))
  // Reject accidental runtime imports from a checkout, NODE_PATH or another install.
  const isolated=['--permission','--allow-fs-read='+client,'--allow-fs-write='+client]
  run(client,[...isolated,'smoke.mjs'])
  copyFileSync(join(client,'node_modules/@director-studio/sdk/examples/rehearsal.mjs'),join(client,'rehearsal.mjs'))
  run(client,[...isolated,'rehearsal.mjs'])
  run(client,[...isolated,'node_modules/@director-studio/sdk/examples/footsteps.mjs'])
  write('consumer.mts',imports.map((path,i)=>'import * as pkg'+i+' from '+JSON.stringify(path)).join('\n')+
    '\n'+readFileSync(join(here,'consumer.mts'),'utf8'))
  run(client,[resolve(here,'../../MapStudio/node_modules/typescript/bin/tsc'),'--strict',
    '--target','ES2022','--module','NodeNext','--lib','ES2023,DOM,DOM.Iterable','--noEmit','consumer.mts'])
  console.log('TypeScript / NodeNext OK')
  if (process.argv.includes('--browser')) {
    const {verifyBrowser}=await import('./verify-browser.mjs')
    await verifyBrowser(client,web)
  } else console.log('Browser renderer checks require --browser')
  console.log('SHA256 '+createHash('sha256').update(readFileSync(file)).digest('hex'))
} finally {
  rmSync(client,{recursive:true,force:true,maxRetries:3})
}
