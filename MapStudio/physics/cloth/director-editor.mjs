import {validate} from './stage.mjs'

export const readProject=text=>validate(JSON.parse(text))

// Only the initial empty workbench has no project. A confirmed "clear"
// after editing is itself a change that the container needs to preserve.
export function clothEditor(state,replace) {
  const initial=state().current
  let source=initial
  function ready(){
    const {busy,proposed,current}=state()
    if (busy) throw Error('柔性道具正在计算，请稍后再试。')
    if (proposed) throw Error('请先确认或放弃柔性道具的预览。')
    return current
  }
  return {
    status(){
      const {busy,proposed,current}=state()
      return {busy,pending:!!proposed,edited:current!==source}
    },
    async save(){
      const current=ready()
      return current===initial?null:new TextEncoder().encode(JSON.stringify(current,null,2))
    },
    async open(bytes){
      ready()
      await replace(readProject(new TextDecoder('utf-8',{fatal:true}).decode(bytes)))
      source=state().current
    }
  }
}
