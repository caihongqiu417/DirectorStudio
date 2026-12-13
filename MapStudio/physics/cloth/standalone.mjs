// 用项目已有的 esbuild 解析嵌套 ESM。单文件不访问网络，求解器运行不依赖构建工具。
import { readFileSync,writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { reviewFolder } from './record.mjs'

const template=readFileSync(new URL('./workbench.html',import.meta.url),'utf8')
const html=template.replace(/<script type="module">([\s\S]*?)<\/script>/,(_,contents)=>{
  const result=buildSync({bundle:true,format:'esm',target:'es2022',platform:'browser',charset:'utf8',
    write:false,stdin:{contents,resolveDir:fileURLToPath(new URL('.',import.meta.url))}})
  return '<script type="module">'+result.outputFiles[0].text+'</script>'
})
const output=join(reviewFolder(),'workbench.html')
writeFileSync(output,html)
console.log(output)
