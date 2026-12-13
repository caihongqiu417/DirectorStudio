import * as scene from './scene/index.mjs'
import * as actors from './actors/index.mjs'
import * as grasp from './grasp/index.mjs'
import * as rigid from './rigid/index.mjs'
import * as cloth from './cloth/index.mjs'
import {createContacts} from './cloth/self/index.mjs'
import {createCoupling} from './cloth/couple/index.mjs'
import * as environment from './environment/index.mjs'
import {createTake as openTake, instantiate} from './core/take.mjs'
import {phases} from './core/index.mjs'

export {scene, actors, grasp, rigid, cloth, environment, phases}
export {createTimeline} from './core/index.mjs'
export {createSession} from './core/take.mjs'

const modules = {scene, actors, grasp, rigid, cloth, environment}
const defaults = Object.fromEntries(phases.map(key => [key, modules[key].createSystem]))
// 只有工程启用了自碰撞或双向耦合时，布料系统才会创建对应的求解器
defaults.cloth = config => cloth.createSystem(config, {createContacts, createCoupling})

function factories(overrides) {
  for (const key of Object.keys(overrides)) {
    if (!phases.includes(key) || typeof overrides[key] !== 'function')
      throw new TypeError('Invalid backend factory for ' + key)
  }
  return {...defaults, ...overrides}
}

/**
 * 按配置创建一组独立系统，供实时提供采样帧的宿主传给 createTimeline。
 * 创建时间轴后由时间轴统一释放资源。替换后端时传入工厂函数，避免跨镜头共用状态。
 */
export function createSystemSet(config, overrides = {}) {
  return instantiate(structuredClone(config), factories(overrides))
}

/**
 * 从可序列化的 cine/take@1 工程建立时间轴。只启用 source.systems 列出的系统。
 * 用 at(tick) 访问作品帧。预览结束或切换工程时调用 dispose()。
 */
export function createTake(source, overrides = {}) {
  return openTake(source, factories(overrides))
}
