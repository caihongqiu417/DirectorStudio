import {planSupport,confirmPreview} from './index.mjs'

async function load(bytes,expected) {
  if (!(bytes instanceof Uint8Array)) throw Error('需要采集文件原始字节')
  const snapshot=Uint8Array.from(bytes)
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',snapshot))
  if (Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('')!==expected.actors)
    throw Error('采集内容与审查记录不符')
  const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(snapshot))
  if (parsed.copy!==expected.copy) throw Error('采集来源不符')
  return parsed
}

// binding 由宿主独立保存，不从请求方或预览中读取。当前工程摘要必须取自实际文件。
export async function openSupport(binding,referenceBytes,editedBytes) {
  const expected=structuredClone(binding)
  const [reference,edited]=await Promise.all([load(referenceBytes,expected.reference),load(editedBytes,expected.edited)])
  if (reference.copy===edited.copy) throw Error('两版作品相同')
  const input=choice=>({mode:choice.mode,side:choice.side,anchor:choice.anchor,fade:choice.fade,
    actor:expected.actor,interval:expected.interval,reference,edited})
  return Object.freeze({
    plan(choice) { return structuredClone(planSupport(input(choice))) },
    confirm(choice,plan,consent,currentCopy) {
      if (currentCopy!==edited.copy) throw Error('当前作品已改变')
      return confirmPreview(input(choice),plan,consent)
    }
  })
}
