// Adapted from SegerEnd/sprongmotion-runtime examples/05_wasm.mjs.
// Copyright 2026 Seger Endendijk (segerend.nl). Apache-2.0, see LICENSE and NOTICE-runtime.
// SkillStudio changes: checked inputs, resource cleanup, transferable buffers and persistent worker.
export async function loadEngine(wasm, weights) {
  const stub = () => 0
  const {instance} = await WebAssembly.instantiate(wasm, {
    env: {emscripten_notify_memory_growth: stub},
    wasi_snapshot_preview1: {fd_close: stub, fd_write: stub, fd_read: stub, fd_seek: stub},
  })
  const sm = instance.exports
  sm._initialize()
  const bytes = () => new Uint8Array(sm.memory.buffer)
  const allocate = size => {
    const pointer = sm.malloc(size)
    if (!pointer) throw Error('动作模型内存不足。')
    return pointer
  }
  const put = array => {
    const pointer = allocate(array.length)
    bytes().set(array, pointer)
    return pointer
  }
  const read = pointer => {
    const array = bytes()
    return new TextDecoder().decode(array.subarray(pointer, array.indexOf(0, pointer)))
  }
  const fail = () => {throw Error(read(sm.sm_get_error()) || '生成动作失败。')}
  // The wasm32 ABI for runtime 1.1.0 passes sm_model and sm_motion by address.
  const model = allocate(52), motion = allocate(68)
  const data = put(new Uint8Array(weights))
  sm.sm_load_model_from_memory(model, data, weights.byteLength)
  sm.free(data)
  if (!sm.sm_is_model_valid(model)) fail()
  return function generate({prompt, duration, seed}) {
    const text = put(new TextEncoder().encode(prompt + '\0'))
    sm.sm_generate_motion(motion, model, text, duration, seed)
    sm.free(text)
    if (!sm.sm_is_motion_valid(motion)) fail()
    const bvh = sm.sm_export_motion_bvh_text(motion, 100)
    sm.sm_unload_motion(motion)
    if (!bvh) fail()
    try { return read(bvh) } finally { sm.sm_free(bvh) }
  }
}

async function resource(file, sha256) {
  const response = await fetch(new URL(file, import.meta.url))
  if (!response.ok) throw Error('无法加载离线动作模型 ' + file)
  const data = await response.arrayBuffer()
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  if (Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') !== sha256) {
    throw Error('动作模型文件不完整，请重新安装 ' + file)
  }
  return data
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let engine
  self.onmessage = async ({data: {id, input}}) => {
    try {
      engine ??= Promise.all([
        resource('sprongmotion.wasm', '27f94f3ea9779a73fa2fd72fd028a49d6064cafb20ccf1266af9bf3195179676'),
        resource('sprongmotion.bin', '68fbd311a0d7d75f60508b35254171583c85880e7e124140457b57ac84c5de9d'),
      ]).then(([wasm, weights]) => loadEngine(wasm, weights))
      const generate = await engine
      self.postMessage({id, bvh: generate(input)})
    } catch (error) {
      engine = undefined
      self.postMessage({id, error: error.message})
    }
  }
}
