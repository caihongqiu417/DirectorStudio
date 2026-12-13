// 仅适配随示例提供的 KayKit 头模，单位为米。眼球独立成面，嘴唇与脸共享 UV 缝处的位置。
// 用材质、顶点数和各区域的点数一同校验。换装或更换网格后不猜测嘴、眼的位置。
const layouts = new Map([
  ['mage_texture',      { count: 761, eye: 49, lips: 12, lower: 1.39,  blink: 1.60 }],
  ['rogue_texture',     { count: 592, eye: 49, lips: 12, lower: 1.40,  blink: 2.33 }],
  ['knight_texture',    { count: 727, eye: 40, lips: 12, lower: 1.405, blink: 3.06 }],
  ['barbarian_texture', { count: 746, eye: 40, lips: 15, lower: 1.40,  blink: 3.79, beard: true }]
])

function bind(head, layout) {
  const {position, uv} = head.geometry.attributes
  if (!position || !uv || position.count !== layout.count || uv.count !== position.count) return
  const eyes = [], lips = []
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(position.getX(i)), y = position.getY(i), z = position.getZ(i)
    const u = uv.getX(i)
    if (x > .14 && x < .27 && y > 1.54 && y < 1.68 && z > .33 && u > .28 && u < .34) {
      eyes.push(i)
    }
    if (x < .13 && y > 1.34 && y < 1.43 && z > .38 && u < .2) {
      if (!layout.beard || y < layout.lower) lips.push(i)
    }
  }
  if (eyes.length !== 2 * layout.eye || lips.length !== layout.lips) return

  // 单独复制头部，防止共用几何体的两个演员同时开口。始终读取原顶点，拖动时间轴时姿态可复现。
  const copy = head.geometry = head.geometry.clone()
  const target = copy.attributes.position
  let previousBlink = 0, previousLevel = 0
  return function update(timeSeconds, level) {
    const cycle = (timeSeconds - layout.blink + 4.1) % 4.1
    const distance = Math.min(cycle, 4.1 - cycle)
    const blink = distance < .11 ? .5 + .5 * Math.cos(Math.PI * distance / .11) : 0
    const speech = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0
    if (blink === previousBlink && speech === previousLevel) return
    if (blink !== previousBlink) {
      for (const i of eyes) {
        const y = position.getY(i)
        target.setY(i, y + (1.598 - y) * .90 * blink)
      }
    }
    if (speech !== previousLevel) {
      for (const i of lips) {
        const x = position.getX(i), y = position.getY(i)
        const weight = speech * (1 - .42 * Math.abs(x) / .13)
        // 有胡须的角色在唇缘多一排顶点。两排一起移动，保留夹在中间的暗面。
        const shift = layout.beard ? -.036 : y < layout.lower ? -.042 : .006
        target.setY(i, y + shift * weight)
        target.setX(i, x * (1 - .12 * speech))
      }
    }
    target.needsUpdate = true
    previousBlink = blink
    previousLevel = speech
  }
}

/** level 是当前帧的语音能量，范围 0 到 1。无匹配的头模时保留原表演。 */
export function face(body) {
  let update
  body.traverse(o => {
    if (update || !o.isSkinnedMesh || !/_Head/.test(o.name)) return
    const layout = layouts.get(o.material?.name)
    if (layout) update = bind(o, layout)
  })
  return update ?? (() => {})
}
