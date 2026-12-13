import {copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname, join, relative, resolve, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {bundlePlay} from './play-build.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')
const source = path => join(root,path)
const read = file => readFileSync(file,'utf8')
const json = file => JSON.parse(read(file))
const folders = dir => readdirSync(dir,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>e.name).sort()
const mapRequire = createRequire(source('MapStudio/package.json'))
const ts = mapRequire('typescript')
const dist = join(here,'dist')
const stage = mkdtempSync(join(here,'.stage-'))
const out = path => join(stage,path)
const mkdir = path => mkdirSync(dirname(path), {recursive:true})
function put(path, text) {
  mkdir(out(path))
  writeFileSync(out(path), text)
}
function copy(path, dst) {
  mkdir(out(dst))
  copyFileSync(source(path),out(dst))
}
const paths = {}
function expose(name,path) {
  const types = path.replace(/\.mjs$/,'.d.mts').replace(/\.js$/,'.d.ts')
  if (paths[name]) throw Error('Duplicate SDK entry '+name)
  paths[name] = {types:'./'+types,import:'./'+path}
}
function wrapper(name,path,text) {
  expose(name,path)
  put(path,text)
  put(path.replace(/\.mjs$/,'.d.mts'),text)
}
const namespace = (name,path) => 'export * as '+name+' from \'./'+path+'\'\n'
const title = s => s.replace(/-(.)/g,(_,c)=>c.toUpperCase())

function emit(files,options) {
  const program = ts.createProgram(files,options)
  const result = program.emit()
  const errors = result.emitSkipped ? ts.getPreEmitDiagnostics(program) : result.diagnostics
  if (errors.length) throw Error(ts.formatDiagnostics(errors,{
    getCanonicalFileName:n=>n,getCurrentDirectory:()=>root,getNewLine:()=>'\n'
  }))
}
function compile(folder,destination,entries) {
  const dir = source(folder)
  const cfg = ts.readConfigFile(join(dir,'tsconfig.json'),ts.sys.readFile)
  if (cfg.error) throw Error(cfg.error.messageText)
  const parsed = ts.parseJsonConfigFileContent(cfg.config,ts.sys,dir)
  emit(entries.map(p=>join(dir,p+'.ts')),{
    ...parsed.options, rootDir:dir, outDir:out(destination), declaration:true, noEmitOnError:true,
    types:['node'], typeRoots:[join(dir,'node_modules/@types')]
  })
  // Bundler resolution also accepts extensionless relative imports. Node's ESM
  // loader and NodeNext declarations need the same fully qualified file names.
  const base = out(destination)
  for (const file of readdirSync(base,{recursive:true})) {
    if (!file.endsWith('.js') && !file.endsWith('.d.ts')) continue
    const path = join(base,file)
    const raw = read(path)
    const updated = raw.replace(/(\bfrom\s*|\bimport\s*\(?\s*)(["'])(\.\.?\/[^"']+)\2/g,(s,start,q,id)=>{
      const target = join(dirname(path),id)
      if (id.endsWith('.json') && file.endsWith('.js')) return s+" with {type:'json'}"
      if (/\.m?js$/.test(id)) return s
      const suffix = existsSync(target+'.js') ? '.js' : existsSync(join(target,'index.js')) ? '/index.js' : ''
      return start+q+id+suffix+q
    })
    if (raw!==updated) writeFileSync(path,updated)
  }
}
const js = new Set()
function copyModule(folder,dest,relativePath) {
  const path = join(dest,relativePath)
  if (js.has(path)) return
  if (!path.startsWith(dest+sep)||!path.endsWith('.mjs')) throw Error('Out-of-scope import '+path)
  js.add(path)
  let text=read(source(join(folder,relativePath)))
  if (path===join('physics','scene','load.mjs')) {
    // A standalone SDK can always resolve the copy of the map compiler it ships.
    if (!text.includes('async function worldSDK()')) throw Error('Check scene loader integration')
    text=text.replace(/import \{ existsSync \} from 'node:fs'\r?\n/,'')
      .replace(/async function worldSDK\(\) \{[\s\S]*?\n\}/,
        "function worldSDK() { return import('../../map/sdk/index.js') }")
    if (text.includes('@director-studio/world-sdk')) throw Error('Private SDK reference')
  }
  if (path===join('physics','index.mjs')) {
    text=text.replace("import * as cloth from './cloth/index.mjs'","import * as cloth from './cloth/public.mjs'")
  }
  put(path,text)
  for (const {fileName:id} of ts.preProcessFile(text,true,true).importedFiles) {
    if (id.startsWith('.') && id.endsWith('.mjs')) copyModule(folder,dest,join(dirname(relativePath),id))
  }
}
function addJS(name,folder,dest,file) {
  expose('./'+name,dest+'/'+file)
  copyModule(folder,dest,file)
}

async function build() {
  const mapEntries = new Set(['sdk/index'])
  let map = "export * from './sdk/index.js'\n"
  for (const name of folders(source('MapStudio/sdk'))) {
    const file = name==='assembly' ? 'sdk/assembly-query' : 'sdk/'+name+'/index'
    mapEntries.add(file)
    expose('./map/'+name,'map/'+file+'.js')
    map+=namespace(title(name),file+'.js')
  }
  // Modules whose public names overlap remain independent package subpaths.
  const branches = {
    'bay-home':['edit'], 'frontier-grid':['build','grid','rules','recipe','mesh','models','slot-identity'],
    'lane-valley':['plan','measure'], minisets:['sdk'], 'ridge-village':['recipe','assets','mesh','needles'],
    'sketch-blocks':['blocks','bevel','court','court-curves','curve','curve-smooth','floor-index','floor-path','ink','mass','mass-clip','pitches','roof','stair-walk','stairs'],
    'surface-play':['layers','painting','receivers','publish'],
    'works-loop':['author','flow','walking','kit']
  }
  for (const [branch,files] of Object.entries(branches)) {
    const prefix='experiments/'+branch
    let body=''
    for (const file of files) {
      mapEntries.add(prefix+'/'+file)
      expose('./map/'+prefix+'/'+file,'map/'+prefix+'/'+file+'.js')
      body+=namespace(title(file),file+'.js')
    }
    wrapper('./map/'+prefix,'map/'+prefix+'/index.mjs',body)
  }
  for (const file of ['neural/reprojection/history','app/files','app/project-layers','app/travel-points']) {
    mapEntries.add(file)
    expose('./map/'+file,'map/'+file+'.js')
  }
  for (const file of ['lookdev/index','lookdev/sky','assembly/index',
    ...['solver','mounts','fixtures','spatial'].map(name=>'lookdev/local-light/'+name)]) {
    mapEntries.add('renderer/'+file)
    const key=file.startsWith('assembly') ? 'renderer/assembly' : file.replace(/\/index$/,'')
    expose('./map/'+key,'map/renderer/'+file+'.js')
  }
  for (const file of readdirSync(source('MapStudio/sdk')).filter(f=>f.endsWith('.ts'))) {
    const key=file.slice(0,-3)
    mapEntries.add('sdk/'+key)
    expose('./map/sdk/'+key,'map/sdk/'+key+'.js')
  }
  console.log('MapStudio')
  compile('MapStudio','map',[...mapEntries])
  wrapper('./map','map/index.mjs',map)
  const {tsImport} = mapRequire('tsx/esm/api')
  const module = await tsImport('../../MapStudio/sdk/index.ts',import.meta.url)
  const z = mapRequire('zod')
  for (const [name,schema] of [['world',module.worldSchema],['edits',module.operations]]) {
    const file='map/'+name+'.schema.json'
    put(file,JSON.stringify(z.toJSONSchema(schema,{target:'draft-2020-12',io:'input'}),null,2)+'\n')
    paths['./map/'+name+'.schema.json']='./'+file
  }
  paths['./map/schema']=paths['./map/world.schema.json']

  const skills = ['sdk/index']
  let skill = "export * from './sdk/index.js'\nexport * from '../runtime.mjs'\n"
  for (const name of folders(source('SkillStudio/contrib'))) {
    const file = 'contrib/'+name+'/index'
    if (!existsSync(source('SkillStudio/'+file+'.ts'))) continue
    skills.push(file)
    expose('./skill/'+name,'skill/'+file+'.js')
    if (['score','music','soundfx','mixlab','effectkit','performance'].includes(name))
      skill+=namespace(title(name),file+'.js')
  }
  for (const file of readdirSync(source('SkillStudio/sdk')).filter(f=>f.endsWith('.ts'))) {
    const key=file.slice(0,-3)
    skills.push('sdk/'+key)
    expose('./skill/sdk/'+key,'skill/sdk/'+key+'.js')
  }
  for (const file of ['motion/index','motion/service/index','vfx/index']) {
    skills.push(file)
    expose('./skill/'+file.replace(/\/index$/,''),'skill/'+file+'.js')
  }
  for (const file of ['generator','forms','light','material','ink'].map(n=>'vfx/'+n)
    .concat(['attachments','aura','chainPose','contactFx','impactSound','inkStrike','patterns','props','range','soundtrack','strikeFx'].map(n=>'app/'+n))
    .concat(['gesture/camera','gesture/ink-author','gesture/ink-playback','gesture/ink-select','brush/contours','brush/sketch','brush/stage',
      'effectkit/ink-host','effectkit/ink','effectkit/display','score/ink-bridge','score/timeline','score/schedule','score/readings',
      'performance/chain','performance/screen','music/timeline','music/wav','mixlab/transport'].map(n=>'contrib/'+n))) {
    skills.push(file)
    expose('./skill/'+file.replace(/^contrib\//,''),'skill/'+file+'.js')
  }
  console.log('SkillStudio')
  compile('SkillStudio','skill',skills)
  wrapper('./skill','skill/index.mjs',skill)
  copy('SkillStudio/public/runtime.wasm','runtime.wasm')
  paths['./runtime.wasm']='./runtime.wasm'
  paths['./skill/runtime.wasm']='./runtime.wasm'
  for (const file of ['runtime.mjs','runtime.d.mts']) copy('StudioKit/sdk/'+file,file)
  expose('./runtime','runtime.mjs')

  let npc="export * from './sdk/index.mjs'\n"
  for (const file of readdirSync(source('NpcSandbox/sdk')).sort()) {
    if (!file.endsWith('.mjs')) continue
    const name=file.slice(0,-4)
    addJS('npc/'+name,'NpcSandbox','npc','sdk/'+file)
    if (name!=='index') npc+=namespace(title(name),'sdk/'+file)
  }
  for (const file of ['action','audio','arc-fx','battle-camera','boots','cloth','face','kinetics','lens','rain',
    'score','set','sorcery','ward','hero/facial','hero/inlay','hero/mantle','hero/regalia','hero/tailor']) {
    if (existsSync(source('NpcSandbox/app/'+file+'.mjs'))) addJS('npc/render/'+file,'NpcSandbox','npc','app/'+file+'.mjs')
  }
  wrapper('./npc','npc/index.mjs',npc)
  addJS('bridge','StudioBridge','bridge','index.mjs')
  const physics='MapStudio/physics'
  js.add(join('physics','cloth','public.mjs'))
  put('physics/cloth/public.mjs',"export * from './index.mjs'\nexport * from './stage.mjs'\n")
  addJS('physics',physics,'physics','index.mjs')
  for (const dir of ['actors','cloth','core','environment','grasp','rigid','scene']) {
    for (const file of readdirSync(source(physics+'/'+dir),{recursive:true}).sort()) {
      if (!/(^|[\\/])index\.mjs$/.test(file)) continue
      const part=dir+'/'+file.replaceAll('\\','/')
      addJS('physics/'+part.slice(0,-10),physics,'physics',part)
    }
  }
  paths['./physics/cloth']={types:'./physics/cloth/public.d.mts',import:'./physics/cloth/public.mjs'}
  for (const file of ['cloth/stage','actors/workbench/model','core/release','core/take','core/studio/edit',
    'core/studio/bake','core/screen/geometry','grasp/bridge','scene/preview']) {
    addJS('physics/'+file,physics,'physics',file+'.mjs')
  }
  copy(physics+'/scene/preview.html','physics/scene/preview.html')
  copy('StudioKit/sdk/project.mjs','project.mjs')
  copy('StudioKit/sdk/project.d.mts','project.d.mts')
  expose('./project','project.mjs')
  console.log('NPC / physics / bridge / project')
  emit([...js].map(out),{
    allowJs:true,checkJs:false,declaration:true,emitDeclarationOnly:true,skipLibCheck:true,
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
    rootDir:stage,outDir:stage,types:[],noEmitOnError:true
  })
  // TypeScript infers only defaulted properties for JS options initialized to {}.
  // Restore the omitted fields so strict NodeNext users can use these APIs.
  function declaration(file,marker,replacement){
    const path=file+'.d.mts'
    const text=read(out(path))
    if (!text.includes(marker)) throw Error('Review inferred declaration: '+file)
    put(path,text.replaceAll(marker,replacement))
  }
  declaration('npc/sdk/index','signal: any;', 'signal?: AbortSignal;')
  declaration('npc/sdk/kinetics','time?: number;', 'time?: number;\n    step?: {load?:number; catchStep?:number; phase?:number; distance?:number};')
  declaration('physics/scene/load','catalog?: {};','catalog?: Record<string, unknown>;\n    exchangePath?: string;\n    sdk?: {readWorld: Function; compile: Function};')
  declaration('physics/scene/replay','start?: number;','start?: number;\n    host?: any;\n    liveAt?: (tick:number) => any[];')
  declaration('physics/rigid/index','...config }?: {}','...config }?: { backend?: (options: any) => any; [key:string]:unknown }')
  declaration('physics/core/bind/index','tracks?: any[];','scene: any;\n    layer?: any;\n    tracks?: any[];')
  declaration('physics/core/grade/index','seconds?: number;','sample: (point:number[])=>any;\n    floor:number;\n    rig:{heel:number;toe:number};\n    fps:number;\n    seconds?: number;')
  declaration('physics/core/placement/index','offset?: number[];', 'id: string;\n    offset?: number[];')
  declaration('physics/core/placement/mixed/terrain/index','frame?: {','ids?: string[];\n    frame?: {')
  declaration('physics/core/index','sample?: () => {};','sample?: (tick:number) => object;')
  await bundlePlay(stage)
  for(const name of ['habitat','interaction-panel','wind-view','foley-view','field-view','canopy-view',
    'stance-view','groundprint-view','surface-view'])copy('StudioKit/'+name+'.js','views/'+name+'.js')
  copy('StudioKit/interaction-panel.css','views/interaction-panel.css')
  copy('StudioKit/sdk/habitat.d.ts','views/habitat.d.ts')
  expose('./habitat','views/habitat.js')
  paths['./interaction-panel.css']='./views/interaction-panel.css'
  expose('./play','play.mjs')
  paths['./play-runtime.js']={types:'./play.d.mts',import:'./play-runtime.js'}
  wrapper('.','index.mjs',['map','npc','physics','skill','bridge'].map(name=>namespace(name,name+'/index.mjs')).join('')
    +"export * from './runtime.mjs'\nexport * from './project.mjs'\nexport * from './play.mjs'\n")
  for (const [name,p] of Object.entries(paths)) {
    for (const file of typeof p==='string' ? [p] : Object.values(p))
      if (!existsSync(out(file))) throw Error('Missing '+name+': '+file)
  }
  const deps = json(source('MapStudio/package.json'))
  const manifest = {
    name:'@director-studio/sdk',version:'0.2.0',type:'module',engines:{node:'>=22.16'},
    main:'./index.mjs',types:'./index.d.mts',exports:paths,
    dependencies:{...json(source(physics+'/package.json')).dependencies,
      zod:deps.dependencies.zod,'simplex-noise':deps.dependencies['simplex-noise'],
      'three-mesh-bvh':deps.dependencies['three-mesh-bvh'],'@dgreenheck/ez-tree':deps.dependencies['@dgreenheck/ez-tree'],
      '@types/node':deps.devDependencies['@types/node'],'@types/three':deps.devDependencies['@types/three']}
  }
  put('package.json',JSON.stringify(manifest,null,2)+'\n')
  copy('StudioKit/sdk/README.md','README.md')
  copy('StudioKit/sdk/rehearsal.mjs','examples/rehearsal.mjs')
  copy('StudioKit/sdk/footsteps.mjs','examples/footsteps.mjs')
  put('ENTRIES.md','# @director-studio/sdk\n\n'+Object.keys(paths).sort().map(k=>'- '+(k==='.'?manifest.name:manifest.name+k.slice(1))).join('\n')+'\n')
  rmSync(dist,{recursive:true,force:true})
  renameSync(stage,dist)
  console.log(dist,Object.keys(paths).length+' entries')
}

try { await build() }
finally { rmSync(stage,{recursive:true,force:true}) }
