import {build} from 'esbuild'
import {readFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'

export const studio=fileURLToPath(new URL('../../',import.meta.url))
export const out=join(homedir(),'Documents/SkillStudioDev/contrib/performance')
await mkdir(out,{recursive:true})
process.env.TEMP=process.env.TMP=out
process.chdir(studio)
// 仅在独立构建中换入口，保留原文件以及宿主的多发、鞋底、挂点和导入处理。
export function motion(variant){
  return {name:'motion-select',setup(b){
    b.onLoad({filter:/[\\/]motion[\\/]index\.ts$/},async({path})=>{
      const src=await readFile(path,'utf8')
      const code=src.replace(/import\s*\{[^{}]*(?:rangerMotion|enhancedMotion)[^{}]*\}\s*from\s*['"](?:\.\/ranger|\.\.\/contrib\/performance(?:\/index)?)(?:\.js)?['"]/, (s)=>{
        const alias=s.includes(' as rangerMotion')||s.includes('{ rangerMotion')||s.includes('{rangerMotion')?'rangerMotion':'enhancedMotion'
        return variant==='before' ? "import {rangerMotion as "+alias+"} from './ranger'"
          : "import {enhancedMotion as "+alias+"} from '../contrib/performance/index'"
      })
      if(!code.includes(' as rangerMotion')&&!code.includes(' as enhancedMotion'))throw Error('请检查宿主动作接线')
      return {contents:code,loader:'ts'}
    })
  }}
}
export const bundle=(entry,variant,options={})=>build({
  entryPoints:[entry],bundle:true,format:'esm',target:'es2022',charset:'utf8',plugins:[motion(variant)],
  jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},...options
})
