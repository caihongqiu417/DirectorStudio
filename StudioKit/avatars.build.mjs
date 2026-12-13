import {build} from '../MapStudio/node_modules/esbuild/lib/main.js'
import {fileURLToPath} from 'node:url'
const at=name=>fileURLToPath(new URL(name,import.meta.url))

// Both workbenches and the GLTF loader must construct objects with the
// map renderer's own THREE classes. Keep each invocation in its own scope.
await build({
  entryPoints:[at('actors.js')],outfile:at('avatars.js'),
  bundle:true,format:'iife',globalName:'performers',target:'es2022',minify:true,legalComments:'eof',
  banner:{js:'export async function actors(mapThree,scene,npcBytes,skillBytes){'},
  footer:{js:'return performers.actors(mapThree,scene,npcBytes,skillBytes)\n}'},
  alias:{'three/addons':at('../MapStudio/node_modules/three/examples/jsm')},
  plugins:[{
    name:'map-three',
    setup(ctx){
      ctx.onResolve({filter:/^three$/},()=>({path:'three',namespace:'host'}))
      ctx.onLoad({filter:/.*/,namespace:'host'},()=>({contents:'module.exports = mapThree'}))
    }
  }]
})
