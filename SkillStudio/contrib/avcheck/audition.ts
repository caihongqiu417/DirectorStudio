import {homedir as reviewHome} from 'node:os'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {dirname} from 'node:path'
import {projectSchema} from '../../sdk/document.js'
import {createRuntime} from '../../sdk/runtime.js'
import {checkScore,renderFixture,wave} from './fixture.js'
import {inspectTake} from './index.js'

const project=projectSchema.parse(JSON.parse(await readFile(process.argv[2]??new URL('example.skillproject',import.meta.url),'utf8')))
if(!project.skills.length) throw Error('试听需要至少一段技能')
const score=checkScore(JSON.parse(await readFile(process.argv[3]??new URL('example.score.json',import.meta.url),'utf8')))
const runtime=await createRuntime(await readFile(new URL('../../public/runtime.wasm',import.meta.url)))
const { take,expected }=renderFixture(runtime,{project,score})
const filename=reviewHome() + '/Documents/SkillStudioDev/contrib/avcheck/audition.wav'
await mkdir(dirname(filename),{recursive:true})
await writeFile(filename,wave(take.mix,take.rate))
console.log(filename,inspectTake(take,expected))
