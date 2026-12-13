import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {build} from './world.mjs'

// 示例写入调用方的工作目录。旧版宿主也可显式指定独立安装目录
export const home=resolve(process.env.RIGID_HOME??process.cwd())
let R,loadError
try {
  const require=createRequire(import.meta.url)
  const name='@dimforge/rapier3d-compat'
  let path
  try { path=require.resolve(name) }
  catch (error) {
    if(!process.env.RIGID_HOME||error.code!=='MODULE_NOT_FOUND')throw error
    path=createRequire(resolve(home,'rigid.cjs')).resolve(name)
  }
  R=require(path)
  await R.init()
  if (R.version()!=='0.21.0') throw new Error('Expected Rapier 0.21.0, got '+R.version())
} catch (error) {
  loadError=error
}

export function createSystem({backend,...config}={}) {
  if (backend) return backend(config)
  if (loadError) throw new Error('Cannot initialize Rapier 0.21.0. Run npm ci in the physics SDK directory.',{cause:loadError})
  return build(R,structuredClone(config))
}
