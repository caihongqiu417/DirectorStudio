// 源码：node --import tsx --test tests/loadout-smoke.mjs
// 已打包 SDK：node --test tests/loadout-smoke.mjs。可用 SKILL_SDK_DIR 指向其他现成包。
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {cp,mkdtemp,readFile,rm} from 'node:fs/promises'
import {registerHooks} from 'node:module'
import {tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import test from 'node:test'

const root=fileURLToPath(new URL('..',import.meta.url))
async function loadExample(t){
  if(process.execArgv.some(arg=>arg==='tsx'||arg==='--import=tsx')){
    // 只重定向这两个公开入口。示例本身与装包后执行的代码完全相同。
    const aliases=new Map([['@skillstudio/sdk','../sdk/index.ts'],['@skillstudio/sdk/runtime.wasm','../public/runtime.wasm']])
    const hooks=registerHooks({resolve(specifier,context,next){
      const path=aliases.get(specifier)
      return next(path?new URL(path,import.meta.url).href:specifier,context)
    }})
    try{return await import('../examples/loadout.mjs')}finally{hooks.deregister()}
  }
  const temp=resolve(tmpdir()),work=await mkdtemp(join(temp,'skillstudio-loadout-'))
  t.after(async()=>{
    assert.equal(dirname(work),temp)
    await rm(work,{recursive:true,force:true})
  })
  // 仅消费已有包，复制声明依赖到隔离目录，防止误用编辑器的安装环境。
  const modules=join(work,'node_modules'),pkg=join(modules,'@skillstudio/sdk')
  await cp(process.env.SKILL_SDK_DIR??join(root,'dist/sdk-package'),pkg,{recursive:true})
  const manifest=JSON.parse(await readFile(join(pkg,'package.json'),'utf8'))
  assert.equal(manifest.name,'@skillstudio/sdk')
  for(const dep of Object.keys(manifest.dependencies)){
    await cp(join(root,'node_modules',dep),join(modules,dep),{recursive:true,dereference:true})
  }
  const script=join(pkg,'examples/loadout.mjs')
  const cli=JSON.parse(execFileSync(process.execPath,[script],{cwd:work,encoding:'utf8',windowsHide:true}))
  assert.deepEqual(cli.map(c=>[c.near.contacts.length,c.far.contacts.length,c.swapped.contacts.length]),[[2,0,2],[2,0,1]])
  return import(pathToFileURL(script).href)
}

const kind=c=>c.behavior?.travel??c.behavior?.kind??c.skill.melee?.kind
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,actual+' ≠ '+expected)
const hitCount=(take,at=take.sequence.span)=>take.sequence.sample(at).contacts
  .filter(c=>!c.immune&&c.target===take.actors[1].id).length
function noDamage(value){
  if(!value||typeof value!=='object')return
  for(const [key,item] of Object.entries(value)){
    assert.doesNotMatch(key,/^(hp|damage|damages|damageEvents|health|healthDelta|hpDelta)$/i)
    noDamage(item)
  }
}

test('公开 SDK 从空工程装配、换槽和回放，无 DOM 或伤害事件',async t=>{
  assert.equal(typeof document,'undefined')
  const {commands,createLoadout,play,swapActions}=await loadExample(t)
  assert.equal(commands.length,2)
  for(const [index,command] of commands.entries()){
    const p=createLoadout(command)
    const before=structuredClone(p)
    const near=play(p,2.6),far=play(p,16)
    await t.test(command+'，近远接触与副本隔离',()=>{
      assert.deepEqual(p.slots.map(s=>s.role).sort(),['basic','skill','ultimate'])
      assert.equal(p.skills.length,4)
      for(const take of [near,far]){
        const {project,selectedId,sequence,actors}=take
        assert.equal(selectedId,sequence.casts[0].skill.id)
        assert.equal(project.skills.length,8)
        assert.equal(new Set(project.skills.map(s=>s.id)).size,8)
        assert.ok(sequence.casts.every(c=>!p.skills.some(s=>s.id===c.skill.id)))
        assert.deepEqual(sequence.casts.filter(c=>c.skill.melee).map(kind),['basic',index?'heavy':'rising'])
        const saved=structuredClone(actors)
        const end=sequence.sample(sequence.span)
        noDamage(end)
        noDamage(sequence.casts)
        for(const c of sequence.casts.filter(c=>c.skill.melee))noDamage(sequence.sample(c.start+c.skill.release))
        const contacts=end.contacts.filter(c=>c.target===actors[1].id&&!c.immune)
        assert.equal(contacts.length,take===near?2:0)
        for(const [i,hit] of contacts.entries()){
          const cast=sequence.casts.filter(c=>c.skill.melee)[i]
          close(hit.time,cast.start+cast.skill.release)
          assert.equal(hitCount(take,hit.time-.001),i)
          assert.equal(hitCount(take,hit.time+.001),i+1)
        }
        assert.deepEqual(sequence.sample(sequence.span).contacts,end.contacts)
        assert.deepEqual(actors,saved)
      }
    })
    await t.test(index?'穿过目标后回到非零起点，超程不瞬移':'击飞跟随接触，落空不触发',()=>{
      const [caster,target]=near.actors,seq=near.sequence
      const [move,basic,ultimate,last]=seq.casts
      const landing=seq.sample(move.behavior.duration).motion[0].pos
      close(distance(landing,basic.actors[0].pos),0)
      close(distance(landing,ultimate.actors[0].pos),0)
      const farMove=far.sequence.casts[0]
      const farEnd=far.sequence.sample(far.sequence.span).motion[0].pos
      if(index===0){
        assert.deepEqual(seq.casts.map(kind),['dash','basic','rising','launch'])
        assert.ok(distance(landing,caster.pos)>0&&distance(landing,caster.pos)<2.6)
        close(last.start,ultimate.start+ultimate.skill.release)
        assert.deepEqual(last.targets,[target.id])
        const peak=seq.sample(last.start+last.behavior.duration/2).motion[1].pos
        close(peak.y,target.pos.y+last.behavior.height)
        close(distance(seq.sample(seq.span).motion[1].pos,target.pos),0)
        assert.deepEqual(far.sequence.casts.map(kind),['dash','basic','rising'])
        close(distance(farEnd,caster.pos),farMove.behavior.distance)
      }else{
        assert.deepEqual(seq.casts.map(kind),['through','basic','heavy','return'])
        const spacing=Math.max(caster.radius+target.radius,Math.min(1.58*caster.height/1.7,basic.skill.area+target.radius*.45))
        close(distance(landing,caster.pos),2.6+spacing)
        close(distance(landing,target.pos),spacing)
        const half=seq.sample(last.start+last.behavior.duration/2).motion[0].pos
        close(distance(half,caster.pos),distance(landing,caster.pos)/2)
        close(distance(seq.sample(seq.span).motion[0].pos,caster.pos),0)
        close(distance(far.sequence.sample(farMove.behavior.duration).motion[0].pos,caster.pos),0)
        close(distance(farEnd,caster.pos),0)
      }
    })
    await t.test('互换普攻与大招入口，原分支随动作一起移动',()=>{
      const swapped=swapActions(p),result=play(swapped,2.6)
      assert.deepEqual(swapped.skills,p.skills)
      assert.deepEqual(swapped.graph,p.graph)
      for(const [role,source] of [['skill','skill'],['basic','ultimate'],['ultimate','basic']]){
        const slot=swapped.slots.find(s=>s.role===role)
        assert.equal(slot.id,p.slots.find(s=>s.role===role).id)
        assert.equal(slot.entry,p.slots.find(s=>s.role===source).entry)
      }
      assert.deepEqual(result.sequence.casts.map(kind),index?['through','heavy','return','basic']:['dash','rising','launch','basic'])
      // 回位后的普攻已超出范围，不能继承前一次重击的命中。
      assert.equal(hitCount(result),index?1:2)
      assert.deepEqual(p,before)
    })
  }
})
