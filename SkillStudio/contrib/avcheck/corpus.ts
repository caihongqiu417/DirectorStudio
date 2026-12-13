import { modify, Session, type Changes } from '../../sdk/document.js'
import { resolveProposal } from '../../sdk/author.js'
import { inspectEdit } from './index.js'
import { newScene, type EditState } from './fixture.js'

interface Answer { skill?: Changes; musicGainFactor?: number }
export interface Turn { text: string; answer: Answer; needsMusic: boolean }
export interface Conversation { id: string; base: EditState; turns: Turn[] }
export type EditAdapter = (text:string, input:EditState, selectedId:string) => Promise<EditState> | EditState

function words(seed: number) {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw RangeError('seed must be uint32')
  let state = seed >>> 0
  return (n:number) => {
    state = (Math.imul(state,1664525)+1013904223)>>>0
    return Math.floor(state/2**32*n)
  }
}

export function conversations(seed = 18473, count = 24): Conversation[] {
  if (!Number.isSafeInteger(count) || count < 1 || count > 2048) throw RangeError('count outside 1..2048')
  const draw = words(seed)
  const sound = [{name:'风声',id:'wind'},{name:'晶音',id:'glass'},{name:'脉冲',id:'pulse'}] as const
  const endings = ['后面接的那一段保留原样','其它地方先留着','剩下的照旧']
  return Array.from({length:count}, (_,i) => {
    const base = newScene(), old = draw(3), chosen = (old+1+draw(2))%3
    const next = sound[chosen], original = sound[old], ending = endings[draw(endings.length)]
    base.project = modify(base.project, 'echo', {sound:original.id, release:[0.5,0.625,0.75][draw(3)], tail:true})
    base.score.gain = [0.045,0.065,0.085][draw(3)]
    const turn = (text:string, answer:Answer):Turn => ({text,answer,needsMusic:answer.musicGainFactor !== undefined})
    const cancelTrail = ['不要拖尾','把飞过以后留下的那条光收掉','关闭拖尾'][draw(3)]
    const op = i%4
    let turns:Turn[]
    if (op === 0) turns = [
      turn(`换成${next.name}，${cancelTrail}，${ending}`,{skill:{sound:next.id,tail:false}}),
      turn(`尾巴不要加回来，只把刚才的声音换回${original.name}`,{skill:{sound:original.id}})]
    else if (op === 1) turns = [
      turn(`不要换成${next.name}，只让镜头固定下来，${ending}`,{skill:{camera:'still'}}),
      turn(`机位别再动，现在才换成${next.name}`,{skill:{sound:next.id}})]
    else if (op === 2) turns = [
      turn(`配乐轻一半，${cancelTrail}，接触那一下原样留着`,{musicGainFactor:0.5,skill:{tail:false}}),
      turn('刚才调轻的伴奏恢复到原来的响度，尾巴别恢复',{musicGainFactor:2})]
    else turns = [
      turn(`碰到的时候别出声，配乐照常，${ending}`,{skill:{sound:'off'}}),
      turn(`配乐别静音，接触时换回${original.name}`,{skill:{sound:original.id}})]
    return {id:'dialog-'+i,base,turns}
  })
}

// Operator-authored answer key only. Never given to an EditAdapter.
export function applyAnswer(state:EditState, answer:Answer): EditState {
  return {project:answer.skill ? modify(state.project,'echo',answer.skill) : state.project,
    score:answer.musicGainFactor === undefined ? state.score : {...state.score,gain:state.score.gain*answer.musicGainFactor}}
}

export const sdkOffline:EditAdapter = (text, state, selectedId) => {
  const base = state.project.skills.find(s => s.id === selectedId)!
  const proposal = resolveProposal({text,base,creating:false}, [], 'SDK offline')
  const editor = new Session(state.project)
  editor.propose(modify(editor.accepted, selectedId, proposal.values))
  return {...state, project:editor.current}
}

export async function evaluateLanguage(dialogs:Conversation[], edit:EditAdapter, supportsMusic:boolean) {
  const rows = []
  for (const dialog of dialogs) {
    let state = structuredClone(dialog.base)
    for (const [i, turn] of dialog.turns.entries()) {
      // Replay each turn from the correct previous accepted state to localize failures.
      const expected = applyAnswer(state,turn.answer)
      const tag = {dialog:dialog.id, step:i+1, text:turn.text, beforeSound:state.project.skills[0].sound}
      if (turn.needsMusic && !supportsMusic) rows.push({...tag,status:'untested',reason:'no score edit interface'})
      else {
        try {
          const candidate = await edit(turn.text,structuredClone(state),'echo')
          const checks = inspectEdit(state, expected, candidate)
          rows.push({...tag,status:checks.every(r=>r.pass)?'pass':'fail',checks})
        } catch(e) {rows.push({...tag,status:'fail',error:String(e)})}
      }
      state = expected
    }
  }
  return rows
}
