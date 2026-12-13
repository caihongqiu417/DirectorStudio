import {createRuntime} from './skill/sdk/index.js'

/** Returns a fresh byte array. Use a URL when a bundler hosts WASM separately. */
export async function loadSkillWasm(url = new URL('./runtime.wasm', import.meta.url)) {
  if (url.protocol === 'file:') {
    const {readFile} = await import('node:fs/promises')
    return new Uint8Array(await readFile(url))
  }
  const response = await fetch(url)
  if (!response.ok) throw new Error('读取技能内核失败 ' + response.status)
  return new Uint8Array(await response.arrayBuffer())
}

export async function loadSkillRuntime(url) {
  return createRuntime(await loadSkillWasm(url))
}
