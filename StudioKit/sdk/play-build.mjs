import {createRequire} from 'node:module'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {join,dirname,resolve} from 'node:path'
import {copyFileSync} from 'node:fs'

const here=dirname(fileURLToPath(import.meta.url))
const map=resolve(here,'../../MapStudio')
const require=createRequire(join(map,'package.json'))

export async function bundlePlay(dir=join(here,'dist')){
  const nodes=join(map,'node_modules'),physics=join(map,'physics/node_modules')
  copyFileSync(join(here,'play.mjs'),join(dir,'play.mjs'))
  copyFileSync(join(here,'play.d.mts'),join(dir,'play.d.mts'))
  copyFileSync(join(physics,'@dimforge/rapier3d-compat/LICENSE'),join(dir,'LICENSE-rapier.txt'))
  copyFileSync(join(nodes,'zod/LICENSE'),join(dir,'LICENSE-zod.txt'))
  await require('esbuild').build({
    entryPoints:[join(dir,'play.mjs')],outfile:join(dir,'play-runtime.js'),nodePaths:[physics,nodes],
    platform:'browser',external:['node:fs/promises'],format:'esm',target:'es2022',bundle:true,minify:true,legalComments:'eof'
  })
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)await bundlePlay()
