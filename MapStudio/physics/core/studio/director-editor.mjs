export function readTake(text){
  const take=JSON.parse(text)
  if(take?.format!=='cine/take@1'||!Array.isArray(take.frames)||!take.frames.length||!take.systems)
    throw Error('请选择包含动作帧的镜头工程。')
  return take
}

// The cache key contains only the approved source JSON. Comparing that key
// also detects when undo returns to the exact version supplied by the host.
export function takeEditor(state,replace){
  let source=state().version
  function ready(){
    const {busy,pending,version}=state()
    if(busy)throw Error('正在计算物理镜头，请稍后再试。')
    if(pending)throw Error('请先确认或放弃物理镜头的预览。')
    return version
  }
  return {
    status(){
      const {busy,pending,version}=state()
      return {busy,pending:!!pending,edited:version!==source}
    },
    async save(){return new TextEncoder().encode(ready())},
    async open(bytes){
      ready()
      await replace(readTake(new TextDecoder('utf-8',{fatal:true}).decode(bytes)))
      source=state().version
    }
  }
}
