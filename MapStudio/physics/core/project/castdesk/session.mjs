export const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
  b=>b.toString(16).padStart(2,'0')).join('')
const need=(v,s)=>{if(!v)throw Error(s)}

export async function review({original,candidate,seal}){
  const a=Uint8Array.from(original),b=Uint8Array.from(candidate)
  const expected={...seal}
  need(await digest(a)===expected.original&&await digest(b)===expected.candidate&&
    expected.original!==expected.candidate,'试排与原件不匹配')
  let revision=0,stage='source'
  const snapshot=()=>({stage,revision,hash:stage==='edited'?expected.candidate:expected.original})
  function change(old,next){
    need(old.includes(stage),'请先检查当前版本')
    stage=next
    revision++
    return snapshot()
  }
  return {snapshot,
    preview:()=>change(['source','undone'],'preview'),
    cancel:()=>change(['preview'],'source'),
    undo:()=>change(['edited'],'undone'),
    redo:()=>change(['undone'],'edited'),
    async confirm(choice,current){
      const check=revision
      need(stage==='preview'&&choice?.confirm===true&&choice.revision===check&&
        choice.candidate===expected.candidate,'确认已过期')
      need(await digest(Uint8Array.from(current))===expected.original&&revision===check,'工程已改变')
      return change(['preview'],'edited')
    },
    exportCopy(){
      need(stage==='edited'||stage==='undone','需先确认或撤销')
      return (stage==='edited'?b:a).slice()
    }}
}
