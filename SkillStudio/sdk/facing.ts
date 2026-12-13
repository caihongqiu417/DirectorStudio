const TAU = 2 * Math.PI

// 保留恰好半圈时原始差值的符号。左右镜像时不强行选同一侧。
function shortest(from: number, to: number): number {
  if (!Number.isFinite(from) || !Number.isFinite(to)) throw new RangeError('朝向必须是有限弧度')
  const raw = to - from
  const d = (Number.isFinite(raw) ? raw : to % TAU - from % TAU) % TAU
  // atan2 对互为反向的两向量求差时，有时比 π 多一个可表示的刻度。
  if (Math.abs(Math.abs(d) - Math.PI) <= 2 * Number.EPSILON) return Math.sign(d) * Math.PI
  if (d > Math.PI) return d - TAU
  if (d < -Math.PI) return d + TAU
  return d
}

/** 建议的转身秒数。调用方可按可用的动作时窗缩短，或让转身提前开始。 */
export function facingDuration(from: number, to: number): number {
  const angle = Math.abs(shortest(from, to))
  return angle === 0 ? 0 : .12 + .24 * angle / Math.PI
}

// 在前后各 1/4 时窗内，让角速度按 3x²−2x³ 变化。其余时间匀速。
// 对速度解析积分并除以归一化面积 3/4，起止角速度和角加速度均为零。
function progress(u: number): number {
  const edge = Math.min(u, 1 - u)
  const x = 4 * edge
  const part = (x < 1 ? .25 * x ** 3 * (1 - .5 * x) : edge - .125) / .75
  return u <= .5 ? part : 1 - part
}

/**
 * Y 轴朝向，弧度、秒，从本段起始朝向直接采样。跨 ±π 时返回连续角，
 * 下一段以本段末值为 from。非正时长在 elapsed=0 切换，窗前保持原角。
 */
export function facingYaw(from: number, to: number, elapsed: number, duration: number): number {
  const delta = shortest(from, to)
  if (!Number.isFinite(elapsed) || !Number.isFinite(duration)) throw new RangeError('转身时间必须是有限秒数')
  if (elapsed < 0 || (elapsed === 0 && duration > 0) || delta === 0) return from
  if (elapsed >= duration) return delta === to - from ? to : from + delta
  return from + delta * progress(elapsed / duration)
}
