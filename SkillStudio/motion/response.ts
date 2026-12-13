/** Settings apply to the receiving actor. Choose the profile from the intended
 * contact, so the same action can be used from any slot or character. */
export interface ResponseOptions {
  profile?: 'basic' | 'heavy'
  weight?: number
  amplitude?: number
  /** Signed lateral component of the impulse in the receiver's local space. */
  side?: number
}

export interface HitResponse {
  /** Upper-body bend in radians. Positive is backward, negative is the rebound. */
  leanBack: number
  /** Signed upper-body yaw in radians. */
  twist: number
  /** Pelvis compression in metres. Lower the pelvis with planted-foot IK. */
  crouch: number
  /** Virtual seconds for sampling an existing hit pose with this duration. */
  poseTime: number
  duration: number
}

const profiles = {
  basic: {peak: .055, crossing: .17, rebound: .235, duration: .36, bend: .23, yaw: .12, drop: .037},
  heavy: {peak: .075, crossing: .265, rebound: .36, duration: .58, bend: .42, yaw: .21, drop: .076}
}

function bounded(value: number | undefined, fallback: number, min: number, max: number) {
  return value !== undefined && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback
}

function ease(time: number, start: number, end: number) {
  const u = Math.max(0, Math.min(1, (time - start) / (end - start)))
  return u * u * (3 - 2 * u)
}

/**
 * Pass elapsed seconds from a confirmed, non-immune contact on this actor,
 * or null when no such contact occurred. All times are absolute within that
 * reaction. Seeking requires no reset. The optional weight shapes the impulse
 * and settle; amplitude scales the excursion. Both default to 1.
 *
 * Example: sampleHitResponse(hit ? now - hit.time : null,
 *   { ...skill.expression, profile: 'heavy', side: contactSide })
 *
 * Apply torso offsets relative to the freshly sampled pose. A host without
 * planted-foot IK can consume just the upper-body terms. World translation,
 * launch height and the actor's floor transform belong to the host.
 */
export function sampleHitResponse(
  secondsSinceContact: number | null | undefined, options: ResponseOptions = {}
): HitResponse | null {
  const t = secondsSinceContact
  const p = profiles[options.profile ?? 'basic']
  if (t == null || !Number.isFinite(t) || t < 0 || t >= p.duration) return null

  const weight = bounded(options.weight, 1, .4, 1.8)
  const amplitude = bounded(options.amplitude, 1, .4, 1.8)
  const side = bounded(options.side, 0, -1, 1)
  const attack = ease(t, 0, p.peak)
  const decay = 1 - ease(t, p.peak, p.crossing)
  // Weight changes how abruptly the receiver yields and how long it resists
  // recovery. The attack apex and all phase boundaries stay at the same times.
  const sharpness = weight - 1
  const deflection = attack * (1 + sharpness * (1 - attack))
    * decay * (1 + sharpness * (1 - decay))
  const spring = ease(t, p.crossing, p.rebound) * (1 - ease(t, p.rebound, p.duration))
  const recoil = deflection - (.16 + .09 * weight) * spring
  // Knees absorb load after the shoulder yields. The recovery never lifts
  // the pelvis above its base pose, including during the upper-body rebound.
  const load = ease(t, .012, p.peak + .038) * (1 - ease(t, p.peak + .038, p.duration))
  // Redistribute a bounded portion of the existing clip time toward contact.
  // This clock is monotonic and converges to the clip endpoint at duration.
  const progress = t / p.duration
  const poseTime = t + .16 * weight * p.duration * progress * (1 - progress) ** 2
  return {
    leanBack: p.bend * amplitude * recoil,
    twist: p.yaw * amplitude * side * recoil,
    crouch: p.drop * amplitude * load,
    poseTime,
    duration: p.duration
  }
}
