import {execFileSync} from 'node:child_process'
import {mkdirSync,readdirSync,readFileSync,writeFileSync,copyFileSync,existsSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'

const here=dirname(fileURLToPath(import.meta.url))
const root=join(homedir(),'Documents','ZaojingReview','SketchBlocks-1213')
const out=join(root,'checks-'+Date.now())
const input=join(out,'projects'),tmp=join(out,'tmp')
for(const dir of [input,tmp])mkdirSync(dir,{recursive:true})
const env={...process.env,TEMP:tmp,TMP:tmp,MAP_DIST:join(root,'dist')}
const log=[],save=(name,obj)=>writeFileSync(join(out,name),JSON.stringify(obj,null,2))
function run(file,args=[],output=file+'.txt'){
  const start=Date.now()
  console.log(file,...args)
  try{
    const text=execFileSync(process.execPath,['--import','tsx',join(here,file),...args],
      {cwd:resolve(here,'../..'),encoding:'utf8',env,maxBuffer:16*1024*1024,windowsHide:true})
    writeFileSync(join(out,output),text)
    log.push({file,seconds:(Date.now()-start)/1000})
  }catch(e){
    log.push({file,error:String(e)})
    throw e
  }finally{save('checks.json',log)}
}
console.log(out)
const shot=(folder,name)=>existsSync(join(folder,name))
const load=(folder,name)=>JSON.parse(readFileSync(join(folder,name),'utf8'))
if(process.argv.includes('--record'))run('play.mjs',['--stairs'])
const source=readdirSync(root).filter(k=>/^run-\d+$/.test(k)).sort().reverse().map(k=>join(root,k)).find(dir=>
  shot(dir,'report.json')&&shot(dir,'third.zaojing')&&shot(dir,'undo-straight.zaojing')&&
  load(dir,'report.json').errors.length===0)
if(source){
  console.log('重开副本',source)
  for(const file of readdirSync(source).filter(s=>s.endsWith('.zaojing')))copyFileSync(join(source,file),join(input,file))
  run('roundtrip.ts',[input],'roundtrip.json')
}
run('stair-check.mjs',[input])
const {summary}=load(input,'stair-check.json')
assert.equal(summary.generated.cases,39)
assert.equal(summary.generated.directions,102)
if(source)assert.equal(summary.reopened.cases,8)
run('verify.ts')
run('range-check.mjs',[join(out,'ranges.json')])
run('curve-check.ts',[],'curve.json')
run('curve-open-check.ts',[],'open.json')
run('mass-access-check.ts',[],'access.json')
run('court-check.ts',[out,'--curved'])
const totals=load(out,'court-curves.json').totals
assert.equal(totals.passed,48)
assert.equal(load(out,'curve.json').accepted,48)
assert.equal(load(out,'open.json').repeatability,300)
save('summary.json',{source:source??null,stairs:summary,curvedCourt:totals,checks:log})
console.log('通过',out,source?'已重开录屏工程':'本机没有楼梯实录副本，跳过重开')
