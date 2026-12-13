import {Session,compile,changes,matchStroke,observe,suggest,clamp,scopeRule,roadCountRule,
  type Compiled,type IntentContext,type Op,type Provider,type Reference,type Selection,type World} from '../index.js'
import {add,bright,change,destruction,empty,extreme,mood,nameHits,parse,pointing,route,sideOf,sky,spread,bend,terrain,
  unspecifiedFill,unspecifiedPath} from './language.js'
import {behind,curveMore,looseLayout,motion,paths,plan,separateObjects,type Draft} from './spatial.js'
import {audit,fieldWords} from './guard.js'
import {checkCandidate} from './checks.js'
import {atStart,readOpening,composeOpening,type OpeningBrief} from './opening.js'
import type {Candidate,Reading,TurnInput,TurnResult} from './types.js'
export type {Candidate,Reading,TurnInput,TurnResult} from './types.js'

// Only live results from this module can resume an unconfirmed edit. No
// transcript or model output is added to World. Replaying a mutated DTO,
// stale scene or different document cannot silently grant edit authority.
type Known={base:World,drafts:{ops:Op[],summary:string,focus:string[]}[],pending?:TurnInput,keep?:string[]}
const memory=new WeakMap<TurnResult,Known>()
const same=(a:unknown,b:unknown)=>a===b||JSON.stringify(a)===JSON.stringify(b)
function touched(a:World,b:World){
  const d=changes(a,b)
  return d.added.concat(d.modified)
}
function idList(site:Compiled,selection:Selection){
  const {ids,stroke}=selection
  if(!stroke)return [...new Set(ids)]
  const matched=matchStroke(site,stroke).map(n=>n.id)
  if(!ids.length)return matched
  const allowed=new Set(matched)
  return ids.filter(id=>allowed.has(id))
}
function operationSummary(before:World,after:World){
  const d=changes(before,after)
  const names=after.nodes.filter(n=>d.modified.includes(n.id)||d.added.includes(n.id))
  return [d.added.length?'新增 '+d.added.length+' 件':'',d.modified.length?'调整 '+d.modified.length+' 件':'',
    d.removed.length?'移除 '+d.removed.length+' 件':'',d.fields.includes('sky')?'调整光线与天气':'',
    d.fields.includes('terrain')?'调整地形':'',names.slice(0,2).map(n=>n.name).join('、')].filter(Boolean).join(' · ')
}
function questionFor(e:unknown){
  const reason=e instanceof Error?e.message:''
  return reason.length<130&&/[\u4e00-\u9fa5]/.test(reason)?reason:'没有得到可安全预览的改动。'
}

export async function proposeTurn(input:TurnInput,provider:Provider,signal:AbortSignal):Promise<TurnResult>{
  signal.throwIfAborted()
  const {world,request,previous,view}=input
  const history=previous&&memory.get(previous.turn)
  const words=parse(request)
  const reading:Reading={intent:[],assumptions:[],missing:[],ambiguities:[],preserve:{ids:[],rules:[]},
    evidence:['原话「'+request+'」']}
  const ask=(why:string,question:string,resume=false):TurnResult=>{
    reading.ambiguities.push(why)
    const out:TurnResult={...reading,kind:'question',question,answer:resume?'selection':undefined,candidates:[]}
    memory.set(out,{base:world,drafts:[],pending:resume||previous?.status==='preview'?{...input,refs:undefined}:undefined})
    return out
  }
  if(words.discard){
    reading.intent.push('放弃这次预览')
    return {...reading,kind:'discard',candidates:[]}
  }
  if(previous?.status==='question'&&history?.pending&&same(history.base,world)){
    const prior=history.pending
    const answer=words.command
    // A short answer can point at an item instead of repeating the action.
    // An independent verb replaces the pending request.
    if(previous.turn.kind==='question'&&previous.turn.answer==='selection'&&words.choice===undefined&&
      !change.test(answer)&&!add.test(answer)&&!sky.test(answer)&&!mood.test(answer)&&
      !/往|向|[米层度]|改主意/.test(answer)){
      const s=input.selection?.ids.length||input.selection?.stroke?input.selection:prior.selection
      const clarified=await proposeTurn({...prior,...input,selection:s,previous:prior.previous,
        request:prior.request+'，'+request},provider,signal)
      clarified.evidence.push('承接上一次未执行的提问')
      return clarified
    }
    if(prior.previous?.status==='preview')return proposeTurn({...input,previous:prior.previous},provider,signal)
  }
  const rollback=/^(?:算了|撤回|放弃|取消|不要了|重来)[,，]/.test(words.original)&&words.choice===undefined
  let base=world,prefix:Op[]=[],last:string[]=[],label=''
  if(previous&&history&&!rollback){
    const index=words.choice??previous.index
    const saved=history.drafts[index]
    if(previous.status==='preview'&&saved&&same(world,history.base)){
      prefix=structuredClone(saved.ops)
      // A directional correction supersedes the previous movement instead
      // of adding a second displacement. Preserve other changes and inserts.
      const correction=/^(?:不对|说错|改口|不是|改成|改为)/.test(words.original)&&/(?:向|往|朝)[东西南北左右前后]/.test(words.command)
      if(correction&&saved.focus.length===1){
        const tail=prefix.at(-1)
        if(tail?.op==='replace'&&tail.node.id===saved.focus[0]){
          const earlier=prefix.slice(0,-1)
          const source=new Session(world)
          const old=earlier.length?source.propose(earlier).world:world
          const n=old.nodes.find(v=>v.id===tail.node.id)
          if(n&&same({...tail.node,position:n.position},n)){
            prefix.pop()
            reading.evidence.push('这次更正上一步位移，保留更早的改动。')
          }
          if(source.preview)source.discard(source.preview.id)
        }
      }
      const sandbox=new Session(world)
      if(prefix.length){
        const preview=sandbox.propose(prefix,saved.summary)
        base=preview.world
        sandbox.discard(preview.id)
      }
      last=saved.focus
      label=saved.summary
      reading.evidence.push('基于未确认的第 '+(index+1)+' 种预览追改，仍需一起确认。')
    }else if(previous.status==='approved'&&saved&&index===previous.index){
      const sandbox=new Session(history.base)
      const p=sandbox.propose(saved.ops,saved.summary)
      if(same(p.world,world)){
        last=saved.focus
        reading.evidence.push('上次确认的物件与工程一致。')
      }
      sandbox.discard(p.id)
    }
  }
  if(words.choice!==undefined&&!prefix.length)
    return ask('指定的草案已失效或不存在','现在没有这版预览。想从当前地图的哪里开始？')
  if(previous?.status==='preview'&&!label&&!rollback)
    return ask('原来的预览与当前工程不匹配','工程已变化，要从当前选区重新试吗？')
  const site=compile(base),nodes=base.nodes
  const selected=structuredClone(input.selection??{ids:[]})
  const picked=idList(site,selected)
  const {stroke}=selected
  if(stroke?.surface&&!picked.length||selected.ids.some(id=>!site.byId.has(id)&&!nodes.some(n=>n.id===id))||
    stroke&&picked.length<selected.ids.length)
    return ask('选区和这笔命中的对象不一致','可以重新点一下要改的物件吗？')
  if(stroke&&!stroke.surface&&(!stroke.points.length||stroke.tool==='loop'&&stroke.points.length<3))
    return ask('笔迹没有形成有效范围','能再画一次范围吗？')
  if(picked.length)reading.evidence.push('当前选中 '+picked.length+' 件')
  if(stroke)reading.evidence.push(stroke.surface?'仅使用可见面命中的物件':'地面笔迹共 '+stroke.points.length+' 点')
  if(selected.hit)reading.evidence.push('落点 X/Z 为 '+selected.hit.join(' / ')+' 米')
  if(view)reading.evidence.push('镜头朝向 X/Z 为 '+[view.target[0]-view.eye[0],view.target[2]-view.eye[2]].map(v=>v.toFixed(2)).join(' / '))
  const {command,keep,bans,original}=words
  if(command)reading.intent.push(command)
  const refs=input.refs??[]
  for(const ref of refs)reading.evidence.push('引用「'+ref.board.name+'」用途为'+
    ({plan:'平面布局',view:'场景机位',style:'风格',asset:'单件造型'})[ref.board.role])
  const scope=input.scope
  const ink=!!stroke&&!stroke.surface
  const implicit=!!ink&&!original
  const restoring=!!prefix.length&&words.choice!==undefined&&!command
  const named=nameHits(command,nodes)
  const protects=new Set(nodes.filter(n=>n.locked).map(n=>n.id))
  if(prefix.length&&!/改主意|不再保留|解除保护/.test(original))
    for(const id of history?.keep??[])protects.add(id)
  const context=picked.length?picked:last
  const vagueKeep=keep.some(c=>pointing.test(c)&&!nameHits(c,nodes).length&&!fieldWords(c).length)
  for(const c of keep)for(const id of nameHits(c,nodes))protects.add(id)
  if(vagueKeep){
    if(context.length!==1&&!/这些|那些|它们|都/.test(keep.join('')))
      return ask('要保留的物件不唯一','想留下哪一件？请点一下它。',true)
    for(const id of context)protects.add(id)
  }
  reading.preserve.rules.push(...keep,...bans.filter(b=>!keep.includes(b)))
  reading.preserve.ids=[...protects]
  const noDim=bright.test(original)
  const motionWords=[...command.matchAll(/(?:往|向|朝)(?:镜头|画面|屏幕)?([东西南北左右前后])/g)].map(m=>m[1])
  if(new Set(motionWords).size>1)
    return ask('一句里有多个方向。','最后想往哪个方向挪？')
  if(noDim&&/(?:变|再|更|调|弄|压)(?:得|成|更)?[暗黑]|深夜|漆黑/.test(command))
    return ask('变暗和保持亮度无法同时满足。','想保留亮度，还是让画面变暗？')
  const emotion=mood.test(command)
  const isSky=scope==='weather'||!scope&&(emotion||sky.test(command))&&!terrain.test(command)&&!destruction.test(command)
  const isSpread=spread.test(command)&&!/别.{0,2}(?:散开|拉开|分开|稀疏)/.test(original)
  const reroute=bend.test(command)&&!/(?:别|不要|不想).{0,2}(?:弯|绕)/.test(original)
  const routeIds=context.filter(id=>site.ground.roads.get(id)?.route.use==='road')
  const roadEdit=reroute&&(routeIds.length>0||!!prefix.length||!add.test(command)&&!route.test(command))
  const wantsMove=/(?:往|向|朝|偏|挪|移|推)(?:画面|屏幕|镜头)?[左右前后东西南北]/.test(command)
  const creating=/(?:建|放置|摆|建造|修|搭|种|铺|加(?:入|个|\d)|新增|来)(?!高|宽|大|层)/.test(command)&&!destruction.test(command)
  const edits=change.test(command)||wantsMove||isSpread||roadEdit||!creating&&/\d+(?:\.\d+)?米[高宽]|[高宽]度?[^,，]*\d/.test(command)
  const additions=scope==='add'||scope==='plant'||scope==='arrange'||implicit||!edits&&
    (empty.test(command)||route.test(command)||add.test(command)||!!refs.length)
  // A newly drafted road can still be adjusted while the author permits
  // additions only. In that case fold the edit into that one pending insert.
  const draftRoad=scope==='add'&&roadEdit&&routeIds.length===1&&prefix.every(op=>op.op==='insert')&&
    prefix.some(op=>op.op==='insert'&&op.node.id===routeIds[0])
  const mode=restoring?'general':isSky?'sky':scope==='selected'||stroke?.surface||draftRoad||edits&&!additions&&!terrain.test(command)?
    'edit':additions&&!terrain.test(command)?'add':'general'
  const restricted=mode==='edit'||mode==='sky'
  if(restricted&&keep.some(part=>!nameHits(part,nodes).length&&fieldWords(part).some(k=>fieldWords(command).includes(k))))
    return ask('同一属性既要求保留又要求修改。','这项属性保持原样还是按新值调整？')
  let targets:string[]=[]
  if(!restoring&&mode==='edit'){
    const side=sideOf(command)
    if(isSpread&&/后面|后边|后方|背后|后景|远处|远景/.test(command)&&!stroke){
      const anchor=context.length===1?context[0]:[...protects].find(id=>keep.some(c=>nameHits(c,nodes).includes(id)))
      if(!anchor)return ask('需要一个前景参照','想以哪个物件为界？请点一下它。',true)
      protects.add(anchor)
      reading.preserve.ids=[...protects]
      targets=behind(site,anchor,view).filter(id=>!protects.has(id))
      reading.assumptions.push('以后景为离镜头更远的一侧。只调整参照物后方的独立物件。')
    }else{
      const matches=picked.length?named.filter(id=>picked.includes(id)):named
      if(named.length&&picked.length&&(!matches.length||named.some(id=>!matches.includes(id)&&
        !matches.some(other=>site.byId.get(other)?.name===site.byId.get(id)?.name))))
        return ask('名字和选区不一致','要改点中的物件，还是提到的那件？请重新选一下。',true)
      targets=matches.length?matches:picked.length?picked:roadEdit?routeIds:pointing.test(command)||wantsMove||/再|继续|改为|改成/.test(command)?last:[]
      if(side)targets=extreme(site,targets.length?targets:site.objects.map(n=>n.id),side,view)
      if(isSpread&&targets.length>1)targets=targets.filter(id=>!protects.has(id))
    }
    if(!targets.length){
      reading.missing.push('修改对象')
      if(previous?.status==='discarded'&&!nodes.length)return ask('刚才的预览已放弃，地图仍是空的。','想重新放点什么？')
      return ask('没有唯一有效目标','要改哪一件？请在场景里点一下。',true)
    }
    if(targets.length>1&&!isSpread&&(!/一起|全部|都|这[些两]|所选|选中|它们|一并/.test(command)||/其中|那个|这1个/.test(command)))
      return ask('不确定具体是哪一件','只改哪一件？请点一下要改的物件。',true)
    if(targets.some(id=>site.byId.get(id)?.locked||nodes.some(n=>n.id===id&&n.locked)))
      return ask('选中的物件已锁定。','想换一个未锁定的物件吗？')
    if(targets.some(id=>protects.has(id)))
      return ask('对同一物件有两种要求。',destruction.test(command)?'这一件是保留还是删除？':'这一件保持原样还是调整？')
    reading.evidence.push('目标编号 '+targets.join('、'))
  }
  const selection={...selected,ids:mode==='edit'?targets:picked}
  const ctx:IntentContext={selection,scope,roadCount:input.roadCount,planBoard:input.planBoard??refs.find(r=>r.board.role==='plan')?.board.id}
  if(!restoring&&(scope||ctx.roadCount!==undefined)){
    try{if(scope)scopeRule(scope,selection);roadCountRule(scope,ctx.roadCount)}
    catch(e){return ask(questionFor(e),'要换一下当前修改范围吗？')}
  }
  if(!restoring&&(!command&&!implicit&&!refs.length||/^(?:算了|不要了)$/.test(command)))
    return ask('只有保留条件','还想改哪里？可以直接圈出来。')
  if(ctx.planBoard&&!base.boards.some(b=>b.id===ctx.planBoard&&b.role==='plan'))
    return ask('找不到当前平面图的标定。','要用哪一张工程里的平面图？')
  if(!restoring&&isSky&&(stroke||scope&&scope!=='weather')||
    !restoring&&scope==='selected'&&targets.some(id=>!picked.includes(id)))
    return ask('操作超出当前范围','要先切换修改范围吗？')
  const drafts:Draft[]=[]
  const notes:string[]=[]
  let start:OpeningBrief|undefined
  if(restoring){
    reading.intent.push('回到选中的草案')
    drafts.push({summary:label,make:()=>[]})
  }else{
    if(!command)reading.intent.push(implicit?'沿用笔迹':'按选中的参考图')
    const local=!refs.length&&!ctx.planBoard&&!ctx.roadCount
    const objectEdit=mode==='edit'&&local&&!/转|换|染|楼|颜色|材质|复制|删|锁|朝向|移除|再加/.test(command)
    const move=objectEdit&&wantsMove?motion(command,view,reading):undefined
    if(local&&emotion&&mode==='sky'&&!/风力|雾量|时刻|季节|\d/.test(command)){
      const sky=base.sky
      const limits=fieldWords(reading.preserve.rules.join('，'))
      const haze=limits.includes('haze')?sky.haze:clamp(sky.haze+.14)
      const warmth=limits.includes('warmth')?sky.warmth:clamp(sky.warmth-.3,-1,1)
      const effect=[warmth!==sky.warmth?'色调变冷':'',haze!==sky.haze?'加一点雾':''].filter(Boolean).join('，')
      reading.assumptions.push('用'+effect+'营造紧张感，保留时刻、太阳、曝光和云量。')
      drafts.push(plan(site,ctx,effect,{action:'sky',haze,warmth}))
    }else if(local&&mode==='add'&&(!scope||scope==='add')&&
      (stroke?.tool==='line'&&implicit||unspecifiedPath(command))){
      drafts.push(...paths(site,ctx,view,command,reading))
    }else if(local&&mode==='add'&&(!scope||scope==='add')&&
      (implicit||unspecifiedFill(command))){
      drafts.push(...looseLayout(site,ctx,view,reading))
    }else if(objectEdit&&roadEdit&&targets.length===1){
      drafts.push(...curveMore(site,draftRoad?{...ctx,scope:undefined}:ctx,targets[0],reading))
    }else if(objectEdit&&isSpread&&targets.every(id=>['prop','shape','building','light'].includes(site.byId.get(id)?.body.kind??''))){
      drafts.push(...separateObjects(site,targets,ctx,view,reading))
    }else if(move&&!/高|宽|深|放大|缩小|同时|并且/.test(command)){
      drafts.push(plan(site,ctx,move.summary,move.action))
    }else {
      const observations:Reference[]=[]
      for(const ref of refs){
        if(!ref.image&&!ref.observation)throw Error('缺少参考图或图像观察。')
        observations.push(ref.observation?ref:await observe(provider,ref,signal,scope==='arrange'?'arrange':undefined))
        signal.throwIfAborted()
      }
      const requestText=[request,targets.length?'只操作选中的目标。':'',
        noDim?'保持时刻、太阳、曝光和云量。':'',
        view?'当前相机 X/Y/Z 米 '+JSON.stringify(view):'',
        '未指定的尺寸按现有地图比例估计，不假定玩法。保留未提及的对象和工程信息。'].filter(Boolean).join('\n')
      // suggest already retries an invalid plan once. Distinguish provider
      // errors from incompatible edits, without inventing a replacement.
      let transport=false
      const tracked:Provider=async(task,cancel)=>{
        try{return await provider(task,cancel)}
        catch(e){transport=true;throw e}
      }
      let planner=tracked
      if(!scope&&!refs.length&&!ctx.planBoard&&!ctx.roadCount&&!stroke&&!selected.hit&&!picked.length&&
        !previous&&!edits&&!keep.length&&!bans.length&&atStart(base)){
        const opening=await readOpening(command,tracked,signal)
        start=opening.brief
        if(start){
          planner=composeOpening(start,site,tracked)
          reading.assumptions.push('先试搭 '+start.buildings+' 栋，连同周围环境一起预览。')
          if(start.location)reading.evidence.push('地貌来自「'+start.location+'」。')
          if(start.forest)reading.evidence.push('树林来自「'+start.forest+'」。')
        }else if(opening.direct){
          const reply=opening.direct
          let first=true
          planner=async(task,cancel)=>{
            if(!first)return tracked(task,cancel)
            first=false
            return reply
          }
        }
      }
      let suggestion
      try{suggestion=await suggest(planner,site,ctx,requestText,observations,signal)}
      catch(e){
        signal.throwIfAborted()
        if(transport)throw e
        const reason=questionFor(e)
        if(start)return ask(reason,'试试换个位置，或先搭其中一部分？')
        if(/目标|范围|选中|修改|笔迹|解锁|锁定|入口|重叠/.test(reason))
          return ask(reason,'这次只想改哪一处？')
        throw e
      }
      signal.throwIfAborted()
      if(!/\d/.test(original)&&suggestion.instructions.actions.some(a=>['path','build','shape'].includes(a.action))){
        reading.missing.push('尺寸')
        reading.assumptions.push('尺寸由规划器暂定，确认前可以继续改。')
      }
      reading.evidence.push('规划来源 '+suggestion.model)
      notes.push(...suggestion.notes)
      drafts.push({summary:'',model:suggestion.model,make:()=>suggestion.ops})
    }
  }
  const results:Candidate[]=[],known:Known={base:world,drafts:[],keep:[...protects]}
  const initial=base===world?site:compile(world)
  const failures:string[]=[]
  for(const draft of drafts){
    signal.throwIfAborted()
    try{
      const delta=draft.make()
      let ops=prefix.concat(delta)
      if(draftRoad){
        const [replace]=delta
        if(delta.length!==1||replace.op!=='replace'||replace.node.id!==routeIds[0])throw Error('这会修改已有道路。')
        ops=prefix.map(op=>op.op==='insert'&&op.node.id===replace.node.id?{op:'insert',node:replace.node}:op)
      }
      const sandbox=new Session(world)
      const p=sandbox.propose(ops,draft.summary)
      const after=compile(p.world)
      sandbox.discard(p.id)
      if(!restoring&&same(base,p.world))throw Error('和当前预览相同。')
      if(!restoring)audit(site,after,delta,{selection,targets,keep:[...protects],words,mode:start?'general':mode,scoped:scope==='ground',start})
      const checks=checkCandidate(initial,after)
      checks.notes.push(...notes)
      const summary=(prefix.length&&!restoring?label+'，再':'')+(draft.summary||operationSummary(base,p.world))
      if(known.drafts.some(d=>same(d.ops,ops)))continue
      results.push({summary,ops,checks,model:draft.model})
      known.drafts.push({summary,ops:structuredClone(ops),focus:restoring?last:touched(base,p.world)})
    }catch(e){failures.push(questionFor(e))}
  }
  signal.throwIfAborted()
  if(!results.length){
    const reason=failures[0]??'当前范围放不下可用方案。'
    if(/连带|多改|多放|属性|不需要|会删除|全局|整张/.test(reason))
      return ask(reason,'这次只想保留哪项改动？')
    return ask(reason,'要换个位置或缩小这次改动吗？')
  }
  reading.evidence.push(...failures.map(s=>'已排除一版。'+s))
  if(mode==='add'||mode==='sky')reading.preserve.rules.push('已有物件不动')
  if(mode==='edit')reading.preserve.rules.push('目标以外的物件不动')
  const out:TurnResult={...reading,kind:'candidates',candidates:results}
  memory.set(out,known)
  return out
}
