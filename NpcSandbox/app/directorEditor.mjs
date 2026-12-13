import {validate} from '../sdk/stage.mjs'

// The standalone page keeps its original selection and playback controls.
// The embedded edition also exposes earlier takes for side-by-side editing.
const versions=[
  ['table','钟响之后 · 第五镜改前'],
  ['pickup','钟响之后 · 第五镜改后'],
  ['dialogue','备用钥匙 · 系统配音'],
  ['noodles','面摊 · AI 对白'],
  ['reference','回家 · 图像与视频参考'],
  ['moon','回信 · AI 原稿'],
  ['letter','回信 · 系统配音'],
  ['moonlight','回信 · 神经配音']
]
const byId=id=>document.getElementById(id)
export function connectDirector({state,install,loadSample,say}){
  const preset=byId('preset')
  for(const [name,label] of versions){
    const option=new Option(label,'version-'+name)
    option.dataset.take=name+'.take'
    preset.add(option)
  }
  const edit=document.createElement('button')
  edit.textContent='打开分镜'
  edit.title='直接载入可编辑的示例作品，保留已有声音'
  byId('sample').before(edit)
  let loading=false
  function ready(){
    const {take,selected,busy,pendingCatalog}=state()
    if(loading||busy)throw Error('NPC 工作台正在处理，请稍后重试')
    if(byId('script').open&&!byId('record').hidden)
      throw Error('请先确认或关闭分镜草稿')
    if(pendingCatalog)throw Error('新技能尚未写入，请先重拍对应镜头')
    if(take){
      const c=take.cues[selected]
      const fields={who:c.actor,target:c.target,act:c.skill||c.action,camera:c.camera||'auto',dialog:c.text.replace(/[\r\n]/g,''),change:''}
      if(Object.entries(fields).some(([id,value])=>byId(id).value!==value))
        throw Error('当前镜头尚未重拍，请先重拍或重新选择该镜头以放弃草稿')
    }
    return take
  }
  edit.onclick=async()=>{
    try{
      ready()
      loading=true
      try{await loadSample()}finally{loading=false}
    }catch(error){say(error.message)}
  }
  window.directorEditor={
    async save(){
      const take=ready()
      return take?new TextEncoder().encode(JSON.stringify(validate(take))):null
    },
    async open(bytes){
      ready()
      if(byId('theater').open||byId('script').open)throw Error('请先返回 NPC 编辑界面')
      let take
      try{take=validate(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)))}
      catch{throw Error('无法打开 NPC 作品，请选择含分镜和配音的 .npc.json 文件')}
      for(const key of ['images','notes','pins','directions','library','chapters']){
        const list=take[key],type=key==='images'||key==='notes'?'string':'object'
        if(list!=null&&(!Array.isArray(list)||list.some(item=>item===null||Array.isArray(item)||typeof item!==type)))
          throw Error('NPC 作品附加字段无效 · '+key)
      }
      install(take)
    }
  }
}
