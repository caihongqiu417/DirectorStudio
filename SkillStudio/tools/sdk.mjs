import {readFile,writeFile,copyFile,mkdir,readdir} from 'node:fs/promises'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const {version,dependencies}=JSON.parse(await readFile('package.json','utf8'))
// Optional output matches tsc --outDir, so a clean package can be built outside the checkout.
const out=resolve(process.argv[2]??'dist/sdk-package')
const entry=name=>({types:'./'+name+'.d.ts',import:'./'+name+'.js'})
// Subpaths stay independent ESM graphs. Importing the SDK root never loads their implementations.
const extensions=['score','music','soundfx','effectkit','mixlab']
const manifest={name:'@skillstudio/sdk',version,type:'module',private:true,
  main:'./sdk/index.js',types:'./sdk/index.d.ts',
  exports:{'.':entry('sdk/index'),
    ...Object.fromEntries(extensions.map(name=>['./'+name,entry('contrib/'+name+'/index')])),
    './runtime.wasm':'./runtime.wasm'},
  dependencies:{zod:dependencies.zod,fflate:dependencies.fflate}}
await writeFile(join(out,'package.json'),JSON.stringify(manifest,null,2))
await copyFile('public/runtime.wasm',join(out,'runtime.wasm'))
// Ship the same source tree as the emitted modules, including transitive dependencies.
// The editor, renderer, recordings and test runners are intentionally outside this tree.
for(const file of await readdir(out,{recursive:true})){
  if(!file.endsWith('.d.ts'))continue
  const src=file.slice(0,-5)+'.ts'
  const destination=join(out,'src',src)
  await mkdir(dirname(destination),{recursive:true})
  await copyFile(src,destination)
}
await writeFile(join(out,'src/tsconfig.json'),JSON.stringify({
  compilerOptions:{target:'ES2022',lib:['ES2023','DOM','DOM.Iterable'],module:'NodeNext',strict:true,types:[],noEmit:true},
  include:['**/*.ts']
},null,2))
await copyFile('contrib/score/TYPES.md',join(out,'src/contrib/score/TYPES.md'))
const readme=await readFile('sdk/README.md','utf8')
await writeFile(join(out,'README.md'),readme+`
## 按帧编排

从 \`@skillstudio/sdk/score\` 导入 \`compileScore\`、\`fromProject\` 和 \`captureMotion\`。作品帧从 0 开始。
在包目录运行 \`node examples/score.mjs\` 可比较原工程的通道和追加交互的编排。
可编辑数据在 \`examples/score/\`，协议见 [Score 接线协议](src/contrib/score/TYPES.md)。
随包附带各入口的 TypeScript 源码，安装 TypeScript 5.9 后可在包目录运行 \`tsc -p src/tsconfig.json\` 检查。

## 按需接入声音与特效

各子路径可单独导入，无需浏览器、音频设备或游戏引擎。宿主负责播放 PCM 与绘制几何。

- \`@skillstudio/sdk/music\` 从描述生成乐谱，按作品秒数和采样率生成双声道 PCM。
- \`@skillstudio/sdk/soundfx\` 按单次事件生成单声道 PCM，首样本与触发时刻对齐。
- \`@skillstudio/sdk/mixlab\` 从 \`eventsFromSequence(sequence)\` 取得实际事件，可分轨混音并导出 WAV。
- \`@skillstudio/sdk/effectkit\` 从空白描述或已有特效文档生成指定帧的绘制命令。

\`\`\`js
import {designMusic,renderMusic} from '@skillstudio/sdk/music'
import {designSfx,renderSfx} from '@skillstudio/sdk/soundfx'
import {eventsFromSequence,mixTimeline,wav} from '@skillstudio/sdk/mixlab'
import {emptyFx,reviseFx,compileFx,sampleFx} from '@skillstudio/sdk/effectkit'

export function soundtrack(sequence,sampleRate=48000){
  const events=eventsFromSequence(sequence),duration=sequence.span
  const music=renderMusic(designMusic('轻盈的三拍子，90 BPM'),events,duration,sampleRate)
  const sfx=events.map(e=>renderSfx(designSfx(e.sound),e,sampleRate))
  return wav(mixTimeline({duration,sampleRate,events,music,sfx}),sampleRate)
}
const fx=reviseFx(emptyFx(30),'三道青色光弧环绕，十二颗金色光点向外散开')
const program=compileFx(fx.document)
const frame=sampleFx(program,12)
\`\`\`
`)
await mkdir(join(out,'examples/score'),{recursive:true})
for(const name of ['sample.mjs','01-flight.skillproject','02-linked.skillproject','fighter.mjs','loadout.mjs',
  '12-basic-combo.skillproject','13-fighter.skillproject','14-fighter-miss.skillproject',
  '15-approach.skillproject','16-return.skillproject','17-mixed.skillproject',
  '18-ink-chain.skillproject','19-ink-drive.skillproject','20-ink-return.skillproject','21-ink-orb.skillproject',
  '22-chain-footwork.skillproject','23-miss-branch.skillproject','24-hit-branch.skillproject',
  '25-cross-graph.skillproject','26-chase.skillproject','27-before-strike.skillproject',
  '28-after-strike.skillproject','29-layered.skillproject','30-borrowed.skillproject'])
  await copyFile('examples/'+name,join(out,'examples',name))
for(const name of ['echo.skillproject','echo.score.json','echo.inputs.json'])
  await copyFile('contrib/score/sample/'+name,join(out,'examples/score',name))
await writeFile(join(out,'examples/score.mjs'),`import {readFile} from 'node:fs/promises'
import {createRuntime,projectSchema} from '@skillstudio/sdk'
import {compileScore,fromProject} from '@skillstudio/sdk/score'

const read=async suffix=>JSON.parse(await readFile(new URL('./score/echo.'+suffix,import.meta.url),'utf8'))
const runtime=await createRuntime(await readFile(new URL(import.meta.resolve('@skillstudio/sdk/runtime.wasm'))))
const project=projectSchema.parse(await read('skillproject'))
const original=fromProject(project,runtime)
const base=compileScore(original.score,original.options)
const take=compileScore(await read('score.json'),await read('inputs.json'))
if(!base.ok||!take.ok)throw Error(JSON.stringify([...base.diagnostics,...take.diagnostics]))
console.log(JSON.stringify({fps:take.fps,base:base.events.length,end:take.end,
  events:take.between(-1,take.end).map(({frame,node,target})=>({frame,node,target}))},null,2))
`)
console.log('独立 SDK',out)
