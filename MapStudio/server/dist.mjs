import {isAbsolute,parse,relative,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {registerHooks} from 'node:module'

export const root=fileURLToPath(new URL('..',import.meta.url))
const original=resolve(root,'dist')
const custom=process.env.MAP_DIST
if(custom&&(!isAbsolute(custom)||process.platform==='win32'&&parse(custom).root.length===1))
  throw Error('MAP_DIST 需要绝对目录，例如 C:/ZaojingBuild/run-01。')
export const dist=resolve(custom||original)
export const external=relative(original,dist)!==''
export const sdk=resolve(dist,'sdk')
export const web=resolve(dist,'web')

if(external&&(dist===parse(dist).root||!relative(root,dist)))
  throw Error('MAP_DIST 需要独立输出目录，不能是磁盘根目录或工作台源码目录。')

const preload=process.execArgv.some((arg,i,args)=>{
  const spec=arg==='--import'?args[i+1]:arg.startsWith('--import=')?arg.slice(9):''
  return spec&&(spec.startsWith('file:')?spec:pathToFileURL(spec).href)===import.meta.url
})
if(external&&preload){
  // Older Node-based checks have explicit imports such as ../dist/sdk/index.js.
  // Run them with --import ./server/dist.mjs to use this build. Redirect only
  // file imports inside this project's original SDK, never bare dependencies.
  const from=pathToFileURL(resolve(original,'sdk')).href+'/'
  const to=pathToFileURL(sdk).href+'/'
  registerHooks({resolve(specifier,context,nextResolve){
    if(context.parentURL?.startsWith('file:')&&(specifier.startsWith('.')||specifier.startsWith('file:'))){
      const url=new URL(specifier,context.parentURL).href
      if(url.startsWith(from))return nextResolve(to+url.slice(from.length),context)
    }
    return nextResolve(specifier,context)
  }})
}
