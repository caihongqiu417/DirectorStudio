import {build} from 'esbuild'
import {createServer} from 'node:http'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
export const out=join(homedir(),'Documents','SkillStudioDev','contrib','motionlab')
await mkdir(out,{recursive:true})
const code=(await build({entryPoints:[new URL('preview.ts',import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/i,'')],bundle:true,format:'esm',write:false})).outputFiles[0].contents
const html='<meta charset=utf-8><title>青绢 · 表演复看</title><style>body{background:#333544;color:white;font:16px sans-serif}canvas{display:block}button,input{margin:4px;padding:6px}</style><output></output><script type=module src=/preview.js></script>'
export const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/preview.js'?'text/javascript':'text/html;charset=utf-8');res.end(req.url==='/preview.js'?code:html)})
await new Promise((ok,fail)=>server.once('error',fail).listen(49163,'127.0.0.1',ok))
console.log('http://127.0.0.1:49163')
