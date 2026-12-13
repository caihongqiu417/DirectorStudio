import type { Entity, Point } from './model.js'

const separation = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

function boundedReturn(origin: Point, anchor: Point, limit: number): Point {
  const span = separation(origin, anchor)
  if (!Number.isFinite(span)) throw new RangeError('Return positions must have finite separation')
  if (span <= limit) return { ...anchor }
  const interpolate = (fraction: number): Point => ({
    x: origin.x + (anchor.x - origin.x) * fraction,
    y: origin.y + (anchor.y - origin.y) * fraction,
    z: origin.z + (anchor.z - origin.z) * fraction
  })
  let upper = limit / span
  const point = interpolate(upper)
  if (separation(origin, point) <= limit) return point

  // Adding the displacement to a translated origin can round outward.
  // Retain the largest representable fraction that satisfies the world-space cap.
  let lower = 0
  for (;;) {
    const middle = lower + (upper - lower) / 2
    if (middle === lower || middle === upper) return interpolate(lower)
    if (separation(origin, interpolate(middle)) <= limit) lower = middle
    else upper = middle
  }
}

function occupies(point: Point, caster: Entity, other: Entity): boolean {
  if (point.y >= other.pos.y + other.height || point.y + caster.height <= other.pos.y) return false
  const rounding = 2 * Number.EPSILON * Math.max(1, Math.abs(point.x), Math.abs(point.z),
    Math.abs(other.pos.x), Math.abs(other.pos.z), caster.radius + other.radius)
  return Math.hypot(point.x - other.pos.x, point.z - other.pos.z) < caster.radius + other.radius - rounding
}

/** Plan a world-space foot point from a single snapshot. Both modes cap 3D displacement in metres. */
export function planTraversal(
  actors: Entity[], aim: Point, mode: 'through' | 'return', distance: number, anchor?: Point,
  preferredGap?: (target: Entity) => number
): Point {
  const caster = actors[0]
  if (!caster) throw new RangeError('Traversal requires a caster at actors[0]')
  if (!Number.isFinite(distance) || distance < 0) throw new RangeError('Distance must be finite and nonnegative')
  const origin = caster.pos
  if (distance === 0) return { ...origin }
  if (mode === 'return') return boundedReturn(origin, anchor ?? origin, distance)

  const aimX = aim.x - origin.x, aimZ = aim.z - origin.z
  const aimLength = Math.hypot(aimX, aimZ)
  if (!Number.isFinite(aimLength)) throw new RangeError('Aim direction must be finite')
  if (aimLength === 0) return { ...origin }
  const dirX = aimX / aimLength, dirZ = aimZ / aimLength
  let result = { ...origin }, nearest = Infinity, selectedId = Infinity
  for (const other of actors) {
    if (other.team === caster.team) continue
    const dx = other.pos.x - origin.x, dz = other.pos.z - origin.z
    const forward = dx * dirX + dz * dirZ
    if (forward <= 0 && (dx !== 0 || dz !== 0)) continue
    const clearance = caster.radius + other.radius
    if (Math.abs(dx * dirZ - dz * dirX) > clearance) continue
    const rank = separation(origin, other.pos)
    if (rank > nearest || (rank === nearest && other.id >= selectedId)) continue
    // Entity has no facing field. The far side is defined by the chosen approach direction.
    const preferred = Math.max(clearance, preferredGap?.(other) ?? clearance)
    // Keep the original acquisition corridor. Allow a shorter landing when full spacing is unavailable.
    const landing = [preferred, clearance].map(gap => ({
      x: other.pos.x + dirX * gap, y: other.pos.y, z: other.pos.z + dirZ * gap
    })).find(point => separation(origin, point) <= distance &&
      !actors.some(a => a.id !== caster.id && a.id !== other.id && occupies(point, caster, a)))
    if (!landing) continue
    result = landing
    nearest = rank
    selectedId = other.id
  }
  return result
}
