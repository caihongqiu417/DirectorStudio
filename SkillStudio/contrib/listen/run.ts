import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {build} from 'esbuild'
import {projectSchema} from '../../sdk/document.js'
import {createRuntime} from '../../sdk/runtime.js'
import {assess,type Goal} from './assess.js'
import {editFixture,output} from './fixture.js'
import {prompts} from './grade.js'
import {auditionTake,pcmWav,render,rms,rate,voiceSchema,type Voice} from './index.js'
import {fileURLToPath} from 'node:url'

const here=(s:string)=>new URL(s,import.meta.url)
export async function run() {
  await mkdir(output,{recursive:true})
  const recipes=JSON.parse(await readFile(here('listening.json'),'utf8')) as {
    voice:Voice; trials:{id:string;intent:string;also:string;goal:Goal;patch:Partial<Voice>}[]
  }
  const base=voiceSchema.parse(recipes.voice)
  const runtime=await createRuntime(await readFile(here('../../public/runtime.wasm')))
  const fixture=editFixture()
  for (const [name,p] of Object.entries(fixture)) {
    const dest=join(output,name+'.skillproject')
    await writeFile(dest,JSON.stringify(p,null,2))
    projectSchema.parse(JSON.parse(await readFile(dest,'utf8')))
  }
  const take=auditionTake(fixture.hit,runtime), miss=auditionTake(fixture.miss,runtime)
  const files:Record<string,string>={}
  async function wav(name:string,data:Float32Array) {
    const bytes=pcmWav(data)
    await writeFile(join(output,name+'.wav'),bytes)
    files[name]=createHash('sha256').update(bytes).digest('hex')
  }
  await wav('reference',render(take,base).mix)
  await wav('relocated',render(miss,base).mix)
  // 复现初版的共享增益错误。留白恢复段曾同时乘到第一发的出手轨。
  const combined=render(take,{...base,gapMs:155,duckDb:-12})
  const withoutGap=render(take,{...base,duckDb:-12})
  const first=Math.round(take.releases[0].at*rate)
  const n=Math.round(.01*rate)
  const originalMix=combined.mix.slice()
  const damaged=combined.cast.slice(first,first+n)
  for(let i=0;i<n;i++) {
    damaged[i]*=i/n
    originalMix[first+i]+=damaged[i]-combined.cast[first+i]
  }
  const compare=(v:Float32Array)=>20*Math.log10(rms(v)/rms(withoutGap.cast,first,first+n))
  const recovery={frame:Math.round(take.releases[0].at*take.fps),ms:10,
    beforeDb:compare(damaged),afterDb:compare(combined.cast.subarray(first,first+n))}
  await wav('gap-before',originalMix)
  await wav('gap-after',combined.mix)
  const rows=[]
  for (const trial of recipes.trials) {
    const voice=voiceSchema.parse({...base,...trial.patch})
    const positive=assess(trial.goal,take,base,voice)
    const unchanged=assess(trial.goal,take,base,base)
    await wav(trial.id,render(take,voice).mix)
    rows.push({id:trial.id,positive,unchanged})
  }
  const data={take,miss,base,trials:recipes.trials}
  const questions=prompts(recipes.trials)
  await writeFile(join(output,'prompts.json'),JSON.stringify({voice:base,questions},null,2))
  await writeFile(join(output,'evaluation-template.json'),JSON.stringify(Object.fromEntries(questions.map(q=>[q.id,{}])),null,2))
  const control=Object.fromEntries(questions.map((q,i)=>[q.id,recipes.trials[Math.floor(i/2)].patch]))
  await writeFile(join(output,'reference-answers.json'),JSON.stringify(control,null,2))
  const script=await build({entryPoints:[fileURLToPath(here('player.ts'))],bundle:true,platform:'browser',
    write:false,format:'iife',target:'es2022',minify:true})
  const template=await readFile(here('player.html'),'utf8')
  const license=await readFile(here('../../node_modules/zod/LICENSE'),'utf8')
  const json=JSON.stringify(data).replaceAll('<','\\u003c')
  const html=template.replace('<!--BOOT-->',()=>'<!-- Zod (bundled)\n'+license+'\n-->\n<script type="application/json" id="data">'+json+'</script><script>'+
    script.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'</script>')
  await writeFile(join(output,'试听.html'),html)
  await writeFile(join(output,'report.json'),JSON.stringify({take,miss,recovery,rows,files},null,2))
  console.table(rows.map(r=>({题:r.id,指定修改:r.positive.pass,原声误判:r.unchanged.pass,指标:JSON.stringify(r.positive.metrics)})))
  console.log('有效接触帧',take.hits.map(e=>Math.round(e.at*take.fps)), '换位后',miss.hits.length)
  if (rows.some(r=>!r.positive.pass || r.unchanged.pass) || miss.hits.length || !take.hits.length) process.exitCode=1
}
if(process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]) await run()
