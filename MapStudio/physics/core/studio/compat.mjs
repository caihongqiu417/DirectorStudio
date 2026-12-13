// Worker-side adapters for the synchronous signatures used by the Node SDK.
// The compiled scene is already embedded in the take, so no filesystem is needed.
import {sha256} from '@noble/hashes/sha256'
import {bytesToHex} from '@noble/hashes/utils'
export {Buffer} from 'buffer/'
export function digest(bytes){return bytesToHex(sha256(bytes))}
export function createHash(name){
  if(name!=='sha256')throw Error('仅支持 SHA-256')
  const hash=sha256.create()
  return {
    update(bytes){hash.update(bytes);return this},
    digest(format){
      if(format!=='hex')throw Error('摘要格式不支持')
      return bytesToHex(hash.digest())
    }
  }
}
export function loadScene(){throw Error('请先用 SDK 将场景编译进镜头工程')}
